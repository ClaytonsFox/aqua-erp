begin;
create or replace function public.consulta_financeira_app(p_cliente uuid)
returns table (descricao text, vencimento date, situacao text)
language sql stable security definer set search_path = '' as $$
  select f.descricao, f.vencimento, f.status::text
  from public.financeiro f
  join public.vendas v on v.id=f.venda_id
  where f.parceiro_id=p_cliente and v.cliente_id=p_cliente and v.criado_por=auth.uid()
    and f.tipo='receber' and f.status<>'cancelado' and private.acesso_piloto_pre_venda('vendas')
  order by f.vencimento desc limit 30;
$$;
notify pgrst, 'reload schema';
commit;
