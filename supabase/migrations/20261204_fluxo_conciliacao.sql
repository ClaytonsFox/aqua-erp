-- Serializa importações por conta e mantém cada vínculo em uma única transação.
create unique index extratos_linhas_conta_identificador
  on public.extratos_linhas (conta_financeira_id, identificador_externo)
  where identificador_externo is not null and identificador_externo <> '';

create unique index extratos_linhas_titulo_unico
  on public.extratos_linhas (financeiro_id)
  where financeiro_id is not null;

drop policy "equipe importa extratos" on public.extratos_importados;
drop policy "equipe concilia linhas" on public.extratos_linhas;
create policy "equipe le extratos" on public.extratos_importados
  for select to authenticated using ((select private.usuario_ativo()));
create policy "equipe le linhas" on public.extratos_linhas
  for select to authenticated using ((select private.usuario_ativo()));

create function public.importar_extrato(
  p_conta uuid, p_arquivo text, p_tipo text, p_linhas jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  lote uuid;
  inseridas integer;
begin
  if not private.usuario_ativo() then
    raise exception 'Usuário sem acesso à importação.';
  end if;

  perform 1 from public.contas_financeiras where id = p_conta and ativo for update;
  if not found then
    raise exception 'Selecione uma conta financeira ativa.';
  end if;

  if jsonb_typeof(p_linhas) is distinct from 'array' or p_tipo not in ('ofx', 'csv')
    or nullif(btrim(p_arquivo), '') is null then
    raise exception 'Arquivo de extrato inválido.';
  end if;

  if jsonb_array_length(p_linhas) = 0 or exists (
    select 1 from jsonb_to_recordset(p_linhas)
      as linha(identificador text, data date, descricao text, valor numeric)
    where nullif(btrim(identificador), '') is null or data is null
      or descricao is null or valor is null or round(valor, 2) = 0
      or abs(valor) >= 1000000000000
  ) then
    raise exception 'O extrato precisa conter movimentos válidos.';
  end if;

  insert into public.extratos_importados (conta_financeira_id, nome_arquivo, tipo_arquivo, importado_por)
    values (p_conta, p_arquivo, p_tipo, auth.uid())
    returning id into lote;

  insert into public.extratos_linhas (
    extrato_importado_id, conta_financeira_id, data_movimento, descricao, valor, identificador_externo
  )
  select lote, p_conta, data, descricao, valor, identificador
  from jsonb_to_recordset(p_linhas) as linha(identificador text, data date, descricao text, valor numeric)
  on conflict do nothing;

  get diagnostics inseridas = row_count;
  if inseridas = 0 then
    delete from public.extratos_importados where id = lote;
  end if;
  return inseridas;
end;
$$;

create function private.titulo_compativel(
  linha public.extratos_linhas, titulo public.financeiro, p_janela integer, p_tolerancia numeric
) returns boolean
language sql stable set search_path = ''
as $$
  select not (linha).conciliado and (linha).financeiro_id is null
    and not (titulo).conciliado
    and ((titulo).conta_financeira_id is null or (titulo).conta_financeira_id = (linha).conta_financeira_id)
    and (((linha).valor > 0 and (titulo).tipo = 'receber') or ((linha).valor < 0 and (titulo).tipo = 'pagar'))
    and (
      ((titulo).status = 'quitado' and abs((titulo).pagamento - (linha).data_movimento) <= p_janela
        and abs((titulo).valor_pago - abs((linha).valor)) <= p_tolerancia)
      or ((titulo).status in ('aberto', 'vencido') and (titulo).valor_pago = 0
        and abs((titulo).vencimento - (linha).data_movimento) <= p_janela
        and abs(coalesce((titulo).valor_liquido, (titulo).valor_original) - abs((linha).valor)) <= p_tolerancia)
    );
$$;

create function public.titulos_para_conciliar(p_linha uuid)
returns table (id uuid, descricao text, data_referencia date, valor_referencia numeric,
  status public.status_lancamento_financeiro)
language sql stable security definer set search_path = ''
as $$
  select titulo.id, titulo.descricao,
    case when titulo.status = 'quitado' then titulo.pagamento else titulo.vencimento end,
    case when titulo.status = 'quitado' then titulo.valor_pago
      else coalesce(titulo.valor_liquido, titulo.valor_original) end,
    titulo.status
  from public.extratos_linhas linha
  cross join public.financeiro titulo
  where private.usuario_ativo() and linha.id = p_linha
    and private.titulo_compativel(linha, titulo, 3, 0.01)
  order by titulo.descricao, titulo.id;
$$;

create function private.conciliar_movimento(
  p_linha uuid, p_titulo uuid, p_janela integer, p_tolerancia numeric
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  linha public.extratos_linhas;
  titulo public.financeiro;
begin
  if not private.usuario_ativo() then
    raise exception 'Usuário sem acesso à conciliação.';
  end if;

  select * into linha from public.extratos_linhas where id = p_linha for update;
  select * into titulo from public.financeiro where id = p_titulo for update;
  if linha.id is null or titulo.id is null or not coalesce(private.titulo_compativel(linha, titulo, p_janela, p_tolerancia), false) then
    raise exception 'O movimento e o título já foram conciliados ou deixaram de ser compatíveis.';
  end if;

  update public.financeiro
    set conta_financeira_id = linha.conta_financeira_id, conciliado = true,
      status = 'quitado',
      pagamento = case when titulo.status = 'quitado' then titulo.pagamento else linha.data_movimento end,
      valor_pago = case when titulo.status = 'quitado' then titulo.valor_pago else titulo.valor_original end
    where id = titulo.id;
  update public.extratos_linhas
    set financeiro_id = titulo.id, conciliado = true
    where id = linha.id;
  update public.contas_financeiras
    set saldo_atual = saldo_atual + linha.valor, atualizado_em = now()
    where id = linha.conta_financeira_id;
end;
$$;

-- Fecha títulos com conferência manual em uma janela de 3 dias e tolerância de R$ 0,01.
create function public.conciliar_extrato(p_linha uuid, p_titulo uuid) returns void
language sql security definer set search_path = ''
as $$
  select private.conciliar_movimento(p_linha, p_titulo, 3, 0.01);
$$;

create function public.conciliar_extrato_automatico(p_linha uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  linha public.extratos_linhas;
  candidatos uuid[];
begin
  if not private.usuario_ativo() then
    raise exception 'Usuário sem acesso à conciliação.';
  end if;

  select * into linha from public.extratos_linhas where id = p_linha for update;
  if linha.id is null or linha.conciliado or linha.financeiro_id is not null then
    return false;
  end if;

  -- Ignora o match automático quando há mais de um movimento exato para o mesmo título.
  select array(
    select titulo.id from public.financeiro titulo
    where private.titulo_compativel(linha, titulo, 0, 0)
    limit 2
  ) into candidatos;

  if cardinality(candidatos) <> 1 or exists (
    select 1 from public.extratos_linhas outra
    join public.financeiro titulo on titulo.id = candidatos[1]
    where outra.id <> linha.id
      and outra.data_movimento = linha.data_movimento and outra.valor = linha.valor
      and private.titulo_compativel(outra, titulo, 0, 0)
  ) then
    return false;
  end if;

  perform private.conciliar_movimento(linha.id, candidatos[1], 0, 0);
  return true;
end;
$$;

create function public.lancar_movimento_extrato(p_linha uuid, p_categoria text, p_descricao text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  linha public.extratos_linhas;
  titulo uuid;
begin
  if not private.usuario_ativo() then
    raise exception 'Usuário sem acesso à conciliação.';
  end if;

  select * into linha from public.extratos_linhas where id = p_linha for update;
  if linha.id is null or linha.conciliado or linha.financeiro_id is not null or linha.valor = 0 then
    raise exception 'O movimento não está disponível para lançamento.';
  end if;
  if nullif(btrim(p_descricao), '') is null or p_categoria is null
    or p_categoria not in ('Tarifa bancária', 'IOF', 'Outros') then
    raise exception 'Informe a descrição e a categoria do lançamento.';
  end if;
  if linha.valor > 0 and p_categoria in ('Tarifa bancária', 'IOF') then
    raise exception 'Tarifas e IOF devem ser lançados como saída.';
  end if;

  insert into public.financeiro (
    tipo, descricao, categoria, competencia, vencimento, valor_original,
    valor_bruto, valor_liquido, conta_financeira_id, criado_por
  ) values (
    (case when linha.valor > 0 then 'receber' else 'pagar' end)::public.tipo_lancamento_financeiro,
    btrim(p_descricao), p_categoria, linha.data_movimento, linha.data_movimento,
    abs(linha.valor), abs(linha.valor), abs(linha.valor), linha.conta_financeira_id, auth.uid()
  ) returning id into titulo;
  perform private.conciliar_movimento(linha.id, titulo, 0, 0);
  return titulo;
end;
$$;

revoke all on function private.conciliar_movimento(uuid, uuid, integer, numeric) from public;
revoke all on function public.conciliar_extrato_automatico(uuid),
  public.lancar_movimento_extrato(uuid, text, text) from public, anon;
grant execute on function public.conciliar_extrato_automatico(uuid),
  public.lancar_movimento_extrato(uuid, text, text) to authenticated;

revoke all on function public.importar_extrato(uuid, text, text, jsonb),
  public.titulos_para_conciliar(uuid), public.conciliar_extrato(uuid, uuid) from public, anon;
grant execute on function public.importar_extrato(uuid, text, text, jsonb),
  public.titulos_para_conciliar(uuid), public.conciliar_extrato(uuid, uuid) to authenticated;
