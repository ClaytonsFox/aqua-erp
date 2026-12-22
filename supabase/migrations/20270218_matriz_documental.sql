begin;
-- Catálogos operacionais, sem carga de códigos tributários, benefícios ou percentuais.
create type public.operacao_matriz as enum ('COMPRA','VENDA','DEVOLUCAO','TRANSFERENCIA','OUTRA');
create type public.finalidade_matriz as enum ('REVENDA','PRODUCAO','USO_CONSUMO','ATIVO','CONSUMO_FINAL','REMESSA','RETORNO','OUTRA');
create type public.destinatario_matriz as enum ('CONTRIBUINTE','NAO_CONTRIBUINTE','ISENTO','EXTERIOR','OUTRO');

-- Textos legados permanecem visíveis na trilha sem conversão retroativa.
alter table private.contextos_fiscais add column finalidade_padrao public.finalidade_matriz;
create function private.padronizar_finalidade() returns trigger language plpgsql set search_path='' as $$
begin
 select x into new.finalidade_padrao from unnest(enum_range(null::public.finalidade_matriz)) x
 where x::text=new.finalidade;
 return new;
end $$;
create trigger padronizar before insert on private.contextos_fiscais
 for each row execute function private.padronizar_finalidade();

-- A confirmação estruturada não é deduzida da justificativa livre de uma revisão anterior.
alter table private.revisoes_comerciais add column abertura_unica boolean not null default false;
create or replace function public.revisar_lote_comercial(p_lote uuid,p_versao bigint,p_tipo text,
 p_referencia text,p_fornecedor uuid,p_motivo text,p_origem_unica boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare abertura boolean;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 select entrada is null into abertura from private.lotes_comerciais where id=p_lote;
 if abertura and p_tipo<>'pendente' and p_origem_unica is not true then
   raise exception 'Saldo misto ou sem prova integral deve permanecer pendente';
 end if;
 perform private.revisar_lote_comercial(p_lote,p_versao,p_tipo,p_referencia,p_fornecedor,p_motivo);
 if abertura and p_tipo<>'pendente' then
   update private.revisoes_comerciais set abertura_unica=true
     where id=(select max(id) from private.revisoes_comerciais where lote=p_lote);
 end if;
end $$;

create table public.fiscal_matriz (
 id uuid primary key default gen_random_uuid(),
 perfil_id uuid not null references public.fiscal_perfis,
 tributo_id uuid not null references public.fiscal_tributos,
 grupo_id uuid references public.fiscal_grupos,
 classificacao_id uuid references public.fiscal_classificacoes,
 check(num_nonnulls(grupo_id,classificacao_id)=1),
 procedencia text not null check(procedencia in ('propria','terceiros')),
 operacao public.operacao_matriz not null,
 finalidade public.finalidade_matriz not null,
 destinatario public.destinatario_matriz not null,
 uf_origem text not null check(uf_origem ~ '^[A-Z]{2}$'),
 uf_destino text not null check(uf_destino ~ '^[A-Z]{2}$'),
 municipio_origem text check(municipio_origem ~ '^[0-9]{7}$'),
 municipio_destino text check(municipio_destino ~ '^[0-9]{7}$'),
 condicao text not null check(condicao ~ '^[A-Z0-9_-]{1,64}$'),
 beneficio text not null check(beneficio ~ '^[A-Z0-9_-]{1,64}$'),
 inicio date not null check(isfinite(inicio)),
 fim date check(isfinite(fim) and fim>=inicio),
 estado text not null default 'pendente' check(estado in ('pendente','aprovada')),
 fundamento text, fonte text,
 cfop text check(cfop ~ '^[0-9]{4}$'),
 csosn text check(csosn ~ '^[0-9]{3}$'),
 cst text check(cst ~ '^[0-9]{2,3}$'),
 cbenef text check(cbenef ~ '^[A-Z0-9]{1,20}$'),
 cclasstrib text check(cclasstrib ~ '^[0-9]{6}$'),
 aliquota numeric check(aliquota between 0 and 100),
 reducao numeric check(reducao between 0 and 100),
 diferimento numeric check(diferimento between 0 and 100),
 tratamento text,
 check(estado<>'aprovada' or (nullif(trim(fonte),'') is not null and nullif(trim(fundamento),'') is not null))
);
create index matriz_busca on public.fiscal_matriz(perfil_id,tributo_id,operacao,finalidade,procedencia)
 where estado='aprovada';
alter table public.fiscal_matriz enable row level security;
revoke all on public.fiscal_matriz from public,anon,authenticated;
grant select,insert,update on public.fiscal_matriz to authenticated;
create policy matriz_admin on public.fiscal_matriz for all to authenticated
 using ((select private.eh_administrador())) with check ((select private.eh_administrador()));

create function private.perfil_matriz_valido(p public.fiscal_perfis) returns boolean
language sql immutable set search_path='' as $$
 select p.estado='validado' and nullif(trim(p.regime),'') is not null
   and nullif(trim(p.modalidade_ibs_cbs),'') is not null and p.uf is not null and nullif(trim(p.fonte),'') is not null
$$;
create function private.classificacao_matriz_valida(c public.fiscal_classificacoes) returns boolean
language sql immutable set search_path='' as $$
 select c.estado='validado' and c.grupo_id is not null and c.ncm is not null and c.origem is not null
   and nullif(trim(c.fonte),'') is not null and nullif(trim(c.justificativa),'') is not null
$$;
create function private.aprovar_matriz() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.estado='aprovada' and (tg_op='INSERT' or old.estado='pendente') then
   if tg_op='INSERT' or (to_jsonb(new)-'estado') is distinct from (to_jsonb(old)-'estado') then
     raise exception 'Salve a regra pendente antes da aprovação separada';
   end if;
   if not exists(select from public.fiscal_perfis p where p.id=new.perfil_id
     and private.perfil_matriz_valido(p) and daterange(new.inicio,new.fim,'[]') <@ daterange(p.inicio,p.fim,'[]')
     and (new.operacao<>'VENDA' or new.uf_origem=p.uf)
     and (new.operacao<>'COMPRA' or new.uf_destino=p.uf))
   then raise exception 'Confira regime, modalidade IBS/CBS, UF e vigência do perfil'; end if;
   if new.classificacao_id is not null and not exists(
     select from public.fiscal_classificacoes c join public.produtos pr on pr.id=c.produto_id
     where c.id=new.classificacao_id and private.classificacao_matriz_valida(c)
       and daterange(new.inicio,new.fim,'[]') <@ daterange(c.inicio,c.fim,'[]'))
   then raise exception 'Classificação incompleta ou fora de vigência'; end if;
 end if;
 return new;
end $$;
create trigger aprovar_matriz before insert or update on public.fiscal_matriz
 for each row execute function private.aprovar_matriz();
create trigger historico_matriz after insert or update on public.fiscal_matriz
 for each row execute function private.fiscal_registrar();

-- Contexto comercial vem dos vínculos persistidos, nunca de um parâmetro de procedência.
create function private.avaliar_fracao(p jsonb,l private.lotes_comerciais,s uuid,q numeric,
 c public.fiscal_classificacoes,d date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
 origem text; v_finalidade text; revisao private.revisoes_comerciais; regras jsonb;
 motivo text; faltam_municipios boolean; m public.movimentacoes_estoque;
begin
 select * into revisao from private.revisoes_comerciais where lote=l.id order by id desc limit 1;
 select * into m from public.movimentacoes_estoque where id=l.entrada;
 if s is null then
   v_finalidade:=p->>'finalidade';
 else
   select f.finalidade_padrao::text into v_finalidade
   from private.contextos_fiscais f join private.alocacoes_comerciais a on a.lote=f.lote and a.saida=f.saida
   where f.saida=s and f.lote=l.id and f.revisao_lote=coalesce(revisao.id,0)
     and (f.alocacao->>'instante')::timestamptz=a.instante order by f.id desc limit 1;
 end if;
 if private.retorno_pendente(m) then motivo:='devolucao_pendente';
 elsif l.entrada is null and revisao.abertura_unica is not true then motivo:='abertura_sem_comprovacao';
 elsif exists(select from private.producao_comercial where lote=l.id and nullif(trim(registro),'') is not null)
   then origem:='propria';
 elsif l.fornecedor is not null and nullif(trim(l.documento),'') is not null then origem:='terceiros';
 else motivo:='procedencia_pendente';
 end if;
 if motivo is null and not exists(select from unnest(enum_range(null::public.finalidade_matriz)) x
   where x::text=v_finalidade) then motivo:='finalidade_pendente'; end if;
 if motivo is null then
   with candidatas as (
     select r.*, (r.municipio_origem is not null and nullif(p->>'municipio_origem','') is null
       or r.municipio_destino is not null and nullif(p->>'municipio_destino','') is null) as incompleta
     from public.fiscal_matriz r where r.estado='aprovada'
       and r.perfil_id=(p->>'perfil_id')::uuid and r.tributo_id=(p->>'tributo_id')::uuid
       and d <@ daterange(r.inicio,r.fim,'[]')
       and (r.classificacao_id=c.id or r.grupo_id=c.grupo_id or r.grupo_id=(
         select g.pai_id from public.fiscal_grupos g where g.id=c.grupo_id))
       and r.operacao::text=p->>'operacao' and r.finalidade::text=v_finalidade and r.procedencia=origem
       and r.destinatario::text=p->>'destinatario' and r.condicao=p->>'condicao' and r.beneficio=p->>'beneficio'
       and r.uf_origem=p->>'uf_origem' and r.uf_destino=p->>'uf_destino'
       and (r.municipio_origem is null or nullif(p->>'municipio_origem','') is null or r.municipio_origem=p->>'municipio_origem')
       and (r.municipio_destino is null or nullif(p->>'municipio_destino','') is null or r.municipio_destino=p->>'municipio_destino')
   )
   select bool_or(incompleta),jsonb_agg(to_jsonb(t)-'incompleta' order by t.id) into faltam_municipios,regras
   from candidatas t;
   if faltam_municipios then motivo:='municipio_pendente'; regras:=null; end if;
 end if;
 return jsonb_build_object('lote',l.id,'ordem',l.ordem,'quantidade',q,'procedencia',origem,
  'finalidade',v_finalidade,'motivo',motivo,'situacao',case when motivo is not null then 'pendente'
    when regras is null then 'ausente' when jsonb_array_length(regras)>1 then 'conflitante' else 'aplicavel' end,
  'regras',coalesce(regras,'[]'));
end $$;

create function public.simular_matriz(p jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 d date:=nullif(p->>'data','')::date;
 perfil public.fiscal_perfis; c public.fiscal_classificacoes; s private.saidas_comerciais;
 l private.lotes_comerciais; produto uuid; motivo text; fracoes jsonb:='[]'; situacao text;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 if nullif(p->>'saida','') is not null then
   select * into s from private.saidas_comerciais where movimento=(p->>'saida')::uuid;
   produto:=s.produto;
   if s.movimento is null or nullif(p->>'lote','') is not null then motivo:='saida_invalida';
   elsif exists(select from private.estornos_comerciais where saida=s.movimento)
     then motivo:='saida_estornada';
   elsif s.venda is not null and p->>'operacao' is distinct from 'VENDA' then motivo:='operacao_incompativel';
   elsif s.coberta<>s.quantidade or s.quantidade<>(select coalesce(sum(quantidade),0)
     from private.alocacoes_comerciais where saida=s.movimento) then motivo:='alocacao_incompleta'; end if;
 else
   select * into l from private.lotes_comerciais where id=nullif(p->>'lote','')::uuid;
   produto:=l.produto;
   if l.id is null then motivo:='lote_pendente'; end if;
 end if;
 select * into perfil from public.fiscal_perfis where id=nullif(p->>'perfil_id','')::uuid;
 select * into c from public.fiscal_classificacoes where produto_id=produto and estado='validado'
   and d <@ daterange(inicio,fim,'[]');
 if motivo is null then
   if d is null or not isfinite(d) or not exists(select from public.fiscal_tributos where id=nullif(p->>'tributo_id','')::uuid)
    or not exists(select from unnest(enum_range(null::public.operacao_matriz)) x where x::text=p->>'operacao')
    or not exists(select from unnest(enum_range(null::public.destinatario_matriz)) x where x::text=p->>'destinatario')
    or coalesce(p->>'uf_origem','') !~ '^[A-Z]{2}$' or coalesce(p->>'uf_destino','') !~ '^[A-Z]{2}$'
    or coalesce(p->>'condicao','') !~ '^[A-Z0-9_-]{1,64}$' or coalesce(p->>'beneficio','') !~ '^[A-Z0-9_-]{1,64}$'
    or nullif(p->>'municipio_origem','') !~ '^[0-9]{7}$' or nullif(p->>'municipio_destino','') !~ '^[0-9]{7}$'
   then motivo:='contexto_incompleto';
   elsif private.perfil_matriz_valido(perfil) is not true or not (d <@ daterange(perfil.inicio,perfil.fim,'[]'))
    or (p->>'operacao'='VENDA' and perfil.uf<>p->>'uf_origem')
    or (p->>'operacao'='COMPRA' and perfil.uf<>p->>'uf_destino')
   then motivo:='perfil_pendente';
   elsif private.classificacao_matriz_valida(c) is not true or not exists(select from public.produtos where id=produto)
   then motivo:='classificacao_pendente'; end if;
 end if;
 if motivo is null then
   if s.movimento is null then
     fracoes:=jsonb_build_array(private.avaliar_fracao(p,l,null,null,c,d));
   else
     select jsonb_agg(private.avaliar_fracao(p,b,s.movimento,a.quantidade,c,d) order by b.ordem)
     into fracoes from private.alocacoes_comerciais a join private.lotes_comerciais b on b.id=a.lote
      where a.saida=s.movimento;
   end if;
 end if;
 situacao:=case when motivo is not null or fracoes @> '[{"situacao":"pendente"}]' then 'pendente'
   when fracoes @> '[{"situacao":"conflitante"}]' then 'conflitante'
   when fracoes @> '[{"situacao":"ausente"}]' then 'ausente' else 'aplicavel' end;
 return jsonb_build_object('situacao',situacao,'motivo',motivo,'fracoes',fracoes,'produto',produto,
  'perfil',perfil.id,'regime',perfil.regime,'modalidade',perfil.modalidade_ibs_cbs,
  'classificacao',c.id,'grupo',c.grupo_id,'calculo_habilitado',false);
end $$;
revoke all on function private.aprovar_matriz(),private.padronizar_finalidade(),
 private.perfil_matriz_valido(public.fiscal_perfis),private.classificacao_matriz_valida(public.fiscal_classificacoes),
 private.avaliar_fracao(jsonb,private.lotes_comerciais,uuid,numeric,public.fiscal_classificacoes,date),
 public.simular_matriz(jsonb) from public,anon,authenticated;
grant execute on function public.simular_matriz(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
