alter type public.categoria_produto add value if not exists 'insumos_medicamentos';
alter type public.categoria_produto add value if not exists 'peixaria';
alter type public.categoria_produto add value if not exists 'equipamentos';
alter type public.categoria_produto add value if not exists 'bazar';
alter type public.unidade_medida add value if not exists 'saco';
alter type public.unidade_medida add value if not exists 'litro';

alter table public.movimentacoes_estoque
  add column if not exists parceiro_id uuid references public.clientes_fornecedores(id);

create or replace function public.aplicar_movimentacao_estoque()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  saldo_atual numeric(14,3);
  saldo_novo numeric(14,3);
begin
  select estoque_atual into saldo_atual from public.produtos where id = new.produto_id for update;
  if saldo_atual is null then
    raise exception 'Produto não encontrado.';
  end if;
  saldo_novo := case new.tipo when 'entrada' then saldo_atual + new.quantidade when 'saida' then saldo_atual - new.quantidade else saldo_atual end;
  if saldo_novo < 0 then
    raise exception 'Estoque insuficiente para esta saída.';
  end if;
  update public.produtos set estoque_atual = saldo_novo where id = new.produto_id;
  if new.criado_por is null then
    new.criado_por := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists movimentacao_atualiza_estoque on public.movimentacoes_estoque;
create trigger movimentacao_atualiza_estoque
before insert on public.movimentacoes_estoque
for each row execute procedure public.aplicar_movimentacao_estoque();
