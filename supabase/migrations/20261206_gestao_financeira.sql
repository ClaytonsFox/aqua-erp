-- valor_pago continua representando principal liquidado. O caixa registra o valor efetivo.
alter table public.financeiro
  add column centro_custo text,
  add column grupo_dre text check (grupo_dre in ('impostos', 'producao', 'administrativo')),
  add column recorrencia_id uuid,
  add column recorrencia_parcela integer,
  add column recorrencia_total integer;

create table public.financeiro_baixas (
  id uuid primary key default gen_random_uuid(),
  financeiro_id uuid not null references public.financeiro(id) on delete restrict,
  conta_financeira_id uuid references public.contas_financeiras(id),
  data_baixa date not null,
  principal numeric(14,2) not null check (principal > 0),
  juros numeric(14,2) not null default 0 check (juros >= 0),
  multa numeric(14,2) not null default 0 check (multa >= 0),
  desconto numeric(14,2) not null default 0 check (desconto >= 0),
  valor_efetivo numeric(14,2) generated always as (principal + juros + multa - desconto) stored,
  forma_pagamento text not null,
  criado_por uuid references public.usuarios(id),
  criado_em timestamptz not null default now(),
  check (principal + juros + multa >= desconto)
);

create index financeiro_baixas_titulo on public.financeiro_baixas(financeiro_id);
create index financeiro_baixas_data on public.financeiro_baixas(data_baixa, conta_financeira_id);
create index financeiro_competencia on public.financeiro(competencia, conta_financeira_id);
alter table public.financeiro_baixas enable row level security;
revoke all on table public.financeiro_baixas from anon, authenticated;
grant select on table public.financeiro_baixas to authenticated;
create policy "equipe le baixas financeiras" on public.financeiro_baixas
  for select to authenticated using ((select private.usuario_ativo()));

