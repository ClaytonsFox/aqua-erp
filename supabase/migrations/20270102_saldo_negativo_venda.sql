begin;

create or replace function public.aplicar_movimentacao_estoque()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  saldo_atual numeric(14,3);
  saldo_novo numeric(14,3);
begin
  select estoque_atual into saldo_atual
  from public.produtos where id = new.produto_id for update;
  if not found then raise exception 'Produto não encontrado.'; end if;

  saldo_novo := case new.tipo
    when 'entrada' then saldo_atual + new.quantidade
    when 'saida' then saldo_atual - new.quantidade
    else saldo_atual end;
  if saldo_novo < saldo_atual and saldo_novo < 0 then
    if pg_trigger_depth() < 2 or not exists (
      select from public.vendas
      where id = new.venda_id and status = 'pedido_confirmado' and permitir_estoque_negativo
    ) then
      raise exception 'Estoque insuficiente para esta saída.';
    end if;
  end if;

  update public.produtos set estoque_atual = saldo_novo where id = new.produto_id;
  if new.criado_por is null then new.criado_por := auth.uid(); end if;
  return new;
end;
$$;

create function private.proteger_saldo_negativo_direto()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.estoque_atual < 0 and (
    tg_op = 'INSERT' or (pg_trigger_depth() = 1 and new.estoque_atual < old.estoque_atual)
  ) then
    raise exception 'Saldo inicial ou ajuste direto não pode deixar o estoque negativo.';
  end if;
  return new;
end;
$$;

create trigger proteger_saldo_negativo_direto
before insert or update of estoque_atual on public.produtos
for each row execute function private.proteger_saldo_negativo_direto();

alter table public.produtos drop constraint produtos_estoque_atual_check;

commit;
