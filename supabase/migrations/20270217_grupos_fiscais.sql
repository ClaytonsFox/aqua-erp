begin;
-- O grupo é atributo da versão fiscal, nunca uma categoria comercial do estoque.
create table public.fiscal_grupos (
 id uuid primary key default gen_random_uuid(),
 pai_id uuid references public.fiscal_grupos,
 nome text not null check(length(btrim(nome)) between 1 and 100),
 check(pai_id is distinct from id)
);
create unique index fiscal_grupo_nome on public.fiscal_grupos(pai_id,lower(translate(btrim(nome),'ÁÀÂÃÉÊÍÓÔÕÚÜÇ','áàâãéêíóôõúüç'))) nulls not distinct;
alter table public.fiscal_grupos enable row level security;
revoke all on public.fiscal_grupos from public,anon,authenticated;
grant select,insert on public.fiscal_grupos to authenticated;
grant update(nome) on public.fiscal_grupos to authenticated;
create policy fiscal_grupos_admin on public.fiscal_grupos for all to authenticated
 using ((select private.eh_administrador())) with check ((select private.eh_administrador()));
create function private.validar_grupo_fiscal() returns trigger language plpgsql set search_path='' as $$
begin
 new.nome:=trim(new.nome);
 if new.pai_id is not null and not exists(select from public.fiscal_grupos where id=new.pai_id and pai_id is null)
 then raise exception 'Escolha um grupo principal para o subgrupo'; end if;
 return new;
end $$;
create trigger validar before insert or update on public.fiscal_grupos
 for each row execute function private.validar_grupo_fiscal();
create trigger historico after insert or update on public.fiscal_grupos
 for each row execute function private.fiscal_registrar();

alter table public.fiscal_classificacoes
 add column grupo_id uuid references public.fiscal_grupos,
 add column justificativa text check(length(trim(justificativa)) between 5 and 500);
alter table public.fiscal_regras
 add column csosn text check(csosn ~ '^[0-9]{3}$'),
 add column cbenef text check(cbenef ~ '^[A-Z0-9]{1,20}$');

create function private.revisao_classificacao() returns trigger language plpgsql set search_path='' as $$
begin
 if new.estado='validado' and (tg_op='INSERT' or old.estado='pendente') then
   if tg_op='INSERT' or (to_jsonb(new)-'estado') is distinct from (to_jsonb(old)-'estado')
     or new.grupo_id is null or new.justificativa is null then
     raise exception 'Salve o rascunho com grupo e justificativa antes de validar, sem editar na validação'
       using errcode='23514';
   end if;
 end if;
 return new;
end $$;
create trigger revisao_classificacao before insert or update on public.fiscal_classificacoes
 for each row execute function private.revisao_classificacao();

-- Importação atômica. Produtos diferentes não herdam um identificador GTIN compartilhado.
create function public.rascunhos_fiscais(p_produtos uuid[],p_grupo uuid,p_inicio date,p_fim date,
 p_ncm text,p_origem text,p_cest text,p_fonte text,p_justificativa text)
returns integer language plpgsql security invoker set search_path='' as $$
declare p uuid;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 if coalesce(cardinality(p_produtos),0)=0 or cardinality(p_produtos)<>(select count(distinct x) from unnest(p_produtos) x)
 or p_grupo is null then raise exception 'Selecione grupo e produtos distintos'; end if;
 for p in select unnest(p_produtos) order by 1 loop
   perform pg_advisory_xact_lock(hashtextextended('fiscal_classificacao:'||p::text,0));
   perform 1 from public.produtos where id=p;
   if not found then raise exception 'Produto inexistente ou sem acesso'; end if;
   if exists(select from public.fiscal_classificacoes where produto_id=p
     and daterange(inicio,fim,'[]') && daterange(p_inicio,p_fim,'[]'))
   then raise exception 'Já existe versão ou rascunho no período. Revise o produto individualmente.'; end if;
   insert into public.fiscal_classificacoes(produto_id,grupo_id,inicio,fim,ncm,origem,cest,fonte,justificativa)
   values(p,p_grupo,p_inicio,p_fim,nullif(trim(p_ncm),''),nullif(trim(p_origem),''),
     nullif(trim(p_cest),''),nullif(trim(p_fonte),''),nullif(trim(p_justificativa),''));
 end loop;
 return cardinality(p_produtos);
end $$;

