begin;
create table private.margens(
 id uuid primary key default gen_random_uuid(), inicio date not null, fim date not null,
 versao bigint not null, anterior uuid references private.margens, autor uuid not null,
 instante timestamptz not null default clock_timestamp(), memoria jsonb not null,
 unique(inicio,fim,versao));
revoke all on private.margens from public,anon,authenticated,service_role;
create trigger preservar_margens before update or delete or truncate on private.margens
 for each statement execute function private.fiscal_imutavel();

create function public.ler_margens(p_inicio date,p_fim date,p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 if p_inicio is null or p_fim is null or p_fim-p_inicio not between 0 and 365 then raise exception 'Período inválido';end if;
 if p_id is not null then
 select to_jsonb(m) into strict r from private.margens m where id=p_id and inicio=p_inicio and fim=p_fim;
 return r;
 end if;
 with vendas as materialized (
 select v.id,v.numero,v.total,v.data_venda,v.status,k.operacao ajuste,case when k.operacao='devolucao' then v.total::text end devolucao,c.nome_razao_social cliente,v.cliente_id,
 coalesce(a.vendedor_id,p.vendedor_id) vendedor,a.id comissao_id,a.situacao,
 case when a.situacao in ('apurada','paga') then a.valor::text end comissao,
 p.id transporte,p.entrega,p.frete_empresa,p.frete_valor frete,p.status_entrega,
 exists(select from public.movimentacoes_estoque e where e.venda_id=v.id and e.tipo='entrada') retorno,
 (select public.consultar_simulacao(s.id) from private.simulacoes_comerciais s
 where s.tipo='VENDA' and s.operacao=v.id order by versao desc limit 1) sim
 from public.vendas v left join private.cancelamentos_venda k on k.venda_id=v.id left join public.clientes_fornecedores c on c.id=v.cliente_id
 left join public.comissoes_vendas_app a on a.venda_id=v.id
 left join lateral (select * from public.pre_vendas where venda_id=v.id order by id limit 1) p on true
 where v.data_venda::date between p_inicio and p_fim),
 itens as materialized (
 select v.id venda,i.id item,i.produto_id produto,p.nome,p.unidade_medida unidade,i.quantidade::text qtd,
 d.competencia,d.cancelada_em,d.bruto::text bruto,d.desconto::text desconto,
 case when not d.custo_ausente then d.custo::text end cmv,d.taxa::text taxa,
 (select jsonb_agg(jsonb_build_object('id',a.lote,'saida',s.movimento,'qtd',a.quantidade::text,
 'origem',l->>'origem','compra',l->'compra','entrada',l->'entrada','producao',l#>'{prova,producao}',
 'revisao',l->'revisao','tributos',case when v.sim->>'atual'='true' and v.sim#>>'{memoria,soma_simulada}' is not null then
 (select sum((t->>'simulado')::numeric)::text from jsonb_array_elements(v.sim#>'{memoria,linhas}') t
 where t->>'item'=i.id::text and t->>'lote'=a.lote::text) end) order by a.lote)
 from private.saidas_comerciais s join private.alocacoes_comerciais a on a.saida=s.movimento
 left join jsonb_array_elements(private.lotes_custo(i.produto_id)) l on l->>'id'=a.lote::text
 where s.item=i.id) lotes
 from vendas v join public.itens_venda i on i.venda_id=v.id join public.produtos p on p.id=i.produto_id
 left join private.dre_venda_itens d on d.item_id=i.id)
 select jsonb_build_object('motor','4.3.1','criterio','Receita líquida por item e quantidade por lote, maiores restos por UUID',
 'historico',coalesce((select jsonb_agg(to_jsonb(m)-'memoria' order by versao desc) from private.margens m where inicio=p_inicio and fim=p_fim),'[]'),
 'vendas',coalesce((select jsonb_agg((to_jsonb(v)-'sim')||jsonb_build_object('total',v.total::text,'simulacao',v.sim->'id',
 'tributos',case when v.sim->>'atual'='true' then v.sim#>>'{memoria,soma_simulada}' end,
 'itens',coalesce((select jsonb_agg(to_jsonb(i) order by item) from itens i where i.venda=v.id),'[]')) order by v.id) from vendas v),'[]'),
 'perdas',coalesce((select jsonb_agg(jsonb_build_object('id',id,'produto',produto_id,'tipo',tipo,'valor',prejuizo::text) order by id)
 from public.perdas_operacionais where competencia between p_inicio and p_fim),'[]'),
 'caixa',coalesce((select jsonb_agg(jsonb_build_object('baixa',b.id,'venda',f.venda_id,'data',x.dia,'valor',x.valor::text) order by b.id,x.dia,x.valor)
 from public.financeiro_baixas b join public.financeiro f on f.id=b.financeiro_id
 cross join lateral (values(b.data_baixa,b.valor_efetivo),(b.data_estorno,-b.valor_efetivo)) x(dia,valor)
 where f.tipo='receber' and f.venda_id is not null and x.dia between p_inicio and p_fim),'[]')) into r;
 return r;
end $$;

create function public.gravar_margens(p_inicio date,p_fim date,p_base jsonb,p_dados jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare n bigint; r jsonb; chave uuid; plano private.cenarios_preco; v jsonb; d jsonb; planos jsonb:='{}';
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 n:=private.proxima_fiscal('margens/'||p_inicio||'/'||p_fim);
 r:=public.ler_margens(p_inicio,p_fim);
 if r is distinct from p_base then raise exception 'Base alterada. Consulte novamente';end if;
 if jsonb_typeof(p_dados) is distinct from 'object' then raise exception 'Dados inválidos';end if;
 for v in select value from jsonb_array_elements(r->'vendas') loop
 d:=p_dados->(v->>'id');
 if d is not null and (jsonb_typeof(d)<>'object' or exists(select from jsonb_each(d) where jsonb_typeof(value)<>'string')) then raise exception 'Campos inválidos';end if;
 if nullif(d->>'plano','') is not null then
 select * into strict plano from private.cenarios_preco where id=(d->>'plano')::uuid;
 if (jsonb_array_length(v->'itens')=1 and plano.produto::text=v#>>'{itens,0,produto}'
 and plano.memoria->>'completo'='true' and length(trim(d->>'vinculo'))>4
 and plano.memoria#>>'{config,medida}'=v#>>'{itens,0,unidade}'
 and plano.memoria#>>'{config,canal}'=d->>'canal'
 and (v->>'data_venda')::date between (plano.memoria#>>'{config,inicio}')::date and (plano.memoria#>>'{config,fim}')::date
 and not exists(select from jsonb_array_elements(v#>'{itens,0,lotes}') l where not (plano.memoria#>'{config,lotes}' ? (l->>'id')))
 and exists(select from jsonb_array_elements(plano.memoria->'linhas') l
 where (l#>>'{entrada,volume}')::numeric=(v#>>'{itens,0,qtd}')::numeric)) is not true
 then raise exception 'Vínculo de planejamento incompatível';end if;
 planos:=planos||jsonb_build_object(v->>'id',to_jsonb(plano));
 end if;
 end loop;
 insert into private.margens(inicio,fim,versao,anterior,autor,memoria)
 values(p_inicio,p_fim,n,(r#>>'{historico,0,id}')::uuid,auth.uid(),
 (r-'historico')||jsonb_build_object('dados',p_dados,'planos',planos)) returning id into chave;
 return chave;
end $$;
revoke all on function public.ler_margens(date,date,uuid),public.gravar_margens(date,date,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.ler_margens(date,date,uuid),public.gravar_margens(date,date,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
