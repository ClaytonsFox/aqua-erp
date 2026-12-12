begin;

create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions, pg_catalog;

create table public.produto_faixas_preco (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid not null references public.produtos(id) on delete cascade,
  qtd_minima numeric(14,3) not null check (qtd_minima > 0 and qtd_minima <> 'NaN'::numeric),
  qtd_maxima numeric(14,3) check (qtd_maxima >= qtd_minima and qtd_maxima <> 'NaN'::numeric),
  preco_unitario numeric(14,2) not null check (preco_unitario > 0 and preco_unitario <> 'NaN'::numeric),
  ativo boolean not null default true,
  constraint faixas_ativas_sem_sobreposicao exclude using gist
    (produto_id with =, numrange(qtd_minima, qtd_maxima, '[]') with &&) where (ativo)
);
create index produto_faixas_preco_produto_idx on public.produto_faixas_preco(produto_id, qtd_minima);

alter table public.produto_faixas_preco enable row level security;
revoke all on public.produto_faixas_preco from public, anon, authenticated;
grant select on public.produto_faixas_preco to authenticated;
create policy "estoque le todas as faixas" on public.produto_faixas_preco
  for select to authenticated using ((select private.tem_permissao('estoque')));
create policy "vendas le faixas ativas" on public.produto_faixas_preco
  for select to authenticated using (ativo and (select private.tem_permissao('vendas')));

-- Produto e faixas são gravados na mesma transação. A atualização do produto
-- também serializa a edição de preços com a gravação de itens de venda.
create function public.salvar_produto_com_faixas(
  p_id uuid, p_produto jsonb, p_faixas jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  dados public.produtos;
  produto public.produtos;
begin
  if not private.tem_permissao('estoque') then
    raise exception 'Usuário sem acesso à edição de produtos.';
  end if;
  if jsonb_typeof(p_faixas) is distinct from 'array' then
    raise exception 'Informe uma lista de faixas de preço.';
  end if;
  dados := jsonb_populate_record(null::public.produtos, p_produto);
  if p_id is null then
    insert into public.produtos (
      nome, descricao, categoria, unidade_medida, estoque_atual, estoque_minimo, custo_medio, preco_venda
    ) values (
      dados.nome, dados.descricao, dados.categoria, dados.unidade_medida,
      dados.estoque_atual, dados.estoque_minimo, dados.custo_medio, dados.preco_venda
    ) returning * into produto;
  else
    update public.produtos set
      codigo = dados.codigo, nome = dados.nome, descricao = dados.descricao,
      categoria = dados.categoria, unidade_medida = dados.unidade_medida,
      estoque_minimo = dados.estoque_minimo, custo_medio = dados.custo_medio, preco_venda = dados.preco_venda
    where id = p_id returning * into produto;
    if not found then raise exception 'Produto não encontrado.'; end if;
  end if;

  delete from public.produto_faixas_preco where produto_id = produto.id;
  insert into public.produto_faixas_preco (produto_id, qtd_minima, qtd_maxima, preco_unitario, ativo)
  select produto.id, faixa.qtd_minima, faixa.qtd_maxima, faixa.preco_unitario, faixa.ativo
  from jsonb_to_recordset(p_faixas) as faixa(
    qtd_minima numeric(14,3), qtd_maxima numeric(14,3), preco_unitario numeric(14,2), ativo boolean
  );
  if exists (
    select from public.produto_faixas_preco f
    where f.produto_id = produto.id and f.ativo and f.preco_unitario >= produto.preco_venda
  ) then
    raise exception 'O preço de cada faixa ativa deve ser menor que o preço padrão.';
  end if;
  return to_jsonb(produto) || jsonb_build_object(
    'produto_faixas_preco', coalesce((
      select jsonb_agg(f order by f.qtd_minima) from public.produto_faixas_preco f
      where f.produto_id = produto.id
    ), '[]'::jsonb)
  );
exception when exclusion_violation then
  raise exception 'As quantidades das faixas ativas não podem se sobrepor.';
end;
$$;

create function private.validar_preco_item_venda()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  venda_status public.status_venda;
  produto public.produtos;
  preco numeric(14,2);
  bruto numeric(14,2);
begin
  if tg_op = 'DELETE' then
    select status into venda_status from public.vendas where id = old.venda_id for update;
    if venda_status not in ('rascunho', 'orcamento') then
      raise exception 'Os itens só podem ser removidos de rascunhos ou orçamentos.';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and new.venda_id <> old.venda_id then
    raise exception 'O item não pode ser transferido para outro pedido.';
  end if;
  select status into venda_status from public.vendas where id = new.venda_id for update;
  if venda_status is null or venda_status not in ('rascunho', 'orcamento') then
    raise exception 'Os itens só podem ser alterados em rascunhos ou orçamentos.';
  end if;
  if exists (
    select from public.itens_venda i where i.venda_id = new.venda_id
      and i.produto_id = new.produto_id and i.id <> new.id
  ) then
    raise exception 'Informe a quantidade total do produto em uma única linha.';
  end if;

  select * into produto from public.produtos where id = new.produto_id for no key update;
  if not found or not produto.ativo then raise exception 'Produto indisponível para venda.'; end if;
  if new.quantidade is null or new.quantidade <= 0 or new.quantidade = 'NaN'::numeric then
    raise exception 'Informe uma quantidade válida.';
  end if;
  select f.preco_unitario into preco from public.produto_faixas_preco f
  where f.produto_id = produto.id and f.ativo and f.preco_unitario < produto.preco_venda
    and f.qtd_minima <= new.quantidade and (f.qtd_maxima is null or f.qtd_maxima >= new.quantidade);
  preco := coalesce(preco, produto.preco_venda);
  if new.preco_unitario is distinct from preco then
    raise exception 'O preço de % mudou. Atualize a página e revise o pedido.', produto.nome;
  end if;
  bruto := round(new.quantidade * preco, 2);
  if new.desconto is null or new.desconto < 0 or new.desconto > bruto then
    raise exception 'O desconto manual deve ficar entre zero e o valor do item.';
  end if;
  if new.desconto > 0 and not private.tem_permissao('administracao') then
    raise exception 'O desconto manual exige um administrador ativo.';
  end if;
  new.total_item := bruto - new.desconto;
  return new;
end;
$$;

revoke all on function public.salvar_produto_com_faixas(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.salvar_produto_com_faixas(uuid,jsonb,jsonb) to authenticated;
revoke all on function private.validar_preco_item_venda() from public, anon, authenticated;

create trigger item_venda_valida_preco
before insert or update or delete on public.itens_venda
for each row execute function private.validar_preco_item_venda();

notify pgrst, 'reload schema';
commit;