create function public.salvar_titulo_financeiro(
  p_id uuid, p_tipo public.tipo_lancamento_financeiro, p_descricao text,
  p_parceiro uuid, p_categoria text, p_centro text, p_grupo text,
  p_conta uuid, p_competencia date, p_vencimento date, p_valor numeric, p_meses integer
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  serie uuid;
  meses integer;
begin
  if not private.usuario_ativo() then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_tipo is null or nullif(btrim(p_descricao), '') is null
    or p_competencia is null or p_vencimento is null
    or p_valor is null or round(p_valor, 2) <= 0
    or p_meses is null or p_meses not between 1 and 120
    or (p_tipo = 'receber' and p_grupo is not null)
    or (p_tipo = 'pagar' and p_grupo is null)
    or (p_id is not null and p_meses <> 1) then
    raise exception 'Confira os dados do título.';
  end if;
  if p_conta is not null and not exists (
    select from public.contas_financeiras where id = p_conta and ativo
  ) then raise exception 'Selecione uma conta ativa.'; end if;
  if p_parceiro is not null and not exists (
    select from public.clientes_fornecedores where id = p_parceiro and ativo
      and (tipo = 'ambos' or (tipo = 'cliente' and p_tipo = 'receber') or (tipo = 'fornecedor' and p_tipo = 'pagar'))
  ) then raise exception 'Selecione um cliente ou fornecedor compatível.'; end if;

  if p_id is not null then
    update public.financeiro set
      tipo = p_tipo, descricao = btrim(p_descricao), parceiro_id = p_parceiro,
      categoria = nullif(btrim(p_categoria), ''), centro_custo = nullif(btrim(p_centro), ''), grupo_dre = p_grupo,
      conta_financeira_id = p_conta, competencia = p_competencia, vencimento = p_vencimento,
      valor_original = p_valor, valor_bruto = p_valor, valor_liquido = p_valor
    where id = p_id and venda_id is null and valor_pago = 0 and not conciliado and status in ('aberto', 'vencido');
    if not found then raise exception 'O título foi alterado ou já recebeu uma baixa.'; end if;
    return 1;
  end if;

  if p_meses > 1 then serie := gen_random_uuid(); end if;
  insert into public.financeiro (
    tipo, descricao, parceiro_id, categoria, centro_custo, grupo_dre, conta_financeira_id,
    competencia, vencimento, valor_original, valor_bruto, valor_liquido, criado_por,
    recorrencia_id, recorrencia_parcela, recorrencia_total
  )
  select p_tipo, btrim(p_descricao), p_parceiro, nullif(btrim(p_categoria), ''), nullif(btrim(p_centro), ''),
    p_grupo, p_conta, (p_competencia + make_interval(months => n))::date,
    (p_vencimento + make_interval(months => n))::date, p_valor, p_valor, p_valor, auth.uid(),
    serie, case when serie is not null then n + 1 end, case when serie is not null then p_meses end
  from generate_series(0, p_meses - 1) n;
  get diagnostics meses = row_count;
  return meses;
end;
$$;

create function public.baixar_titulo_financeiro(
  p_titulo uuid, p_data date, p_principal numeric, p_juros numeric, p_multa numeric,
  p_desconto numeric, p_forma text, p_conta uuid, p_saldo_esperado numeric, p_operacao uuid
) returns void language plpgsql security definer set search_path = '' as $$
declare
  titulo public.financeiro;
  restante numeric(14,2);
  conta uuid;
  principal numeric(14,2) := round(p_principal, 2);
  juros numeric(14,2) := round(p_juros, 2);
  multa numeric(14,2) := round(p_multa, 2);
  desconto numeric(14,2) := round(p_desconto, 2);
begin
  if not private.usuario_ativo() then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_operacao is null then raise exception 'Operação de baixa inválida.'; end if;
  select * into titulo from public.financeiro where id = p_titulo for update;
  if exists (select from public.financeiro_baixas where id = p_operacao and financeiro_id = p_titulo and criado_por = auth.uid()) then
    return;
  end if;
  if titulo.id is null or titulo.conciliado or titulo.status not in ('aberto', 'parcial', 'vencido') then
    raise exception 'Este título não está disponível para baixa.';
  end if;
  restante := titulo.valor_original - titulo.valor_pago;
  if p_saldo_esperado is distinct from restante then raise exception 'O saldo mudou. Reabra a baixa para conferir o saldo atualizado.'; end if;
  if p_data is null or p_data > (now() at time zone 'America/Sao_Paulo')::date
    or nullif(btrim(p_forma), '') is null or principal is null or principal <= 0 or principal > restante
    or juros is null or juros < 0 or multa is null or multa < 0 or desconto is null or desconto < 0
    or desconto > principal + juros + multa then raise exception 'Confira os valores e a data da baixa.'; end if;
  conta := coalesce(p_conta, titulo.conta_financeira_id);
  if conta is not null and not exists (select from public.contas_financeiras where id = conta and ativo) then
    raise exception 'Selecione uma conta financeira ativa.';
  end if;

  -- Preserva o acumulado de uma baixa antiga feita antes da existência do histórico.
  if titulo.valor_pago > 0 and titulo.pagamento is not null
    and not exists (select from public.financeiro_baixas where financeiro_id = titulo.id) then
    insert into public.financeiro_baixas (financeiro_id, conta_financeira_id, data_baixa, principal, forma_pagamento, criado_por)
    values (titulo.id, titulo.conta_financeira_id, titulo.pagamento, titulo.valor_pago,
      coalesce(titulo.forma_pagamento, 'Baixa anterior'), auth.uid());
  end if;

  insert into public.financeiro_baixas (
    id, financeiro_id, conta_financeira_id, data_baixa, principal, juros, multa, desconto, forma_pagamento, criado_por
  ) values (p_operacao, titulo.id, conta, p_data, principal, juros, multa, desconto, btrim(p_forma), auth.uid());

  update public.financeiro set valor_pago = titulo.valor_pago + principal,
    conta_financeira_id = coalesce(titulo.conta_financeira_id, conta),
    pagamento = greatest(titulo.pagamento, p_data), forma_pagamento = btrim(p_forma),
    status = case when principal = restante then 'quitado' else 'parcial' end::public.status_lancamento_financeiro
  where id = titulo.id;
end;
$$;

-- A conciliação fica disponível para uma baixa integral com encargos/desconto.
-- Títulos com várias baixas mantêm a regra de conciliação individual do módulo anterior.
create or replace function private.titulo_compativel(
  linha public.extratos_linhas, titulo public.financeiro, p_janela integer, p_tolerancia numeric
) returns boolean language sql stable set search_path = '' as $$
  select not (linha).conciliado and (linha).financeiro_id is null and not (titulo).conciliado
    and ((linha).valor > 0 and (titulo).tipo = 'receber' or (linha).valor < 0 and (titulo).tipo = 'pagar')
    and case
      when (titulo).status = 'quitado' then
        case when baixas.total = 1 then (baixas.conta is null or baixas.conta = (linha).conta_financeira_id)
          and abs(baixas.data - (linha).data_movimento) <= p_janela
          and abs(baixas.valor - abs((linha).valor)) <= p_tolerancia
        when baixas.total = 0 then ((titulo).conta_financeira_id is null or (titulo).conta_financeira_id = (linha).conta_financeira_id)
          and abs((titulo).pagamento - (linha).data_movimento) <= p_janela
          and abs((titulo).valor_pago - abs((linha).valor)) <= p_tolerancia
        else false end
      when (titulo).status in ('aberto', 'vencido') and (titulo).valor_pago = 0 then
        ((titulo).conta_financeira_id is null or (titulo).conta_financeira_id = (linha).conta_financeira_id)
        and abs((titulo).vencimento - (linha).data_movimento) <= p_janela
        and abs(coalesce((titulo).valor_liquido, (titulo).valor_original) - abs((linha).valor)) <= p_tolerancia
      else false end
  from lateral (
    select count(*) as total, max(b.data_baixa) as data, sum(b.valor_efetivo) as valor,
      (array_agg(b.conta_financeira_id))[1] as conta
    from public.financeiro_baixas b where b.financeiro_id = (titulo).id
  ) baixas;
$$;

create or replace function public.titulos_para_conciliar(p_linha uuid)
returns table (id uuid, descricao text, data_referencia date, valor_referencia numeric, status public.status_lancamento_financeiro)
language sql stable security definer set search_path = '' as $$
  select t.id, t.descricao,
    case when t.status = 'quitado' then coalesce(b.data_baixa, t.pagamento) else t.vencimento end,
    case when t.status = 'quitado' then coalesce(b.valor_efetivo, t.valor_pago)
      else coalesce(t.valor_liquido, t.valor_original) end, t.status
  from public.extratos_linhas l cross join public.financeiro t
  left join public.financeiro_baixas b on b.financeiro_id = t.id
  where private.usuario_ativo() and l.id = p_linha and private.titulo_compativel(l, t, 3, 0.01)
  order by t.descricao, t.id;
$$;

revoke all on function public.salvar_titulo_financeiro(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,date,numeric,integer),
  public.baixar_titulo_financeiro(uuid,date,numeric,numeric,numeric,numeric,text,uuid,numeric,uuid) from public, anon;
grant execute on function public.salvar_titulo_financeiro(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,date,numeric,integer),
  public.baixar_titulo_financeiro(uuid,date,numeric,numeric,numeric,numeric,text,uuid,numeric,uuid) to authenticated;

create function public.dados_relatorios_financeiros(p_inicio date, p_fim date, p_conta uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  resultado jsonb;
begin
  if not private.usuario_ativo() then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 3660 then
    raise exception 'Informe um período válido de até 3.660 dias.';
  end if;

  with caixa as (
    select t.id as titulo_id, b.data_baixa as data, t.tipo, b.valor_efetivo as valor, b.principal
    from public.financeiro_baixas b
    join public.financeiro t on t.id = b.financeiro_id
    where b.data_baixa <= p_fim
      and (p_conta is null or p_conta = coalesce(b.conta_financeira_id, case when t.conciliado then t.conta_financeira_id end))
    union all
    select t.id, t.pagamento, t.tipo, t.valor_pago, t.valor_pago from public.financeiro t
    where t.pagamento <= p_fim and t.valor_pago > 0
      and (p_conta is null or p_conta = t.conta_financeira_id)
      and not exists (select from public.financeiro_baixas b where b.financeiro_id = t.id)
  ),
  eventos as (
    select data, tipo, valor, true as realizado from caixa where data >= p_inicio
    union all
    select t.vencimento, t.tipo, t.valor_original - t.valor_pago, false
    from public.financeiro t where t.status in ('aberto', 'parcial', 'vencido')
      and t.valor_original > t.valor_pago and t.vencimento between p_inicio and p_fim
      and (p_conta is null or p_conta = t.conta_financeira_id)
  ),
  recebido_no_periodo as (
    select titulo_id, sum(principal) as principal from caixa where data >= p_inicio group by titulo_id
  ),
  diario as (
    select data,
      coalesce(sum(valor) filter (where tipo = 'receber' and realizado), 0) as entradas,
      coalesce(sum(valor) filter (where tipo = 'pagar' and realizado), 0) as saidas,
      coalesce(sum(valor) filter (where tipo = 'receber' and not realizado), 0) as entradas_previstas,
      coalesce(sum(valor) filter (where tipo = 'pagar' and not realizado), 0) as saidas_previstas
    from eventos group by data
  ),
  titulos as (
    select t.id, t.tipo, t.descricao, t.competencia, t.vencimento, t.adquirente_id,
      coalesce(nullif(t.categoria, ''), 'Sem categoria') as categoria,
      coalesce(nullif(t.centro_custo, ''), 'Sem centro de custo') as centro,
      t.parceiro_id, coalesce(p.nome_razao_social, 'Sem parceiro') as parceiro,
      coalesce(a.nome, 'Sem adquirente') as adquirente, t.conciliado, t.status,
      coalesce(t.valor_bruto, t.valor_original) as bruto, t.valor_taxa as taxa,
      coalesce(t.valor_liquido, t.valor_original) as liquido,
      coalesce(r.principal, 0) as principal_baixado,
      case
        when t.tipo = 'receber' then null
        when t.grupo_dre is not null then t.grupo_dre
        when lower(coalesce(t.categoria, '')) ~ '(imposto|tributo|iof)' then 'impostos'
        when lower(coalesce(t.categoria, '')) ~ '(ra[cç][aã]o|alevino|produ[cç][aã]o|engorda)' then 'producao'
        else 'administrativo'
      end as grupo
    from public.financeiro t
    left join public.clientes_fornecedores p on p.id = t.parceiro_id
    left join public.adquirentes_cartoes a on a.id = t.adquirente_id
    left join recebido_no_periodo r on r.titulo_id = t.id
    where t.competencia between p_inicio and p_fim and t.status <> 'cancelado'
      and (p_conta is null or p_conta = t.conta_financeira_id)
  ),
  pendencias as (
    select l.id, l.data_movimento as data, l.descricao, l.valor, c.nome as conta
    from public.extratos_linhas l join public.contas_financeiras c on c.id = l.conta_financeira_id
    where not l.conciliado and l.data_movimento between p_inicio and p_fim
      and (p_conta is null or p_conta = l.conta_financeira_id)
  )
  select jsonb_build_object(
    'saldoInicial',
      coalesce((select sum(saldo_inicial) from public.contas_financeiras where p_conta is null or id = p_conta), 0)
      + coalesce((select sum(case when tipo = 'receber' then valor else -valor end) from caixa where data < p_inicio), 0),
    'diario', coalesce((select jsonb_agg(to_jsonb(diario) order by data) from diario), '[]'::jsonb),
    'titulos', coalesce((select jsonb_agg(to_jsonb(titulos) order by competencia, id) from titulos), '[]'::jsonb),
    'pendencias', coalesce((select jsonb_agg(to_jsonb(pendencias) order by data, id) from pendencias), '[]'::jsonb)
  ) into resultado;

  return resultado;
end;
$$;

revoke all on function public.dados_relatorios_financeiros(date,date,uuid) from public, anon;
grant execute on function public.dados_relatorios_financeiros(date,date,uuid) to authenticated;
