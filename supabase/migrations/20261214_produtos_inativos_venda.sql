begin;

create function private.validar_produto_ativo_na_venda()
returns trigger language plpgsql security definer set search_path = '' as $$
declare produto record;
begin
  if tg_table_name = 'itens_venda' then
    select p.nome, p.ativo into produto from public.produtos p
    where p.id = new.produto_id for no key update;
    if found and not produto.ativo then
      raise exception 'Produto inativo para venda: %.', produto.nome;
    end if;
  elsif new.status = 'pedido_confirmado' then
    if tg_op = 'UPDATE' and old.status = new.status then
      return new;
    end if;
    for produto in
      select p.nome, p.ativo from public.produtos p
      where exists (select 1 from public.itens_venda i where i.venda_id = new.id and i.produto_id = p.id)
      order by p.id for no key update of p
    loop
      if not produto.ativo then
        raise exception 'Produto inativo para venda: %.', produto.nome;
      end if;
    end loop;
  end if;

  return new;
end;
$$;

revoke all on function private.validar_produto_ativo_na_venda() from public, anon, authenticated;

create trigger venda_valida_produtos_ativos
before update of status on public.vendas
for each row execute function private.validar_produto_ativo_na_venda();

create trigger item_venda_valida_produto_ativo
before insert or update of produto_id, venda_id, quantidade on public.itens_venda
for each row execute function private.validar_produto_ativo_na_venda();

commit;
