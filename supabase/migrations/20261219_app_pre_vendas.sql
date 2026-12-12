begin;

alter table public.produtos add column elegivel_app boolean not null default false;

create table private.pre_venda_participantes (
  usuario_id uuid primary key references public.usuarios(id) on delete cascade
);
revoke all on private.pre_venda_participantes from public, anon, authenticated;

create function private.acesso_piloto_pre_venda(p_area text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.tem_permissao(p_area) and exists (
    select 1 from private.pre_venda_participantes where usuario_id = auth.uid()
  );
$$;
revoke all on function private.acesso_piloto_pre_venda(text) from public, anon;
grant execute on function private.acesso_piloto_pre_venda(text) to authenticated;

create function public.acesso_app_vendas()
returns boolean language sql stable security invoker set search_path = '' as $$
  select private.acesso_piloto_pre_venda('vendas')
    or private.acesso_piloto_pre_venda('financeiro')
    or private.acesso_piloto_pre_venda('estoque');
$$;
revoke all on function public.acesso_app_vendas() from public, anon;
grant execute on function public.acesso_app_vendas() to authenticated;

create function public.definir_produto_app_vendas(p_id uuid, p_elegivel boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.acesso_piloto_pre_venda('administracao') then
    raise exception 'Acesso administrativo do piloto necessário.';
  end if;
  update public.produtos set elegivel_app = p_elegivel
  where id = p_id and (ativo or not p_elegivel);
  if not found then raise exception 'Selecione um produto ativo.'; end if;
end;
$$;
revoke all on function public.definir_produto_app_vendas(uuid,boolean) from public, anon;
grant execute on function public.definir_produto_app_vendas(uuid,boolean) to authenticated;

create table public.pre_vendas (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  vendedor_id uuid not null references public.usuarios(id),
  cliente_id uuid not null references public.clientes_fornecedores(id),
  status text not null default 'aberta' check (status in ('aberta','cancelada','expirada','convertida')),
  revisao integer not null default 1,
  expira_em timestamptz not null,
  atualizada_em timestamptz not null default now(),
  venda_id uuid unique references public.vendas(id),
  caixa_id uuid references public.usuarios(id),
  caixa_ate timestamptz,
  check ((caixa_id is null) = (caixa_ate is null)),
  check ((status = 'convertida') = (venda_id is not null))
);

create table public.pre_venda_itens (
  pre_venda_id uuid not null references public.pre_vendas(id),
  produto_id uuid not null references public.produtos(id),
  quantidade numeric(14,3) not null check (quantidade > 0 and quantidade <> 'NaN'::numeric),
  preco_unitario numeric(14,2) not null check (preco_unitario >= 0),
  primary key (pre_venda_id, produto_id)
);

create table public.expedicao_fila (
  id bigint generated always as identity primary key,
  pre_venda_id uuid not null references public.pre_vendas(id),
  revisao integer not null,
  tipo text not null check (tipo in ('separar','revisar','cancelar','liberar')),
  dados jsonb not null,
  criada_em timestamptz not null default now(),
  tomada_por uuid references public.usuarios(id),
  tomada_em timestamptz,
  enviada_em timestamptz,
  tentativa_id uuid,
  confirmada_manualmente boolean not null default false,
  unique (pre_venda_id, revisao, tipo)
);

create index pre_venda_reservas_produto on public.pre_venda_itens (produto_id);
create index pre_venda_fila_aberta on public.pre_vendas (expira_em) where status = 'aberta';

alter table public.pre_vendas enable row level security;
alter table public.pre_venda_itens enable row level security;
alter table public.expedicao_fila enable row level security;
revoke all on public.pre_vendas, public.pre_venda_itens, public.expedicao_fila from public, anon, authenticated;
grant select on public.pre_vendas, public.pre_venda_itens, public.expedicao_fila to authenticated;

create policy pre_vendas_leitura on public.pre_vendas for select to authenticated
  using ((vendedor_id = (select auth.uid()) and (select private.acesso_piloto_pre_venda('vendas')))
    or (select private.acesso_piloto_pre_venda('financeiro')));
create policy pre_venda_itens_leitura on public.pre_venda_itens for select to authenticated
  using (exists (select 1 from public.pre_vendas pv where pv.id = pre_venda_id));
create policy expedicao_leitura on public.expedicao_fila for select to authenticated
  using ((select private.acesso_piloto_pre_venda('estoque')));

create function private.reservado_pre_venda(p_produto uuid, p_exceto uuid default null)
returns numeric language sql security definer set search_path = '' as $$
  select coalesce(sum(i.quantidade), 0)
  from public.pre_venda_itens i join public.pre_vendas pv on pv.id = i.pre_venda_id
  where i.produto_id = p_produto and pv.status = 'aberta' and pv.expira_em > clock_timestamp()
    and pv.id is distinct from p_exceto;
$$;

create function private.proteger_saldo_pre_vendas()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  lotes numeric;
  reservas numeric := private.reservado_pre_venda(new.id);
begin
  if reservas = 0 then return new; end if;
  select coalesce(sum(saldo), 0) into lotes from public.lotes_operacionais_estoque where produto_id = new.id;
  if new.estoque_atual < lotes + reservas then
    raise exception 'O saldo de % está reservado para pré-venda ou lote.', new.nome;
  end if;
  return new;
end;
$$;

create trigger proteger_saldo_pre_vendas before update of estoque_atual on public.produtos
  for each row when (new.estoque_atual < old.estoque_atual) execute function private.proteger_saldo_pre_vendas();

create function private.proteger_lote_pre_vendas()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  saldo_produto numeric;
  outros_lotes numeric;
  reservas numeric;
begin
  if tg_op = 'UPDATE' and new.produto_id = old.produto_id and new.saldo <= old.saldo then return new; end if;
  select estoque_atual into saldo_produto from public.produtos where id = new.produto_id for no key update;
  reservas := private.reservado_pre_venda(new.produto_id);
  if reservas = 0 then return new; end if;
  select coalesce(sum(saldo), 0) into outros_lotes from public.lotes_operacionais_estoque
    where produto_id = new.produto_id and id is distinct from new.id;
  if new.saldo + outros_lotes + reservas > saldo_produto then
    raise exception 'O saldo do produto já está comprometido em lotes ou pré-vendas.';
  end if;
  return new;
end;
$$;

create trigger proteger_lote_pre_vendas before insert or update of saldo, produto_id on public.lotes_operacionais_estoque
  for each row execute function private.proteger_lote_pre_vendas();

create function private.enfileirar_expedicao(p_pre_venda public.pre_vendas, p_tipo text)
returns void language sql security definer set search_path = '' as $$
  insert into public.expedicao_fila (pre_venda_id, revisao, tipo, dados)
  select p_pre_venda.id, p_pre_venda.revisao, p_tipo,
    jsonb_build_object('pedido', p_pre_venda.numero, 'cliente', c.nome_razao_social,
      'itens', (select coalesce(jsonb_agg(jsonb_build_object('produto', p.nome, 'codigo', p.codigo,
        'quantidade', i.quantidade, 'unidade', p.unidade_medida) order by p.nome, p.id), '[]'::jsonb)
        from public.pre_venda_itens i join public.produtos p on p.id = i.produto_id where i.pre_venda_id = p_pre_venda.id))
  from public.clientes_fornecedores c where c.id = p_pre_venda.cliente_id;
$$;

create function public.salvar_pre_venda(p_id uuid, p_revisao integer, p_cliente uuid, p_itens jsonb)
returns public.pre_vendas language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pre_vendas;
  item record;
  produto public.produtos;
  lote numeric;
  preco numeric;
begin
  if not private.acesso_piloto_pre_venda('vendas') then raise exception 'Acesso de vendas necessário.'; end if;
  if jsonb_typeof(p_itens) is distinct from 'array' then raise exception 'Informe uma lista de produtos.'; end if;
  if jsonb_array_length(p_itens) not between 1 and 100 then raise exception 'Informe de 1 a 100 produtos.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_itens) as x(produto_id uuid, quantidade numeric)
    group by produto_id having produto_id is null or count(*) > 1 or bool_or(
      quantidade is null or quantidade <= 0 or quantidade > 99999999999 or quantidade <> round(quantidade,3))) then
    raise exception 'Informe produtos únicos e quantidades válidas.';
  end if;
  if not exists (select 1 from public.clientes_fornecedores where id = p_cliente and ativo and tipo in ('cliente','ambos')) then
    raise exception 'Selecione um cliente ativo.';
  end if;
  if p_id is not null then
    select * into pedido from public.pre_vendas where id = p_id and vendedor_id = auth.uid() for update;
    if not found or pedido.status <> 'aberta' or pedido.revisao is distinct from p_revisao
      or pedido.expira_em <= clock_timestamp() or pedido.caixa_ate > clock_timestamp() then
      raise exception 'A pré-venda não está disponível para esta edição.';
    end if;
  end if;

  perform p.id from public.produtos p
    where p.id in (select produto_id from jsonb_to_recordset(p_itens) as x(produto_id uuid)
      union select produto_id from public.pre_venda_itens where pre_venda_id = p_id)
    order by p.id for no key update;

  if p_id is null then
    insert into public.pre_vendas(vendedor_id, cliente_id, expira_em)
    values (auth.uid(), p_cliente, clock_timestamp() + interval '30 minutes') returning * into pedido;
  else
    update public.pre_vendas set cliente_id = p_cliente, revisao = revisao + 1, caixa_id = null, caixa_ate = null,
      expira_em = clock_timestamp() + interval '30 minutes', atualizada_em = clock_timestamp()
    where id = p_id returning * into pedido;
    delete from public.pre_venda_itens where pre_venda_id = pedido.id;
  end if;

  for item in select * from jsonb_to_recordset(p_itens) as x(produto_id uuid, quantidade numeric) loop
    select * into produto from public.produtos where id = item.produto_id and ativo and elegivel_app;
    if not found then raise exception 'Produto indisponível no app.'; end if;
    select coalesce(sum(saldo), 0) into lote from public.lotes_operacionais_estoque where produto_id = produto.id;
    if produto.estoque_atual - lote - private.reservado_pre_venda(produto.id, pedido.id) < item.quantidade then
      raise exception 'Saldo disponível insuficiente para %.', produto.nome;
    end if;
    select f.preco_unitario into preco from public.produto_faixas_preco f where f.produto_id = produto.id and f.ativo
      and f.preco_unitario < produto.preco_venda and f.qtd_minima <= item.quantidade
      and (f.qtd_maxima is null or f.qtd_maxima >= item.quantidade);
    insert into public.pre_venda_itens values (pedido.id, produto.id, item.quantidade, coalesce(preco, produto.preco_venda));
  end loop;
  perform private.enfileirar_expedicao(pedido, case when p_id is null then 'separar' else 'revisar' end);
  return pedido;
end;
$$;

create function public.cancelar_pre_venda(p_id uuid, p_revisao integer)
returns void language plpgsql security definer set search_path = '' as $$
declare pedido public.pre_vendas;
begin
  if not private.acesso_piloto_pre_venda('vendas') then raise exception 'Acesso de vendas necessário.'; end if;
  update public.pre_vendas set status = 'cancelada', caixa_id = null, caixa_ate = null, atualizada_em = clock_timestamp()
  where id = p_id and revisao = p_revisao and vendedor_id = auth.uid() and status = 'aberta'
    and expira_em > clock_timestamp() and (caixa_ate is null or caixa_ate <= clock_timestamp())
  returning * into pedido;
  if not found then raise exception 'A pré-venda não está disponível para cancelamento.'; end if;
  perform private.enfileirar_expedicao(pedido, 'cancelar');
end;
$$;

create function public.expirar_pre_vendas()
returns integer language plpgsql security definer set search_path = '' as $$
declare pedido public.pre_vendas; total integer := 0;
begin
  for pedido in
    update public.pre_vendas set status = 'expirada', caixa_id = null, caixa_ate = null, atualizada_em = clock_timestamp()
    where status = 'aberta' and expira_em <= clock_timestamp() returning *
  loop
    perform private.enfileirar_expedicao(pedido, 'cancelar');
    total := total + 1;
  end loop;
  return total;
end;
$$;

revoke all on function private.reservado_pre_venda(uuid,uuid), private.proteger_saldo_pre_vendas(),
  private.proteger_lote_pre_vendas(), private.enfileirar_expedicao(public.pre_vendas,text),
  public.salvar_pre_venda(uuid,integer,uuid,jsonb), public.cancelar_pre_venda(uuid,integer), public.expirar_pre_vendas()
  from public, anon, authenticated;
grant execute on function public.salvar_pre_venda(uuid,integer,uuid,jsonb), public.cancelar_pre_venda(uuid,integer) to authenticated;
grant execute on function public.expirar_pre_vendas() to service_role;

create function public.travar_pre_venda_caixa(p_id uuid, p_revisao integer, p_travar boolean)
returns public.pre_vendas language plpgsql security definer set search_path = '' as $$
declare pedido public.pre_vendas;
begin
  if not private.acesso_piloto_pre_venda('financeiro') then raise exception 'Acesso de caixa necessário.'; end if;
  update public.pre_vendas
    set caixa_id = case when p_travar then auth.uid() end,
        caixa_ate = case when p_travar then least(expira_em, clock_timestamp() + interval '5 minutes') end,
        atualizada_em = clock_timestamp()
    where id = p_id and revisao = p_revisao and status = 'aberta' and expira_em > clock_timestamp()
      and (caixa_id = auth.uid() or (p_travar and (caixa_ate is null or caixa_ate <= clock_timestamp())))
    returning * into pedido;
  if not found then raise exception 'A pré-venda não está disponível para atendimento.'; end if;
  return pedido;
end;
$$;

create function public.converter_pre_venda(p_id uuid, p_revisao integer, p_forma text, p_conta uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pre_vendas;
  venda public.vendas;
  titulo public.financeiro;
  dia date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.acesso_piloto_pre_venda('financeiro') then raise exception 'Acesso de caixa necessário.'; end if;
  select * into pedido from public.pre_vendas where id = p_id for update;
  if pedido.status = 'convertida' and pedido.revisao = p_revisao then return pedido.venda_id; end if;
  if not found or pedido.revisao is distinct from p_revisao or pedido.status <> 'aberta'
    or pedido.caixa_id is distinct from auth.uid() or pedido.caixa_ate <= clock_timestamp()
    or pedido.expira_em <= clock_timestamp() then raise exception 'Reabra o atendimento no caixa.'; end if;
  if p_forma is null or p_forma not in ('pix','dinheiro') or p_conta is null
    or not exists (select 1 from public.contas_financeiras where id = p_conta and ativo) then
    raise exception 'Selecione uma conta ativa e o pagamento em PIX ou dinheiro.';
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
    permitir_estoque_negativo, observacoes, criado_por)
  values (pedido.cliente_id, dia, 'orcamento', p_forma, 1, false,
    'Pré-venda #' || pedido.numero, pedido.vendedor_id) returning * into venda;
  insert into public.itens_venda (venda_id, produto_id, quantidade, preco_unitario, desconto, total_item)
    select venda.id, produto_id, quantidade, preco_unitario, 0, round(quantidade * preco_unitario, 2)
    from public.pre_venda_itens where pre_venda_id = p_id order by produto_id;
  update public.vendas set status = 'pedido_confirmado' where id = venda.id returning * into venda;
  select * into strict titulo from public.financeiro where venda_id = venda.id and tipo = 'receber';
  perform public.baixar_titulo_financeiro(titulo.id, dia, titulo.valor_original, 0, 0, 0,
    p_forma, p_conta, titulo.valor_original, gen_random_uuid());
  update public.pre_vendas set status = 'convertida', venda_id = venda.id,
    caixa_id = null, caixa_ate = null, atualizada_em = clock_timestamp()
    where id = p_id returning * into pedido;
  perform private.enfileirar_expedicao(pedido, 'liberar');
  return venda.id;
end;
$$;

revoke all on function public.travar_pre_venda_caixa(uuid,integer,boolean),
  public.converter_pre_venda(uuid,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.travar_pre_venda_caixa(uuid,integer,boolean),
  public.converter_pre_venda(uuid,integer,text,uuid) to authenticated;

create function public.tomar_ordem_expedicao()
returns public.expedicao_fila language plpgsql security definer set search_path = '' as $$
declare ordem public.expedicao_fila;
begin
  if not private.acesso_piloto_pre_venda('estoque') then raise exception 'Acesso de expedição necessário.'; end if;
  -- Um bloqueio pendente exige conferência antes de qualquer reenvio.
  perform pg_catalog.pg_advisory_xact_lock(20261219, 1);
  if exists (select 1 from public.expedicao_fila where tomada_em is not null and enviada_em is null) then
    return null;
  end if;
  update public.expedicao_fila set tomada_por = auth.uid(), tomada_em = clock_timestamp(), tentativa_id = gen_random_uuid()
  where id = (select id from public.expedicao_fila where enviada_em is null order by id limit 1)
  returning * into ordem;
  return ordem;
end;
$$;

create function public.confirmar_envio_expedicao(p_id bigint, p_tentativa uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.acesso_piloto_pre_venda('estoque') then raise exception 'Acesso de expedição necessário.'; end if;
  update public.expedicao_fila set enviada_em = coalesce(enviada_em, clock_timestamp())
  where id = p_id and tomada_por = auth.uid() and tentativa_id = p_tentativa and tomada_em is not null;
  if not found then raise exception 'Ordem não atribuída a esta sessão.'; end if;
end;
$$;

create function public.conferir_impressao_expedicao(p_id bigint, p_tentativa uuid, p_saiu boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.acesso_piloto_pre_venda('estoque') then raise exception 'Acesso de expedição necessário.'; end if;
  if p_saiu is null then raise exception 'Informe o resultado da conferência.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(20261219, 1);
  update public.expedicao_fila
  set enviada_em = case when p_saiu then clock_timestamp() end,
      confirmada_manualmente = p_saiu,
      tentativa_id = null, tomada_por = null, tomada_em = null
  where id = p_id and tentativa_id = p_tentativa and enviada_em is null
    and tomada_em <= clock_timestamp() - interval '2 minutes';
  if not found then raise exception 'A ordem ainda está em processamento ou já foi atualizada.'; end if;
end;
$$;

revoke all on function public.tomar_ordem_expedicao(), public.confirmar_envio_expedicao(bigint,uuid),
  public.conferir_impressao_expedicao(bigint,uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.tomar_ordem_expedicao(), public.confirmar_envio_expedicao(bigint,uuid),
  public.conferir_impressao_expedicao(bigint,uuid,boolean) to authenticated;

commit;
