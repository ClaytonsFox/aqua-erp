begin;

create function public.vendas_cartao_a_receber()
returns table(id uuid,numero bigint,cliente text,adquirente text,condicao text,parcelas integer,total numeric)
language sql stable security definer set search_path='' as $$
  select v.id,v.numero::bigint,coalesce(c.nome_razao_social,'Cliente não informado'),
    a.nome,v.condicao_pagamento,v.parcelas,v.total
  from public.vendas v
  join public.adquirentes_cartoes a on a.id=v.adquirente_id
  left join public.clientes_fornecedores c on c.id=v.cliente_id
  where private.tem_permissao('financeiro') and v.status='pedido_confirmado'
    and not exists(select from private.pagamentos_cartao_confirmados p where p.venda_id=v.id)
    and exists(select from public.financeiro f where f.venda_id=v.id and f.adquirente_id is not null
      and f.status in ('aberto','vencido') and f.valor_pago=0 and not f.conciliado)
  order by v.numero desc, v.id;
$$;
revoke all on function public.vendas_cartao_a_receber() from public,anon,authenticated;
grant execute on function public.vendas_cartao_a_receber() to authenticated;

do $$
declare
  definicao text := pg_get_functiondef('public.listar_repasses_cartao(uuid,date,date)'::regprocedure);
  anterior text := 'and f.status<>''cancelado''';
begin
  if strpos(definicao,anterior)=0 then raise exception 'Filtro de repasses anterior não localizado.'; end if;
  execute replace(definicao,anterior,anterior||
    ' and (p.venda_id is not null or f.valor_pago>0 or f.conciliado)');
end;
$$;

notify pgrst,'reload schema';
commit;
