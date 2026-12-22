begin;
-- Registros independentes dos lançamentos do ERP. Não há FK com exclusão em cascata.
create table private.fiscal_snapshots (
 id uuid primary key default gen_random_uuid(),
 serie text not null, versao integer not null check(versao>0),
 anterior uuid unique references private.fiscal_snapshots(id),
 modo text not null check(modo in ('hipotese','venda')),
 data_operacao date, data_referencia date not null check(isfinite(data_referencia)),
 simulado_em timestamptz not null default clock_timestamp(),
 autor uuid not null default auth.uid(), parametros jsonb not null, evidencia jsonb not null,
 unique(serie,versao),
 check(modo<>'venda' or (data_operacao is not null and data_operacao=data_referencia))
);
create table private.fiscal_pareceres (
 id bigint generated always as identity primary key, regra uuid not null,
 conteudo jsonb not null, referencia text not null check(length(trim(referencia)) between 5 and 300),
 confirmado boolean not null, autor uuid not null default auth.uid(),
 instante timestamptz not null default clock_timestamp()
);
create index parecer_por_regra on private.fiscal_pareceres(regra,id desc);
revoke all on private.fiscal_snapshots,private.fiscal_pareceres from public,anon,authenticated,service_role;
create function private.fiscal_imutavel() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Histórico fiscal imutável. Registre uma nova versão.'; end $$;
create trigger preservar_snapshot before update or delete or truncate on private.fiscal_snapshots
 for each statement execute function private.fiscal_imutavel();
create trigger preservar_parecer before update or delete or truncate on private.fiscal_pareceres
 for each statement execute function private.fiscal_imutavel();

-- Todas as leituras de uma captura compartilham o snapshot MVCC da mesma instrução.
create function private.fiscal_evidencia(p jsonb) returns jsonb
language sql stable set search_path='' set timezone='UTC' as $$
 with consulta as materialized (select public.simular_matriz(p) r),
 saida as (select s.* from private.saidas_comerciais s where movimento=(p->>'saida')::uuid),
 dados as (
   select l.*,a.instante alocada_em, to_jsonb(a) alocacao
   from private.lotes_comerciais l
   left join private.alocacoes_comerciais a on a.lote=l.id and a.saida=(p->>'saida')::uuid
   where a.saida is not null or l.id=(p->>'lote')::uuid
 )
 select jsonb_build_object(
  'resultado',r,'versao_formato',1,
  'produto',(select jsonb_build_object('id',id,'codigo',codigo,'nome',nome) from public.produtos where id=(r->>'produto')::uuid),
  'perfil',(select to_jsonb(f) from public.fiscal_perfis f where id=(r->>'perfil')::uuid),
  'tributo',(select to_jsonb(t) from public.fiscal_tributos t where id=(p->>'tributo_id')::uuid),
  'classificacao',(select to_jsonb(c) from public.fiscal_classificacoes c where id=(r->>'classificacao')::uuid),
  'grupo',(select to_jsonb(g) from public.fiscal_grupos g where id=(r->>'grupo')::uuid),
  'saida',(select to_jsonb(s) from saida s),
  'venda',(select jsonb_build_object('id',v.id,'numero',v.numero,'data',v.data_venda,'status',v.status,'item',s.item)
    from saida s join public.vendas v on v.id=s.venda),
  'estorno',(select to_jsonb(e) from private.estornos_comerciais e where e.saida=(p->>'saida')::uuid),
  'lotes',coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object(
    'producao',(select to_jsonb(pr) from private.producao_comercial pr where pr.lote=d.id),
    'revisao_lote',rev.id,'revisao_saida',(select max(id) from private.revisoes_comerciais where saida=(p->>'saida')::uuid),
    'abertura_unica',rev.abertura_unica,
    'finalidade',(select jsonb_build_object('versao',f.id,'codigo',f.finalidade_padrao,'fonte',f.fonte,'instante',f.instante)
       from private.contextos_fiscais f where f.saida=(p->>'saida')::uuid and f.lote=d.id
       and f.revisao_lote=coalesce(rev.id,0) and (f.alocacao->>'instante')::timestamptz=d.alocada_em
       order by f.id desc limit 1)
    ) order by d.ordem)
    from dados d left join lateral (select id,abertura_unica from private.revisoes_comerciais
       where lote=d.id order by id desc limit 1) rev on true),'[]'::jsonb)
 ) from consulta
