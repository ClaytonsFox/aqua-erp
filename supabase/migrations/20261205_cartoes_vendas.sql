alter table public.vendas
  add column adquirente_id uuid references public.adquirentes_cartoes(id),
  add column antecipar_cartao boolean not null default false,
  add constraint vendas_adquirente_condicao check (
    adquirente_id is null or condicao_pagamento in (
      'cartao_debito', 'cartao_credito_vencimento', 'cartao_credito_parcelado',
      'cartao_alimentacao', 'cartao_refeicao'
    )
  ),
  add constraint vendas_antecipacao_cartao check (
    not antecipar_cartao or (
      adquirente_id is not null and condicao_pagamento in ('cartao_credito_vencimento', 'cartao_credito_parcelado')
    )
  );

create or replace function public.processar_status_venda()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  item record;
  vencimento date;
  quantidade_parcelas integer;
  indice integer;
  valor_parcela numeric(14,2);
  adquirente public.adquirentes_cartoes;
  percentual_taxa numeric(7,4);
  bruto_acumulado numeric(14,2) := 0;
  proximo_bruto_acumulado numeric(14,2);
  bruto_parcela numeric(14,2);
  taxa_parcela numeric(14,2);
  liquido_parcela numeric(14,2);
begin
  if new.status = 'pedido_confirmado' and old.status is distinct from 'pedido_confirmado' then
    if not new.permitir_estoque_negativo then
      for item in select i.produto_id, i.quantidade, p.estoque_atual, p.nome from public.itens_venda i join public.produtos p on p.id = i.produto_id where i.venda_id = new.id loop
        if item.estoque_atual < item.quantidade then raise exception 'Estoque insuficiente para o produto: %', item.nome; end if;
      end loop;
    end if;
    for item in select * from public.itens_venda where venda_id = new.id loop
      insert into public.movimentacoes_estoque(produto_id,tipo,quantidade,data_movimentacao,origem,observacoes,venda_id,criado_por) values(item.produto_id,'saida',item.quantidade,new.data_venda,'Venda #' || new.numero,'Venda confirmada #' || new.numero,new.id,new.criado_por);
    end loop;
    if new.adquirente_id is not null then
      select a.* into adquirente
      from public.adquirentes_cartoes a
      join public.contas_financeiras c on c.id = a.conta_financeira_id
      where a.id = new.adquirente_id and a.ativo and c.ativo
      for share of a, c;
      if not found then
        raise exception 'Selecione uma adquirente ativa com conta financeira ativa.';
      end if;

      quantidade_parcelas := case
        when new.condicao_pagamento = 'cartao_credito_parcelado' and not new.antecipar_cartao then new.parcelas
        else 1 end;
      percentual_taxa := case new.condicao_pagamento
        when 'cartao_debito' then adquirente.taxa_debito
        when 'cartao_credito_parcelado' then adquirente.taxa_credito_parcelado
        else adquirente.taxa_credito_avista end;

      for indice in 1..quantidade_parcelas loop
        vencimento := case
          when new.condicao_pagamento = 'cartao_credito_parcelado' and not new.antecipar_cartao
            then (new.data_venda + make_interval(months => indice))::date
          else new.data_venda + adquirente.prazo_recebimento_dias end;
        proximo_bruto_acumulado := round(new.total * indice / quantidade_parcelas, 2);
        bruto_parcela := proximo_bruto_acumulado - bruto_acumulado;
        taxa_parcela := round(proximo_bruto_acumulado * percentual_taxa / 100, 2)
          - round(bruto_acumulado * percentual_taxa / 100, 2);
        liquido_parcela := bruto_parcela - taxa_parcela;
        if liquido_parcela <= 0 then
          raise exception 'O valor líquido de cada recebimento do cartão precisa ser positivo.';
        end if;
        bruto_acumulado := proximo_bruto_acumulado;

        insert into public.financeiro (
          tipo, descricao, parceiro_id, venda_id, categoria, competencia, vencimento,
          valor_original, status, criado_por, conta_financeira_id, adquirente_id, forma_pagamento,
          valor_bruto, valor_taxa, valor_liquido, numero_parcela
        ) values (
          'receber', 'Venda #' || new.numero || case
            when quantidade_parcelas > 1 then ' - Parcela ' || indice || '/' || quantidade_parcelas
            when new.antecipar_cartao then ' - Antecipação de cartão' else '' end,
          new.cliente_id, new.id, 'Vendas', new.data_venda, vencimento,
          liquido_parcela, 'aberto', new.criado_por, adquirente.conta_financeira_id, adquirente.id,
          new.condicao_pagamento, bruto_parcela, taxa_parcela, liquido_parcela,
          indice || '/' || quantidade_parcelas
        );
      end loop;
    else
      quantidade_parcelas := case when new.condicao_pagamento = 'trinta_sessenta' then 2 when new.condicao_pagamento = 'cartao_credito_parcelado' then new.parcelas else 1 end;
      valor_parcela := round(new.total / quantidade_parcelas, 2);
      for indice in 1..quantidade_parcelas loop
        vencimento := case when new.condicao_pagamento = 'cartao_credito_parcelado' then (new.data_venda + make_interval(months => indice))::date else new.data_venda + case when new.condicao_pagamento = 'quinze_dias' then 15 when new.condicao_pagamento = 'trinta_dias' then 30 when new.condicao_pagamento = 'trinta_sessenta' then indice * 30 when new.condicao_pagamento = 'cartao_credito_vencimento' then 30 else 0 end end;
        insert into public.financeiro(tipo,descricao,parceiro_id,venda_id,categoria,competencia,vencimento,valor_original,valor_pago,status,criado_por) values('receber','Venda #' || new.numero || case when quantidade_parcelas > 1 then ' - Parcela ' || indice || '/' || quantidade_parcelas else '' end,new.cliente_id,new.id,'Vendas',new.data_venda,vencimento,case when indice = quantidade_parcelas then new.total - (valor_parcela * (quantidade_parcelas - 1)) else valor_parcela end,0,'aberto',new.criado_por);
      end loop;
    end if;
  end if;
  if new.status = 'cancelada' and old.status = 'pedido_confirmado' then
    for item in select * from public.itens_venda where venda_id = new.id loop
      insert into public.movimentacoes_estoque(produto_id,tipo,quantidade,data_movimentacao,origem,observacoes,venda_id,criado_por) values(item.produto_id,'entrada',item.quantidade,current_date,'Estorno Venda #' || new.numero,'Venda cancelada #' || new.numero,new.id,new.criado_por);
    end loop;
    update public.financeiro set status = 'cancelado' where venda_id = new.id and status in ('aberto','parcial','vencido');
  end if;
  return new;
