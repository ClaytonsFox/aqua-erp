alter type public.status_venda add value if not exists 'orcamento';
alter type public.status_venda add value if not exists 'pedido_confirmado';

alter table public.vendas
  add column if not exists condicao_pagamento text not null default 'a_vista',
  add column if not exists parcelas integer not null default 1 check (parcelas between 1 and 12),
  add column if not exists permitir_estoque_negativo boolean not null default false;

alter table public.movimentacoes_estoque
  add column if not exists venda_id uuid references public.vendas(id);

create or replace function public.aplicar_movimentacao_estoque()
returns trigger language plpgsql security definer set search_path = public as $$
declare saldo_atual numeric(14,3); saldo_novo numeric(14,3);
begin
  select estoque_atual into saldo_atual from public.produtos where id = new.produto_id for update;
  if saldo_atual is null then raise exception 'Produto não encontrado.'; end if;
  saldo_novo := case new.tipo when 'entrada' then saldo_atual + new.quantidade when 'saida' then saldo_atual - new.quantidade else saldo_atual end;
  if saldo_novo < 0 and new.venda_id is null then raise exception 'Estoque insuficiente para esta saída.'; end if;
  update public.produtos set estoque_atual = saldo_novo where id = new.produto_id;
  if new.criado_por is null then new.criado_por := auth.uid(); end if;
  return new;
end;
$$;

create or replace function public.recalcular_totais_venda()
returns trigger language plpgsql security definer set search_path = public as $$
declare venda uuid;
begin
  venda := coalesce(new.venda_id, old.venda_id);
  update public.vendas set subtotal = coalesce((select sum(quantidade * preco_unitario) from public.itens_venda where venda_id = venda),0), total = coalesce((select sum(total_item) from public.itens_venda where venda_id = venda),0) where id = venda;
  return coalesce(new, old);
end;
$$;
drop trigger if exists itens_recalculam_venda on public.itens_venda;
create trigger itens_recalculam_venda after insert or update or delete on public.itens_venda for each row execute procedure public.recalcular_totais_venda();

create or replace function public.processar_status_venda()
returns trigger language plpgsql security definer set search_path = public as $$
declare item record; vencimento date; quantidade_parcelas integer; indice integer; valor_parcela numeric(14,2);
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
    quantidade_parcelas := case when new.condicao_pagamento = 'trinta_sessenta' then 2 when new.condicao_pagamento = 'cartao_credito_parcelado' then new.parcelas else 1 end;
    valor_parcela := round(new.total / quantidade_parcelas, 2);
    for indice in 1..quantidade_parcelas loop
      vencimento := new.data_venda + case when new.condicao_pagamento = 'quinze_dias' then 15 when new.condicao_pagamento = 'trinta_dias' then 30 when new.condicao_pagamento = 'trinta_sessenta' then indice * 30 when new.condicao_pagamento = 'cartao_credito_vencimento' then 30 when new.condicao_pagamento = 'cartao_credito_parcelado' then indice * 30 else 0 end;
      insert into public.financeiro(tipo,descricao,parceiro_id,venda_id,categoria,competencia,vencimento,valor_original,valor_pago,status,criado_por) values('receber','Venda #' || new.numero || case when quantidade_parcelas > 1 then ' - Parcela ' || indice || '/' || quantidade_parcelas else '' end,new.cliente_id,new.id,'Vendas',new.data_venda,vencimento,case when indice = quantidade_parcelas then new.total - (valor_parcela * (quantidade_parcelas - 1)) else valor_parcela end,0,'aberto',new.criado_por);
    end loop;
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
drop trigger if exists venda_processa_status on public.vendas;
create trigger venda_processa_status after update of status on public.vendas for each row execute procedure public.processar_status_venda();
