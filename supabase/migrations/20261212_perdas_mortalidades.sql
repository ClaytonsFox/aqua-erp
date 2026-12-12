begin;
create table public.lotes_operacionais_estoque (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid not null references public.produtos(id),
  nome text not null check (length(trim(nome)) between 1 and 120),
  viveiro text not null check (length(trim(viveiro)) between 1 and 120),
  saldo numeric(14,3) not null check (saldo >= 0),
  custo_unitario numeric(14,2) check (custo_unitario >= 0),
  unique (produto_id, nome, viveiro)
);

create table public.perdas_operacionais (
  id uuid primary key,
  produto_id uuid not null references public.produtos(id),
  lote_id uuid references public.lotes_operacionais_estoque(id),
  lote text,
  viveiro text,
  produto text not null,
  categoria text not null,
  unidade text not null,
  tipo text not null check (tipo in ('mortalidade','fuga','descarte_sanitario','quebra_insumo','roubo_extravio','outros')),
  causa text not null check (length(trim(causa)) between 1 and 160),
  ocorrida_em timestamptz not null,
  competencia date not null,
  quantidade numeric(14,3) not null check (quantidade > 0),
  saldo_anterior numeric(14,3) not null check (saldo_anterior >= quantidade),
  custo_base numeric(14,2) not null check (custo_base >= 0),
  custo_unitario numeric(14,2) not null check (custo_unitario >= 0),
  prejuizo numeric(27,2) generated always as (round(quantidade * custo_unitario, 2)) stored,
  observacoes text,
  movimento_id uuid not null unique references public.movimentacoes_estoque(id),
  criado_por uuid not null references public.usuarios(id),
  responsavel text not null,
  criado_em timestamptz not null default now()
);
create index perdas_operacionais_periodo on public.perdas_operacionais (competencia, ocorrida_em);
create index perdas_operacionais_produto_periodo on public.perdas_operacionais (produto_id, competencia);

alter table public.lotes_operacionais_estoque enable row level security;
alter table public.perdas_operacionais enable row level security;
revoke all on public.lotes_operacionais_estoque, public.perdas_operacionais from anon, authenticated;
grant select on public.lotes_operacionais_estoque, public.perdas_operacionais to authenticated;
create policy lotes_operacionais_leitura on public.lotes_operacionais_estoque for select to authenticated
  using ((select private.tem_permissao('estoque')));
create policy perdas_operacionais_leitura on public.perdas_operacionais for select to authenticated
  using ((select private.tem_permissao('estoque')));

create function private.proteger_saldo_lotes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare reservado numeric;
begin
  select sum(saldo) into reservado from public.lotes_operacionais_estoque where produto_id = new.id and saldo > 0;
  if new.estoque_atual < reservado then
    raise exception 'A operação consumiria saldo reservado em lotes. Libere o saldo do lote antes de movimentar o estoque geral.';
  end if;
  return new;
end;
$$;
create trigger proteger_saldo_lotes before update of estoque_atual on public.produtos
for each row when (new.estoque_atual < old.estoque_atual) execute function private.proteger_saldo_lotes();

