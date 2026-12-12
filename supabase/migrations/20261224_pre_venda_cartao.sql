begin;
set local lock_timeout = '2s';

create function private.converter_pre_venda_pagamento(p_id uuid, p_revisao integer, p_forma text, p_conta uuid, p_adquirente uuid, p_parcelas integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pre_vendas;
  venda public.vendas;
  titulo public.financeiro;
  cartao boolean := p_forma in ('cartao_debito','cartao_credito_vencimento','cartao_credito_parcelado');
  operador uuid := auth.uid();
  dia date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.acesso_piloto_pre_venda('financeiro') then raise exception 'Acesso de caixa necessário.'; end if;
  select * into pedido from public.pre_vendas where id = p_id for update;
  if pedido.status = 'convertida' and pedido.revisao = p_revisao then return pedido.venda_id; end if;
  if not found or pedido.revisao is distinct from p_revisao or pedido.status <> 'aberta'
    or pedido.caixa_id is distinct from auth.uid() or pedido.caixa_ate <= clock_timestamp()
    or pedido.expira_em <= clock_timestamp() then raise exception 'Reabra o atendimento no caixa.'; end if;
  if p_forma is null or p_forma not in ('pix','dinheiro','cartao_debito','cartao_credito_vencimento','cartao_credito_parcelado') then
    raise exception 'Selecione uma forma de pagamento válida.';
  end if;
  if cartao then
    if p_adquirente is null or p_parcelas is null or
      (p_forma = 'cartao_credito_parcelado' and p_parcelas not between 2 and 12) or
      (p_forma <> 'cartao_credito_parcelado' and p_parcelas <> 1) or
      not exists (select 1 from public.adquirentes_cartoes a join public.contas_financeiras c on c.id=a.conta_financeira_id
        where a.id=p_adquirente and a.ativo and c.ativo) then
      raise exception 'Selecione uma adquirente ativa com conta configurada e confira as parcelas.';
    end if;
  elsif p_conta is null or not exists (select 1 from public.contas_financeiras where id=p_conta and ativo) then
    raise exception 'Selecione uma conta de recebimento ativa.';
  end if;

  perform p.id from public.produtos p join public.pre_venda_itens i on i.produto_id = p.id
    where i.pre_venda_id = p_id order by p.id for no key update;

  if not exists (select 1 from public.clientes_fornecedores
    where id = pedido.cliente_id and ativo and tipo in ('cliente','ambos')) then
    raise exception 'O cliente da pré-venda não está ativo.';
  end if;

  -- Libera a própria reserva apenas nesta transação. Em caso de erro, ela volta a valer.
  update public.pre_vendas set status = 'cancelada' where id = p_id;
  -- A permissão do caixa vale somente para converter os itens já travados deste pedido.
  -- Os gatilhos normais de venda validam preço e lançam estoque e financeiro.
  insert into public.vendas (cliente_id, data_venda, status, condicao_pagamento, parcelas,
    permitir_estoque_negativo, observacoes, criado_por, frete_valor, adquirente_id)
  values (pedido.cliente_id, dia, 'orcamento', p_forma, case when cartao then p_parcelas else 1 end, false,
    concat_ws(E'\n','Pré-venda #' || pedido.numero, nullif(pedido.observacoes,'')), pedido.vendedor_id, pedido.frete_valor, case when cartao then p_adquirente end) returning * into venda;
  perform set_config('request.jwt.claim.sub', pedido.vendedor_id::text, true);
  insert into public.itens_venda (venda_id, produto_id, quantidade, preco_unitario, desconto, total_item)
    select venda.id, produto_id, quantidade, preco_unitario, desconto, round(quantidade * preco_unitario, 2) - desconto
    from public.pre_venda_itens where pre_venda_id = p_id order by produto_id;
  perform set_config('request.jwt.claim.sub', operador::text, true);
  update public.vendas set status = 'pedido_confirmado' where id = venda.id returning * into venda;
  -- O cartão gera os recebíveis da adquirente pelo fluxo existente. A baixa ocorre no repasse.
  if not cartao then
    select * into strict titulo from public.financeiro where venda_id=venda.id and tipo='receber';
    perform public.baixar_titulo_financeiro(titulo.id,dia,titulo.valor_original,0,0,0,
      p_forma,p_conta,titulo.valor_original,gen_random_uuid());
  end if;
  update public.pre_vendas set status = 'convertida', venda_id = venda.id,
    caixa_id = null, caixa_ate = null, atualizada_em = clock_timestamp()
    where id = p_id returning * into pedido;
  perform private.enfileirar_expedicao(pedido, 'liberar');
  return venda.id;
end;
$$;
revoke all on function private.converter_pre_venda_pagamento(uuid,integer,text,uuid,uuid,integer) from public,anon,authenticated,service_role;

create or replace function public.converter_pre_venda(p_id uuid,p_revisao integer,p_forma text,p_conta uuid)
returns uuid language sql security definer set search_path = '' as $$
  select private.converter_pre_venda_pagamento(p_id,p_revisao,p_forma,p_conta,null,1);
$$;
revoke all on function public.converter_pre_venda(uuid,integer,text,uuid) from public,anon,authenticated,service_role;

create function public.atender_pre_venda_cartao(p_operador uuid,p_id uuid,p_revisao integer,p_forma text,p_adquirente uuid,p_parcelas integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_operador is null or p_forma is null or p_forma not in ('cartao_debito','cartao_credito_vencimento','cartao_credito_parcelado') then
    raise exception 'Dados do cartão inválidos.';
  end if;
  perform set_config('request.jwt.claim.sub',p_operador::text,true);
  perform private.converter_pre_venda_pagamento(p_id,p_revisao,p_forma,null,p_adquirente,p_parcelas);
end;
$$;
revoke all on function public.atender_pre_venda_cartao(uuid,uuid,integer,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.atender_pre_venda_cartao(uuid,uuid,integer,text,uuid,integer) to service_role;
notify pgrst, 'reload schema';
commit;
