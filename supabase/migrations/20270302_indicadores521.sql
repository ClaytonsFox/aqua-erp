begin;
-- Guarda apenas uma prova auxiliar. Nenhum gatilho ou escrita nas fontes operacionais.
create table private.provas521(
 captura uuid primary key references private.margens, assinatura bytea not null);
revoke all on private.provas521 from public,anon,authenticated,service_role;
create trigger imutavel521 before update or delete or truncate on private.provas521
 for each statement execute function private.fiscal_imutavel();

-- Conjunto fechado durante a migração. Assinar o multiconjunto das linhas, sem
-- depender da ordem física, de timestamps de edição ou de contadores aproximados.
do $instalar$
declare expressoes text;
begin
 select string_agg(format(
 '(select sha256(coalesce(string_agg(x,''''::bytea order by x),''''::bytea)) from (select sha256(pg_catalog.record_send(t)) x from %I.%I t) s)',
 n.nspname,c.relname),' || ' order by n.nspname,c.relname)
 into expressoes from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','private') and c.relkind='r' and not c.relispartition
 and c.relname not in ('margens','filas_fiscais','provas521','xml_arquivos','xml_eventos','xml_chaves','revisoes52');
 execute format('create function private.assinatura521() returns bytea language sql stable set search_path='''' as %L',
 'select sha256(date_send(current_date)||'||expressoes||')');
end $instalar$;
alter function public.gravar_margens(date,date,jsonb,jsonb) set schema private;
revoke all on function private.assinatura521(),private.gravar_margens(date,date,jsonb,jsonb) from public,anon,authenticated,service_role;
create function public.gravar_margens(p_inicio date,p_fim date,p_base jsonb,p_dados jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare antes bytea; chave uuid;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 antes:=private.assinatura521();
 chave:=private.gravar_margens(p_inicio,p_fim,p_base,p_dados);
 if antes=private.assinatura521() then
 insert into private.provas521 values(chave,antes);
 end if;
 return chave;
end $$;
revoke all on function public.gravar_margens(date,date,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gravar_margens(date,date,jsonb,jsonb) to authenticated;

create or replace function public.intelligence(p_de date,p_ate date,p_grupo text default 'produto',p_busca text default '',
 p_pagina int default 0,p_lista text default 'Vendas') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare e public.empresa; h private.margens; ind jsonb; atual boolean:=false; res jsonb;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into strict e from public.empresa;
 if p_lista is null or p_lista not in ('Vendas','Pendentes','Contribuição','Títulos','Vencidos','Caixa','Estoque','Mínimo','Fiscal','Perdas','Produção') or p_de is null or p_ate is null or p_ate-p_de not between 0 and 365 or p_pagina is null or p_pagina not between 0 and 1000000
 or p_grupo is null or p_grupo not in ('produto','atividade','especie','procedencia','cliente','vendedor')
 or p_busca is null or length(p_busca)>80 then raise exception 'Filtros inválidos';end if;
 select * into h from private.margens where inicio=p_de and fim=p_ate order by versao desc limit 1;
 ind:=h.memoria->'indicadores';
 if ind is not null then
 -- Compara apenas para validar evidências. Nunca substitui o resultado armazenado.
 if (select count(*) from public.vendas where data_venda between p_de and p_ate)=jsonb_array_length(h.memoria->'vendas') then
 select exists(select from private.provas521 where captura=h.id and assinatura=private.assinatura521()) into atual;
 if not atual then
 atual:=(public.ler_margens(p_de,p_ate)-'historico'-'motor')=(h.memoria-'dados'-'planos'-'indicadores'-'motor')
 and ind->'dre'=public.dados_dre_gerencial(p_de,p_ate);
 end if;
 end if;
 end if;
 with capturadas as materialized (
 select key::uuid venda,value memoria from jsonb_each(ind->'vendas')
 ), vendas as materialized (
 select v.id,v.numero,v.data_venda dia,v.total,v.status,
 case when k.operacao='devolucao' then 'Devolvidas' when k.venda_id is not null or v.status='cancelada' then 'Canceladas'
 when v.status='pedido_confirmado' then 'Elegíveis' else 'Outras' end classe,
 capturadas.memoria
 from public.vendas v left join capturadas on capturadas.venda=v.id left join private.cancelamentos_venda k on k.venda_id=v.id
 where v.data_venda between p_de and p_ate),
 linhas as materialized (
 select v.id,v.numero,l->'grupo'->>p_grupo nome,l->'grupo'->>'lote' lote,
 (l#>>'{valores,receita}')::numeric receita,(l#>>'{valores,contribuicao}')::numeric mc,
 (l#>>'{valores,resultado}')::numeric resultado,v.memoria#>array['comparacoes',l->>'item'] comp
 from vendas v cross join lateral jsonb_array_elements(v.memoria->'linhas') l
 where atual and v.classe='Elegíveis' and strpos(lower(l->'grupo'->>p_grupo),lower(trim(p_busca)))>0),
 grupos as (select nome,round(sum(mc)/100,2) mc,round(sum(receita)/100,2) receita,
 round(100*sum(mc)/nullif(sum(receita),0),2) margem from linhas group by nome),
 dias as (select dia,sum(total) valor from vendas where classe='Elegíveis' group by dia),
 titulos as materialized (select id,tipo,vencimento,valor_original-valor_pago saldo from public.financeiro
 where status in ('aberto','parcial','vencido') and vencimento between p_de and p_ate),
 caixa as materialized (select b.id,x.dia,x.evento,f.tipo,x.valor from public.financeiro_baixas b join public.financeiro f on f.id=b.financeiro_id
 cross join lateral (values(b.data_baixa,'Baixa',b.valor_efetivo),(b.data_estorno,'Estorno',-b.valor_efetivo)) x(dia,evento,valor)
 where x.dia between p_de and p_ate),
 produtos as materialized (select p.id,p.nome,p.estoque_atual,p.estoque_minimo,p.unidade_medida,
 not exists(select from public.fiscal_classificacoes c where c.produto_id=p.id and c.estado='validado' and c.inicio<=current_date and (c.fim is null or c.fim>=current_date)) pendente
 from public.produtos p where p.ativo),
 perdas as materialized (select id,tipo,prejuizo from public.perdas_operacionais where competencia between p_de and p_ate),
 lotes as materialized (select a.lote,a.registro,p.nome,l.quantidade,p.unidade_medida from private.producao_comercial a
 join private.lotes_comerciais l on l.id=a.lote join public.produtos p on p.id=l.produto
 join public.movimentacoes_estoque m on m.id=l.entrada where m.data_movimentacao::date between p_de and p_ate),
 fontes as (
 select v.id::text id,'Venda '||numero titulo,dia||' · '||classe||' · '||status||
 case when p_lista='Pendentes' then ' · '||case when atual then coalesce(memoria->>'erro','Evidência ausente')
 when ind is null then 'Sem versão para o período' else 'Versão desatualizada' end else '' end detalhe,total::text valor from vendas v
 where p_lista='Vendas' or (p_lista='Pendentes' and classe='Elegíveis' and (not atual or coalesce(memoria->>'classe','')<>'Conciliadas'))
 union all select id::text,'Venda '||numero,nome||' · lote '||lote||coalesce(' · '||(comp->>'tipo')||' '||(comp->>'margem')||'% / observada '||(comp->>'observada')||'%',' · sem comparação'),
 round(mc/100,2)::text from linhas where p_lista='Contribuição'
 union all select id::text,tipo::text,vencimento::text,saldo::text from titulos where p_lista='Títulos' or (p_lista='Vencidos' and tipo='receber' and saldo>0 and vencimento<current_date)
 union all select id::text,evento||' · '||tipo,dia::text,valor::text from caixa where p_lista='Caixa'
 union all select id::text,nome,'Saldo '||estoque_atual||' '||unidade_medida||' · mínimo '||coalesce(estoque_minimo::text,'—'),null from produtos
 where p_lista='Estoque' or (p_lista='Mínimo' and estoque_atual<=estoque_minimo) or (p_lista='Fiscal' and pendente)
 union all select id::text,tipo::text,'Perda operacional',prejuizo::text from perdas where p_lista='Perdas'
 union all select lote::text,nome,quantidade||' '||unidade_medida||' · '||registro,null from lotes where p_lista='Produção'),
 pagina as (select * from fontes order by titulo,id,detalhe limit 12 offset p_pagina*12)
 select jsonb_build_object('empresa',e.id,'nome',e.razao_social,'versao',h.versao,'instante',h.instante,'atual',atual,
 'estado',case when ind is null then 'Sem versão 4.3.2' when not atual then 'Versão desatualizada' else ind->>'estado' end,
 'cobertura',case when atual then ind->'cobertura' end,'conciliacao',case when atual then ind->'conciliacao' end,
 'vendas',(select count(*) from vendas where classe='Elegíveis'),'receita',(select sum(total)::text from vendas where classe='Elegíveis'),
 'canceladas',(select count(*) from vendas where classe='Canceladas'),'devolvidas',(select count(*) from vendas where classe='Devolvidas'),
 'serie',(select jsonb_agg(jsonb_build_object('dia',dia,'valor',valor::text) order by dia) from dias),
 'ranking',(select jsonb_agg(jsonb_build_object('nome',nome,'mc',mc::text,'margem',margem::text) order by mc desc,nome) from (select * from grupos order by mc desc,nome limit 10) x),
 'negativas',(select count(*) from grupos where mc<0),'resultado',(select round(sum(resultado)/100,2)::text from linhas),
 'mc',(select round(sum(mc)/100,2)::text from linhas),'pagar',(select sum(saldo)::text from titulos where tipo='pagar'),
 'receber',(select sum(saldo)::text from titulos where tipo='receber'),'vencidos',(select count(*) from titulos where tipo='receber' and saldo>0 and vencimento<current_date),
 'caixa',(select sum(case when tipo='receber' then valor else -valor end)::text from caixa),
 'estornos',(select count(*) from caixa where evento='Estorno'),'estoque',(select count(*) from produtos),
 'minimo',(select count(*) from produtos where estoque_atual<=estoque_minimo),'fiscal',(select count(*) from produtos where pendente),
 'perdas',(select count(*) from perdas),'producao',(select count(*) from lotes),
 'total',(select count(*) from fontes),'pagina',(select jsonb_agg(to_jsonb(x) order by titulo,id,detalhe) from pagina x))
 into res;
 return res;
end $$;
revoke all on function public.intelligence(date,date,text,text,int,text) from public,anon,authenticated,service_role;
grant execute on function public.intelligence(date,date,text,text,int,text) to authenticated;
notify pgrst,'reload schema';
commit;