create function public.definir_saldo_lote_operacional(
  p_produto uuid, p_nome text, p_viveiro text, p_saldo numeric, p_custo numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare produto public.produtos; resultado uuid; reservado numeric;
begin
  if not private.tem_permissao('estoque') then raise exception 'Usuário sem acesso ao Estoque.'; end if;
  if p_saldo is null or p_saldo < 0 or p_saldo <> round(p_saldo, 3)
    or (p_custo is not null and (p_custo < 0 or p_custo <> round(p_custo, 2))) then
    raise exception 'Informe saldo e custo válidos.';
  end if;
  select * into produto from public.produtos where id = p_produto for update;
  if not found or not produto.ativo then raise exception 'Produto ativo não encontrado.'; end if;
  select coalesce(sum(saldo), 0) into reservado from public.lotes_operacionais_estoque
    where produto_id = p_produto and (nome, viveiro) <> (trim(p_nome), trim(p_viveiro));
  if reservado + p_saldo > produto.estoque_atual then raise exception 'O saldo alocado excede o estoque do produto.'; end if;
  insert into public.lotes_operacionais_estoque (produto_id, nome, viveiro, saldo, custo_unitario)
    values (p_produto, trim(p_nome), trim(p_viveiro), p_saldo, p_custo)
    on conflict (produto_id, nome, viveiro) do update set saldo = excluded.saldo, custo_unitario = excluded.custo_unitario
    returning id into resultado;
  return resultado;
end;
$$;

create function public.registrar_perda_operacional(
  p_id uuid, p_produto uuid, p_lote uuid, p_viveiro text, p_tipo text, p_causa text,
  p_data timestamptz, p_quantidade numeric, p_custo numeric, p_observacoes text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare produto public.produtos; lote public.lotes_operacionais_estoque;
  anterior numeric; custo numeric; base numeric; movimento uuid; dia date; autor text;
begin
  if not private.tem_permissao('estoque') then raise exception 'Usuário sem acesso ao Estoque.'; end if;
  if p_id is null or p_data is null or not isfinite(p_data) or p_data > now() + interval '5 minutes'
    or p_quantidade is null or p_quantidade <= 0 or p_quantidade <> round(p_quantidade, 3)
    or (p_custo is not null and (p_custo < 0 or p_custo <> round(p_custo, 2))) then
    raise exception 'Informe data, quantidade e custo válidos.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if exists (select 1 from public.perdas_operacionais where id = p_id) then
    if exists (select 1 from public.perdas_operacionais where id = p_id and criado_por = auth.uid()
      and produto_id = p_produto and lote_id is not distinct from p_lote and tipo = p_tipo
      and causa = trim(p_causa) and ocorrida_em = p_data and quantidade = p_quantidade
      and custo_unitario = coalesce(p_custo, custo_base)
      and observacoes is not distinct from nullif(trim(p_observacoes), '')
      and (p_lote is not null or viveiro is not distinct from nullif(trim(p_viveiro), ''))) then
      return p_id;
    end if;
    raise exception 'Já existe uma perda com este identificador.';
  end if;

  select * into produto from public.produtos where id = p_produto for update;
  if not found or not produto.ativo then raise exception 'Produto ativo não encontrado.'; end if;
  base := produto.custo_medio;
  if p_lote is not null then
    select * into lote from public.lotes_operacionais_estoque where id = p_lote and produto_id = p_produto for update;
    if not found then raise exception 'Lote inválido para o produto.'; end if;
    anterior := lote.saldo;
    base := coalesce(lote.custo_unitario, base);
    p_viveiro := lote.viveiro;
  else
    select produto.estoque_atual - coalesce(sum(saldo), 0) into anterior
      from public.lotes_operacionais_estoque where produto_id = p_produto;
  end if;
  if p_quantidade > anterior then raise exception 'Quantidade superior ao saldo disponível.'; end if;
  if p_lote is not null then
    update public.lotes_operacionais_estoque set saldo = saldo - p_quantidade where id = p_lote;
  end if;

  custo := coalesce(p_custo, base);
  dia := (p_data at time zone 'America/Sao_Paulo')::date;
  select nome into autor from public.usuarios where id = auth.uid();
  insert into public.movimentacoes_estoque
    (produto_id,tipo,quantidade,custo_unitario,data_movimentacao,origem,documento_referencia,observacoes,criado_por,motivo_classificado)
    values (p_produto,'saida',p_quantidade,custo,dia,'manual',p_id::text,
      concat_ws(' — ', trim(p_causa), nullif(trim(p_observacoes), '')),auth.uid(),
      case p_tipo when 'mortalidade' then 'mortalidade' when 'quebra_insumo' then 'quebra' else 'perda' end)
    returning id into movimento;

  insert into public.perdas_operacionais
    (id,produto_id,lote_id,lote,viveiro,produto,categoria,unidade,tipo,causa,ocorrida_em,competencia,
     quantidade,saldo_anterior,custo_base,custo_unitario,observacoes,movimento_id,criado_por,responsavel)
    values (p_id,p_produto,p_lote,lote.nome,nullif(trim(p_viveiro),''),produto.nome,produto.categoria::text,
      produto.unidade_medida::text,p_tipo,trim(p_causa),p_data,dia,p_quantidade,anterior,base,custo,
      nullif(trim(p_observacoes),''),movimento,auth.uid(),autor);
  return p_id;
end;
$$;

create function public.dados_perdas_operacionais(p_inicio date, p_fim date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.tem_permissao('estoque') then raise exception 'Usuário sem acesso ao Estoque.'; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 3660 then
    raise exception 'Informe um período válido de até 3.660 dias.';
  end if;
  return jsonb_build_object(
    'ocorrencias', coalesce((select jsonb_agg(to_jsonb(p) order by p.ocorrida_em desc, p.id)
      from public.perdas_operacionais p where p.competencia between p_inicio and p_fim), '[]'::jsonb),
    'produtos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'categoria', categoria,
      'unidade', unidade_medida, 'custo', custo_medio, 'saldo', estoque_atual) order by nome)
      from public.produtos where ativo), '[]'::jsonb),
    'lotes', coalesce((select jsonb_agg(to_jsonb(l) order by l.nome, l.viveiro)
      from public.lotes_operacionais_estoque l), '[]'::jsonb),
    'receitas', coalesce((select jsonb_object_agg(s.produto_id, s.receita) from (
      select i.produto_id, sum(i.total_item) as receita
      from public.itens_venda i join public.vendas v on v.id = i.venda_id
      where v.status = 'pedido_confirmado' and v.data_venda between p_inicio and p_fim
        and exists (select 1 from public.perdas_operacionais p
          where p.produto_id = i.produto_id and p.competencia between p_inicio and p_fim)
      group by i.produto_id
    ) s), '{}'::jsonb));
end;
$$;

create function public.total_perdas_operacionais(p_inicio date, p_fim date, p_conta uuid)
returns numeric language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.tem_permissao('financeiro') then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_conta is not null then return 0; end if;
  return (select coalesce(sum(prejuizo), 0) from public.perdas_operacionais
    where competencia between p_inicio and p_fim);
end;
$$;

revoke all on function private.proteger_saldo_lotes() from public, anon, authenticated;
revoke all on function public.definir_saldo_lote_operacional(uuid,text,text,numeric,numeric),
  public.registrar_perda_operacional(uuid,uuid,uuid,text,text,text,timestamptz,numeric,numeric,text),
  public.dados_perdas_operacionais(date,date), public.total_perdas_operacionais(date,date,uuid) from public, anon;
grant execute on function public.definir_saldo_lote_operacional(uuid,text,text,numeric,numeric),
  public.registrar_perda_operacional(uuid,uuid,uuid,text,text,text,timestamptz,numeric,numeric,text),
  public.dados_perdas_operacionais(date,date), public.total_perdas_operacionais(date,date,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