-- Aberturas: nenhuma declaração automática. A chamada anterior não pode contornar a atestação.
alter function public.revisar_lote_comercial(uuid,bigint,text,text,uuid,text) set schema private;
revoke all on function private.revisar_lote_comercial(uuid,bigint,text,text,uuid,text) from public,anon,authenticated;
create function public.revisar_lote_comercial(p_lote uuid,p_versao bigint,p_tipo text,
 p_referencia text,p_fornecedor uuid,p_motivo text,p_origem_unica boolean default false)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 if p_tipo<>'pendente' and exists(select from private.lotes_comerciais where id=p_lote and entrada is null) then
   if p_origem_unica is not true then raise exception 'Saldo misto ou sem prova integral deve permanecer pendente'; end if;
   if length(trim(p_motivo))<5 then raise exception 'Justificativa obrigatória'; end if;
   p_motivo:='Origem única comprovada · '||p_motivo;
 end if;
 perform private.revisar_lote_comercial(p_lote,p_versao,p_tipo,p_referencia,p_fornecedor,p_motivo);
end $$;

-- Finalidade declarada para uma alocação exata. Mudança de lote, quantidade ou revisão
-- invalida o vínculo anterior para uso corrente, sem apagar as evidências.
create table private.contextos_fiscais (
 id bigint generated always as identity primary key,
 saida uuid not null references private.saidas_comerciais,
 lote uuid not null references private.lotes_comerciais,
 finalidade text not null check(length(trim(finalidade)) between 3 and 100),
 fonte text not null check(length(trim(fonte)) between 3 and 300),
 alocacao jsonb not null, revisao_lote bigint not null,
 procedencia text not null, autor uuid not null default auth.uid(),
 instante timestamptz not null default clock_timestamp()
);
create index contexto_fiscal_item on private.contextos_fiscais(saida,lote,id desc);
revoke all on private.contextos_fiscais from public,anon,authenticated;
create function public.finalidade_fiscal(p_saida uuid,p_lote uuid,p_finalidade text,p_fonte text,
 p_alocacao timestamptz,p_revisao bigint)
returns void language plpgsql security definer set search_path='' as $$
declare a private.alocacoes_comerciais; rev bigint; tipo text;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 perform 1 from public.produtos where id=(select produto from private.saidas_comerciais where movimento=p_saida) for update;
 select * into a from private.alocacoes_comerciais where saida=p_saida and lote=p_lote;
 select coalesce(max(id),0) into rev from private.revisoes_comerciais where lote=p_lote;
 if a.lote is null or a.instante is distinct from p_alocacao or p_revisao is distinct from rev
   or exists(select from private.estornos_comerciais where saida=p_saida)
 then raise exception 'Alocação ausente, alterada ou estornada'; end if;
 select case when p.lote is not null then 'propria' when l.fornecedor is not null and l.documento is not null
  then 'terceiros' else 'pendente' end into tipo
 from private.lotes_comerciais l left join private.producao_comercial p on p.lote=l.id where l.id=p_lote;
 insert into private.contextos_fiscais(saida,lote,finalidade,fonte,alocacao,revisao_lote,procedencia)
 values(p_saida,p_lote,trim(p_finalidade),trim(p_fonte),to_jsonb(a),rev,tipo);
end $$;

create function public.contextos_fiscais_produto(p_produto uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 return coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('vigente',
   e.saida is null and a.lote is not null and (c.alocacao->>'instante')::timestamptz=a.instante
   and c.revisao_lote=coalesce((select max(r.id) from private.revisoes_comerciais r where r.lote=c.lote),0)
   and not exists(select from private.contextos_fiscais n where n.saida=c.saida and n.lote=c.lote and n.id>c.id)
 ) order by c.id desc) from private.contextos_fiscais c
 join private.saidas_comerciais s on s.movimento=c.saida
 left join private.estornos_comerciais e on e.saida=s.movimento
 left join private.alocacoes_comerciais a on a.saida=s.movimento and a.lote=c.lote
 where s.produto=p_produto),'[]');
end $$;
revoke all on function private.validar_grupo_fiscal(),private.revisao_classificacao() from public,anon,authenticated;
revoke all on function public.rascunhos_fiscais(uuid[],uuid,date,date,text,text,text,text,text),
 public.revisar_lote_comercial(uuid,bigint,text,text,uuid,text,boolean),
 public.finalidade_fiscal(uuid,uuid,text,text,timestamptz,bigint),public.contextos_fiscais_produto(uuid)
 from public,anon,authenticated;
grant execute on function public.rascunhos_fiscais(uuid[],uuid,date,date,text,text,text,text,text),
 public.revisar_lote_comercial(uuid,bigint,text,text,uuid,text,boolean),
 public.finalidade_fiscal(uuid,uuid,text,text,timestamptz,bigint),public.contextos_fiscais_produto(uuid)
 to authenticated;
notify pgrst,'reload schema';
commit;
