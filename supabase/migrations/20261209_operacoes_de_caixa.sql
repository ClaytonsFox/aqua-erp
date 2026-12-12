alter table public.financeiro_baixas
  add column data_estorno date,
  add column estornado_em timestamptz,
  add column estornado_por uuid references public.usuarios(id),
  add column motivo_estorno text,
  add constraint baixa_estorno_consistente check (
    (data_estorno is null and estornado_em is null and estornado_por is null and motivo_estorno is null)
    or (data_estorno >= data_baixa and estornado_em is not null and estornado_por is not null
      and motivo_estorno is not null and btrim(motivo_estorno) <> '')
  );
create index financeiro_baixas_estornos_data on public.financeiro_baixas(data_estorno)
  where data_estorno is not null;

create function public.estornar_baixa_financeira(
  p_titulo uuid, p_baixa uuid, p_data date, p_motivo text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  titulo public.financeiro;
  baixa public.financeiro_baixas;
  restante numeric(14,2);
  ultima_data date;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_data is null or p_data > (now() at time zone 'America/Sao_Paulo')::date
    or nullif(btrim(p_motivo), '') is null or length(btrim(p_motivo)) > 500 then
    raise exception 'Informe uma data válida e o motivo do estorno.';
  end if;

  select * into titulo from public.financeiro where id = p_titulo for update;
  if titulo.id is null or titulo.status = 'cancelado' then raise exception 'Título indisponível para estorno.'; end if;
  if titulo.conciliado or exists (select from public.extratos_linhas where financeiro_id = titulo.id) then
    raise exception 'Desfaça a conciliação bancária antes de estornar a baixa.';
  end if;

  if p_baixa is null then
    -- Materializa a baixa legada sem recriar um pagamento já estornado em uma repetição.
    select * into baixa from public.financeiro_baixas where id = titulo.id and financeiro_id = titulo.id for update;
    if not found then
      if titulo.pagamento is null or titulo.valor_pago <= 0
        or exists (select from public.financeiro_baixas where financeiro_id = titulo.id) then
        raise exception 'Não existe baixa antiga com data e valor para estornar.';
      end if;
      insert into public.financeiro_baixas (
        id, financeiro_id, conta_financeira_id, data_baixa, principal, forma_pagamento, criado_por
      ) values (
        titulo.id, titulo.id, titulo.conta_financeira_id, titulo.pagamento,
        titulo.valor_pago, coalesce(titulo.forma_pagamento, 'Não informada'), auth.uid()
      ) returning * into baixa;
    end if;
  else
    select * into baixa from public.financeiro_baixas where id = p_baixa and financeiro_id = titulo.id for update;
  end if;
  if baixa.id is null then raise exception 'Baixa não encontrada para este título.'; end if;
  if baixa.data_estorno is not null then
    if baixa.data_estorno = p_data and baixa.motivo_estorno = btrim(p_motivo) then return; end if;
    raise exception 'Esta baixa já foi estornada.';
  end if;
  if p_data < baixa.data_baixa then raise exception 'A data do estorno deve ser igual ou posterior à data da baixa.'; end if;
  if titulo.valor_pago < baixa.principal then raise exception 'O total baixado do título é incompatível com esta baixa.'; end if;

  update public.financeiro_baixas set data_estorno = p_data, estornado_em = now(),
    estornado_por = auth.uid(), motivo_estorno = btrim(p_motivo) where id = baixa.id;
  select max(data_baixa) into ultima_data from public.financeiro_baixas
    where financeiro_id = titulo.id and data_estorno is null;
  restante := titulo.valor_pago - baixa.principal;

  update public.financeiro set valor_pago = restante, pagamento = ultima_data,
    forma_pagamento = (select forma_pagamento from public.financeiro_baixas
      where financeiro_id = titulo.id and data_estorno is null order by data_baixa desc, criado_em desc, id desc limit 1),
    status = case when restante > 0 then 'parcial'
      when titulo.vencimento < (now() at time zone 'America/Sao_Paulo')::date then 'vencido'
      else 'aberto' end::public.status_lancamento_financeiro
  where id = titulo.id;
end;
$$;

create table public.conciliacoes_desfeitas (
  id uuid primary key default gen_random_uuid(),
  extrato_linha_id uuid not null,
  financeiro_id uuid not null,
  conta_financeira_id uuid not null,
  valor numeric(14,2) not null,
  motivo text not null,
  desfeito_em timestamptz not null default now(),
  desfeito_por uuid not null references public.usuarios(id)
);
alter table public.conciliacoes_desfeitas enable row level security;
revoke all on public.conciliacoes_desfeitas from anon, authenticated;

create function public.desfazer_conciliacao(p_linha uuid, p_titulo uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  linha public.extratos_linhas;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if nullif(btrim(p_motivo), '') is null or length(btrim(p_motivo)) > 500 then
    raise exception 'Informe o motivo para desfazer a conciliação.';
  end if;

  select * into linha from public.extratos_linhas where id = p_linha for update;
  if linha.id is null or not linha.conciliado or linha.financeiro_id is distinct from p_titulo or p_titulo is null then
    raise exception 'O vínculo mudou ou já foi desfeito.';
  end if;
  perform 1 from public.financeiro where id = p_titulo for update;
  insert into public.conciliacoes_desfeitas (extrato_linha_id, financeiro_id, conta_financeira_id, valor, motivo, desfeito_por)
    values (linha.id, p_titulo, linha.conta_financeira_id, linha.valor, btrim(p_motivo), auth.uid());
  update public.extratos_linhas set conciliado = false, financeiro_id = null where id = linha.id;
  update public.financeiro set conciliado = false where id = p_titulo;
  update public.contas_financeiras set saldo_atual = saldo_atual - linha.valor, atualizado_em = now()
    where id = linha.conta_financeira_id;
end;
$$;

create table public.transferencias_financeiras (
  id uuid primary key,
  conta_origem_id uuid not null references public.contas_financeiras(id),
  conta_destino_id uuid not null references public.contas_financeiras(id),
  data_movimento date not null,
  valor numeric(14,2) not null check (valor > 0),
  descricao text not null,
  criado_em timestamptz not null default now(),
  criado_por uuid not null references public.usuarios(id),
  data_estorno date check (data_estorno >= data_movimento),
  motivo_estorno text,
  estornado_em timestamptz,
  estornado_por uuid references public.usuarios(id),
  check (conta_origem_id <> conta_destino_id)
);
alter table public.transferencias_financeiras enable row level security;
revoke all on public.transferencias_financeiras from anon, authenticated;
grant select on public.transferencias_financeiras to authenticated;
create policy "financeiro le transferencias" on public.transferencias_financeiras for select to authenticated
  using ((select private.tem_permissao('financeiro')));
create index transferencias_data on public.transferencias_financeiras(data_movimento);
create index transferencias_estornos_data on public.transferencias_financeiras(data_estorno)
  where data_estorno is not null;

create function public.registrar_transferencia_financeira(
  p_id uuid, p_origem uuid, p_destino uuid, p_data date, p_valor numeric, p_descricao text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.tem_permissao('financeiro') then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_id is null or p_origem is null or p_destino is null or p_origem = p_destino or p_data is null
    or p_data > (now() at time zone 'America/Sao_Paulo')::date or p_valor is null or round(p_valor, 2) <= 0
    or nullif(btrim(p_descricao), '') is null or length(btrim(p_descricao)) > 500 then
    raise exception 'Confira a data, as contas, o valor e a descrição da transferência.';
  end if;
  if (select count(*) from public.contas_financeiras where ativo and id in (p_origem, p_destino)) <> 2 then
    raise exception 'Selecione duas contas financeiras ativas.';
  end if;

  insert into public.transferencias_financeiras (id, conta_origem_id, conta_destino_id, data_movimento, valor, descricao, criado_por)
    values (p_id, p_origem, p_destino, p_data, p_valor, btrim(p_descricao), auth.uid())
    on conflict (id) do nothing;
  if not found and not exists (
    select from public.transferencias_financeiras
    where id = p_id and criado_por = auth.uid() and conta_origem_id = p_origem and conta_destino_id = p_destino
      and data_movimento = p_data and valor = round(p_valor, 2) and descricao = btrim(p_descricao)
  ) then raise exception 'Identificador de transferência já usado.'; end if;
end;
$$;

create function public.estornar_transferencia_financeira(p_id uuid, p_data date, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  transferencia public.transferencias_financeiras;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  select * into transferencia from public.transferencias_financeiras where id = p_id for update;
  if transferencia.id is null then raise exception 'Transferência não encontrada.'; end if;
  if p_data is null or p_data < transferencia.data_movimento or p_data > (now() at time zone 'America/Sao_Paulo')::date
    or nullif(btrim(p_motivo), '') is null or length(btrim(p_motivo)) > 500 then
    raise exception 'Informe uma data válida e o motivo do estorno.';
  end if;
  if transferencia.data_estorno is not null then
    if transferencia.data_estorno = p_data and transferencia.motivo_estorno = btrim(p_motivo) then return; end if;
    raise exception 'Esta transferência já foi estornada.';
  end if;
  update public.transferencias_financeiras set data_estorno = p_data, motivo_estorno = btrim(p_motivo),
    estornado_em = now(), estornado_por = auth.uid() where id = p_id;
end;
$$;

-- Mantém as baixas históricas no caixa e lança a contrapartida na data do estorno.
-- Transferências internas só entram no fluxo de uma conta específica.
do $patch$
declare
  alvo regprocedure := 'public.dados_relatorios_financeiros(date,date,uuid)'::regprocedure;
  definicao text;
  marcador text := '\),[[:space:]]+eventos as \(';
begin
  definicao := pg_get_functiondef(alvo);
  if definicao !~ marcador then raise exception 'A função de relatórios está diferente da versão esperada.'; end if;
  definicao := regexp_replace(definicao, marcador, $caixa$
    union all
    select t.id, b.data_estorno,
      case when t.tipo = 'receber' then 'pagar' else 'receber' end::public.tipo_lancamento_financeiro,
      b.valor_efetivo, -b.principal
    from public.financeiro_baixas b join public.financeiro t on t.id = b.financeiro_id
    where b.data_estorno <= p_fim
      and (p_conta is null or p_conta = b.conta_financeira_id)
    union all
    select null::uuid, evento.data, evento.tipo, tr.valor, 0::numeric
    from public.transferencias_financeiras tr
    cross join lateral (values
      (tr.data_movimento, tr.conta_origem_id, 'pagar'::public.tipo_lancamento_financeiro),
      (tr.data_movimento, tr.conta_destino_id, 'receber'::public.tipo_lancamento_financeiro),
      (tr.data_estorno, tr.conta_origem_id, 'receber'::public.tipo_lancamento_financeiro),
      (tr.data_estorno, tr.conta_destino_id, 'pagar'::public.tipo_lancamento_financeiro)
    ) evento(data, conta, tipo)
    where evento.conta = p_conta and evento.data <= p_fim
  ), eventos as ($caixa$);
  execute definicao;
end;
$patch$;

-- Uma baixa estornada continua no histórico, mas sai da busca por vínculos.
do $patch$
declare
  alvo regprocedure;
  definicao text;
  marcador text;
begin
  alvo := 'private.titulo_compativel(public.extratos_linhas,public.financeiro,integer,numeric)'::regprocedure;
  definicao := pg_get_functiondef(alvo);
  marcador := 'b.financeiro_id = (titulo).id';
  if position(marcador in definicao) = 0 then raise exception 'A função de compatibilidade está diferente da versão esperada.'; end if;
  execute replace(definicao, marcador, marcador || ' and b.data_estorno is null');

  alvo := 'public.titulos_para_conciliar(uuid)'::regprocedure;
  definicao := pg_get_functiondef(alvo);
  marcador := 'left join public.financeiro_baixas b on b.financeiro_id = t.id';
  if position(marcador in definicao) = 0 then raise exception 'A consulta de conciliação está diferente da versão esperada.'; end if;
  execute replace(definicao, marcador, marcador || ' and b.data_estorno is null');
end;
$patch$;

revoke all on function public.estornar_baixa_financeira(uuid,uuid,date,text),
  public.desfazer_conciliacao(uuid,uuid,text),
  public.registrar_transferencia_financeira(uuid,uuid,uuid,date,numeric,text),
  public.estornar_transferencia_financeira(uuid,date,text) from public, anon;
grant execute on function public.estornar_baixa_financeira(uuid,uuid,date,text),
  public.desfazer_conciliacao(uuid,uuid,text),
  public.registrar_transferencia_financeira(uuid,uuid,uuid,date,numeric,text),
  public.estornar_transferencia_financeira(uuid,date,text) to authenticated;

-- Lançamento à vista: cria o título e a respectiva baixa na mesma transação.
create function public.registrar_lancamento_caixa(
  p_id uuid, p_tipo public.tipo_lancamento_financeiro, p_descricao text, p_parceiro uuid,
  p_categoria text, p_centro text, p_grupo text, p_conta uuid, p_data date, p_valor numeric, p_forma text
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  valor numeric(14,2) := round(p_valor, 2);
begin
  if not private.tem_permissao('financeiro') then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_id is null or p_tipo is null or p_conta is null or valor is null or valor <= 0
    or p_data is null or nullif(btrim(p_descricao), '') is null or length(btrim(p_descricao)) > 500
    or (p_tipo = 'receber' and p_grupo is not null) or (p_tipo = 'pagar' and p_grupo is null) then
    raise exception 'Confira a conta, a data, a classificação e o valor do lançamento.';
  end if;
  if p_parceiro is not null and not exists (
    select from public.clientes_fornecedores where id = p_parceiro and ativo
      and (tipo = 'ambos' or (tipo = 'cliente' and p_tipo = 'receber') or (tipo = 'fornecedor' and p_tipo = 'pagar'))
  ) then raise exception 'Selecione um parceiro ativo e compatível.'; end if;

  insert into public.financeiro (id, tipo, descricao, parceiro_id, categoria, centro_custo, grupo_dre,
    conta_financeira_id, competencia, vencimento, valor_original, valor_bruto, valor_liquido, criado_por)
  values (p_id, p_tipo, btrim(p_descricao), p_parceiro, nullif(btrim(p_categoria), ''),
    nullif(btrim(p_centro), ''), p_grupo, p_conta, p_data, p_data, valor, valor, valor, auth.uid())
  on conflict (id) do nothing;
  if not found and not exists (
    select from public.financeiro_baixas b join public.financeiro t on t.id = b.financeiro_id
    where b.id = p_id and t.id = p_id and b.criado_por = auth.uid()
      and b.principal = valor and b.data_baixa = p_data and b.conta_financeira_id = p_conta and b.forma_pagamento = btrim(p_forma)
      and t.tipo = p_tipo and t.descricao = btrim(p_descricao) and t.parceiro_id is not distinct from p_parceiro
      and t.categoria is not distinct from nullif(btrim(p_categoria), '')
      and t.centro_custo is not distinct from nullif(btrim(p_centro), '') and t.grupo_dre is not distinct from p_grupo
  ) then raise exception 'Identificador de lançamento já usado.'; end if;

  perform public.baixar_titulo_financeiro(p_id, p_data, valor, 0, 0, 0, p_forma, p_conta, valor, p_id);
end;
$$;
revoke all on function public.registrar_lancamento_caixa(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,numeric,text) from public, anon;
grant execute on function public.registrar_lancamento_caixa(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,numeric,text) to authenticated;