end;
$$;


create function public.registrar_venda(
  p_cliente uuid, p_data date, p_condicao text, p_parcelas integer,
  p_adquirente uuid, p_antecipar boolean, p_confirmar boolean,
  p_permitir_negativo boolean, p_observacoes text, p_itens jsonb
) returns public.vendas
language plpgsql security invoker set search_path = ''
as $$
declare
  venda public.vendas;
begin
  if not private.usuario_ativo() then
    raise exception 'Usuário sem acesso a vendas.';
  end if;
  if not exists (
    select 1 from public.clientes_fornecedores
    where id = p_cliente and ativo and tipo in ('cliente', 'ambos')
  ) then
    raise exception 'Selecione um cliente ativo.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Adicione pelo menos um item à venda.';
  end if;
  if p_condicao in ('cartao_debito', 'cartao_credito_vencimento', 'cartao_credito_parcelado', 'cartao_alimentacao', 'cartao_refeicao')
    and not exists (
      select 1 from public.adquirentes_cartoes a
      join public.contas_financeiras c on c.id = a.conta_financeira_id
      where a.id = p_adquirente and a.ativo and c.ativo
    ) then
    raise exception 'Selecione uma adquirente ativa com conta financeira ativa.';
  end if;

  insert into public.vendas (
    cliente_id, data_venda, status, condicao_pagamento, parcelas, adquirente_id,
    antecipar_cartao, permitir_estoque_negativo, observacoes, criado_por
  ) values (
    p_cliente, p_data, 'orcamento', p_condicao, p_parcelas, p_adquirente,
    p_antecipar, p_permitir_negativo, p_observacoes, auth.uid()
  ) returning * into venda;

  insert into public.itens_venda (venda_id, produto_id, quantidade, preco_unitario, desconto, total_item)
  select venda.id, item.produto_id, item.quantidade, item.preco_unitario, item.desconto,
    greatest(0, item.quantidade * item.preco_unitario - item.desconto)
  from jsonb_to_recordset(p_itens)
    as item(produto_id uuid, quantidade numeric(14,3), preco_unitario numeric(14,2), desconto numeric(14,2));

  if p_confirmar then
    update public.vendas set status = 'pedido_confirmado' where id = venda.id returning * into venda;
  else
    select * into venda from public.vendas where id = venda.id;
  end if;
  return venda;
end;
$$;

revoke all on function public.registrar_venda(uuid,date,text,integer,uuid,boolean,boolean,boolean,text,jsonb) from public, anon;
grant execute on function public.registrar_venda(uuid,date,text,integer,uuid,boolean,boolean,boolean,text,jsonb) to authenticated;