$$;

create function public.registrar_consulta_fiscal(p jsonb,p_modo text) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
 entrada jsonb; doc jsonb; chave text; ant private.fiscal_snapshots; novo private.fiscal_snapshots;
 efetiva date; referencia date; saida uuid:=nullif(p->>'saida','')::uuid; lote uuid:=nullif(p->>'lote','')::uuid;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 if p_modo is null or p_modo not in ('hipotese','venda') or num_nonnulls(saida,lote)<>1
   or (p_modo='venda' and (saida is null or p->>'operacao' is distinct from 'VENDA'))
 then raise exception 'Informe uma venda registrada ou uma hipótese'; end if;
 select jsonb_object_agg(key,value) into entrada from jsonb_each_text(p)
 where key in ('perfil_id','tributo_id','operacao','destinatario','uf_origem','uf_destino',
   'municipio_origem','municipio_destino','condicao','beneficio') or (key='finalidade' and lote is not null);
 if nullif(entrada->>'perfil_id','') is null or nullif(entrada->>'tributo_id','') is null then
   raise exception 'Selecione perfil e tributo'; end if;
 entrada:=entrada||jsonb_strip_nulls(jsonb_build_object('saida',saida,'lote',lote));
 chave:=concat_ws('/',p_modo,coalesce(saida,lote),(entrada->>'tributo_id')::uuid);
 perform pg_advisory_xact_lock(hashtextextended(chave,0));
 select * into ant from private.fiscal_snapshots where serie=chave order by versao desc limit 1;
 if saida is not null then
   select v.data_venda into efetiva from private.saidas_comerciais s
    left join public.vendas v on v.id=s.venda
    where s.movimento=saida and (p_modo='hipotese' or exists(select from public.itens_venda i
      where i.id=s.item and i.venda_id=v.id and i.produto_id=s.produto and i.quantidade=s.quantidade));
   if not found then raise exception 'Saída sem item de venda compatível'; end if;
 elsif not exists(select from private.lotes_comerciais where id=lote) then raise exception 'Lote inexistente'; end if;
 referencia:=nullif(p->>'data','')::date;
 if p_modo='venda' then
   if referencia is not null and referencia is distinct from efetiva then raise exception 'Data efetiva divergente'; end if;
   referencia:=efetiva;
 end if;
 if referencia is null or not isfinite(referencia) then raise exception 'Data de referência obrigatória'; end if;
 entrada:=entrada||jsonb_build_object('data',referencia);
 doc:=private.fiscal_evidencia(entrada);
 if (doc#>>'{venda,data}')::date is distinct from efetiva then raise exception 'Operação alterada. Atualize e repita.'; end if;
 insert into private.fiscal_snapshots(serie,versao,anterior,modo,data_operacao,data_referencia,parametros,evidencia)
 values(chave,coalesce(ant.versao,0)+1,ant.id,p_modo,efetiva,referencia,entrada,doc) returning * into novo;
 return (doc->'resultado')||jsonb_build_object('registro',to_jsonb(novo)-'evidencia'-'parametros'-'serie');
end $$;

-- Registra uma referência fornecida pelo administrador. Não assina em nome do contador.
create function public.registrar_parecer_fiscal(p_regra uuid,p_referencia text,p_confirmado boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 insert into private.fiscal_pareceres(regra,conteudo,referencia,confirmado)
 select id,to_jsonb(m),trim(p_referencia),p_confirmado from public.fiscal_matriz m
 where m.id=p_regra and m.estado='aprovada' for share;
 if not found then raise exception 'Selecione uma regra aprovada'; end if;
end $$;

create function public.prontidao_fiscal() returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare hoje date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 return (
 with ultimos as materialized (
  select distinct on (serie) * from private.fiscal_snapshots order by serie,versao desc
 ), atuais as materialized (
  select id,modo,parametros,evidencia,private.fiscal_evidencia(parametros) is distinct from evidencia as alterado
  from ultimos
 ), regras as (
  select m.*,coalesce(v.confirmado and v.conteudo=to_jsonb(m),false) as confirmada,v.referencia parecer
  from public.fiscal_matriz m left join lateral (select * from private.fiscal_pareceres
    where regra=m.id order by id desc limit 1) v on true
 ), lotes as (
  select l.id,l.ordem,l.produto,p.nome,case
    when private.retorno_pendente(m) then 'Devolução pendente'
    when l.entrada is null and rev.abertura_unica is not true then 'Abertura sem prova integral'
    when pr.lote is null and (l.fornecedor is null or nullif(trim(l.documento),'') is null) then 'Sem procedência'
   end motivo
  from private.lotes_comerciais l join public.produtos p on p.id=l.produto
  left join public.movimentacoes_estoque m on m.id=l.entrada
  left join private.producao_comercial pr on pr.lote=l.id
  left join lateral (select abertura_unica from private.revisoes_comerciais where lote=l.id order by id desc limit 1) rev on true
 )
 select jsonb_build_object('gerado_em',statement_timestamp(),'data',hoje,'calculo_habilitado',false,
  'produtos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'codigo',p.codigo,'nome',p.nome,
    'classificado',exists(select from public.fiscal_classificacoes c where c.produto_id=p.id
      and private.classificacao_matriz_valida(c) and hoje <@ daterange(c.inicio,c.fim,'[]'))) order by p.nome)
    from public.produtos p),'[]'),
  'lotes_pendentes',coalesce((select jsonb_agg(to_jsonb(l) order by ordem) from lotes l where motivo is not null),'[]'),
  'perfis',coalesce((select jsonb_agg(to_jsonb(f)||jsonb_build_object('completo',private.perfil_matriz_valido(f) is true))
    from public.fiscal_perfis f),'[]'),
  'classificacoes',coalesce((select jsonb_agg(to_jsonb(c)) from public.fiscal_classificacoes c),'[]'),
  'grupos',coalesce((select jsonb_agg(to_jsonb(g)) from public.fiscal_grupos g),'[]'),
  'tributos',coalesce((select jsonb_agg(to_jsonb(t)) from public.fiscal_tributos t),'[]'),
  'regras',coalesce((select jsonb_agg(to_jsonb(r) order by inicio,id) from regras r),'[]'),
  'pareceres',coalesce((select jsonb_agg(to_jsonb(p) order by id) from private.fiscal_pareceres p),'[]'),
  'sem_consulta',coalesce((select jsonb_agg(jsonb_build_object('saida',s.movimento,'numero',v.numero,'produto',p.nome))
    from private.saidas_comerciais s join public.vendas v on v.id=s.venda join public.produtos p on p.id=s.produto
    where not exists(select from private.estornos_comerciais where saida=s.movimento)
    and not exists(select from atuais a where a.modo='venda' and a.parametros->>'saida'=s.movimento::text)),'[]'),
  'consultas',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('ultima',a.id is not null,'alterada',a.alterado)
    order by s.simulado_em desc) from private.fiscal_snapshots s left join atuais a on a.id=s.id),'[]')
 ));
end $$;
revoke all on function private.fiscal_imutavel(),private.fiscal_evidencia(jsonb),
 public.registrar_consulta_fiscal(jsonb,text),public.registrar_parecer_fiscal(uuid,text,boolean),
 public.prontidao_fiscal() from public,anon,authenticated;
grant execute on function public.registrar_consulta_fiscal(jsonb,text),
 public.registrar_parecer_fiscal(uuid,text,boolean), public.prontidao_fiscal() to authenticated;
notify pgrst,'reload schema';
commit;
