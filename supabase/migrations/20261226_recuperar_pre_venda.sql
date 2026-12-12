begin;
set local lock_timeout = '2s';

create function public.recuperar_pedido_app(p_id uuid,p_revisao integer,p_cliente uuid,p_itens jsonb,p_detalhes jsonb)
returns public.pre_vendas language plpgsql security definer set search_path = '' as $$
declare pedido public.pre_vendas;
begin
  if not private.acesso_piloto_pre_venda('vendas') then raise exception 'Acesso de vendas necessário.'; end if;
  select * into pedido from public.pre_vendas where id=p_id and vendedor_id=auth.uid() for update;
  if not found or pedido.revisao is distinct from p_revisao or pedido.venda_id is not null
    or pedido.status not in ('aberta','expirada') or pedido.expira_em>clock_timestamp() then
    raise exception 'Somente um pedido expirado e sem venda pode ser recuperado pelo vendedor responsável.';
  end if;

  -- Se a validação de estoque ou preços falhar, a reativação também é revertida.
  update public.pre_vendas set status='aberta',expira_em=clock_timestamp()+interval '30 minutes',
    caixa_ate=null,caixa_id=null where id=pedido.id;
  return public.salvar_pedido_app(pedido.id,pedido.revisao,p_cliente,p_itens,p_detalhes);
end;
$$;
revoke all on function public.recuperar_pedido_app(uuid,integer,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.recuperar_pedido_app(uuid,integer,uuid,jsonb,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
