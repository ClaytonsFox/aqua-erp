alter table public.vendas add column validade_orcamento date
  check (validade_orcamento is null or validade_orcamento >= data_venda);

create index vendas_relatorios_data on public.vendas(data_venda, id);
create index vendas_relatorios_cliente_ultima_compra on public.vendas(cliente_id, data_venda desc)
  where status = 'pedido_confirmado';
create index itens_venda_relatorios_produto on public.itens_venda(produto_id, venda_id);

-- Preserva registrar_venda e seus consumidores. A validade é gravada na
-- mesma transação do orçamento, usando a validação e o RLS da venda existente.
create function public.registrar_venda_com_validade(
  p_cliente uuid, p_data date, p_condicao text, p_parcelas integer,
  p_adquirente uuid, p_antecipar boolean, p_confirmar boolean,
  p_permitir_negativo boolean, p_observacoes text, p_itens jsonb, p_validade date
) returns public.vendas language plpgsql security invoker set search_path = '' as $$
declare venda public.vendas;
begin
  if p_validade is not null and (p_confirmar or p_validade < p_data) then
    raise exception 'Informe uma validade igual ou posterior à data do orçamento.';
  end if;
  venda := public.registrar_venda(p_cliente, p_data, p_condicao, p_parcelas, p_adquirente,
    p_antecipar, p_confirmar, p_permitir_negativo, p_observacoes, p_itens);
  if p_validade is not null then
    update public.vendas set validade_orcamento = p_validade where id = venda.id returning * into venda;
  end if;
  return venda;
end;
$$;

-- Projeção mínima para filtros; inclui produtos e clientes históricos.
create function public.filtros_relatorios_vendas()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.tem_permissao('vendas') then raise exception 'Usuário sem acesso aos relatórios de Vendas.'; end if;
  return jsonb_build_object(
    'clientes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome_razao_social) order by c.nome_razao_social, c.id)
      from public.clientes_fornecedores c where c.tipo in ('cliente','ambos')
        or exists (select from public.vendas v where v.cliente_id = c.id)), '[]'::jsonb),
    'produtos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'codigo', p.codigo) order by p.nome, p.id)
      from public.produtos p), '[]'::jsonb),
    'vendedores', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nome', u.nome) order by u.nome, u.id)
      from public.usuarios u where exists (select from public.vendas v where v.criado_por = u.id)), '[]'::jsonb),
    'pagamentos', coalesce((select jsonb_agg(p.condicao_pagamento order by p.condicao_pagamento)
      from (select distinct condicao_pagamento from public.vendas) p), '[]'::jsonb)
  );
end;
$$;

create function public.dados_relatorios_vendas(
  p_aba text, p_inicio date, p_fim date, p_cliente uuid, p_produto uuid,
  p_status text, p_pagamento text, p_vendedor uuid
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare resultado jsonb;
begin
  if not private.tem_permissao('vendas') then raise exception 'Usuário sem acesso aos relatórios de Vendas.'; end if;
  if p_aba is null or p_aba not in ('resumo','analitico','clientes','mix','pagamentos')
    or p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 3660
    or (p_status is not null and p_status not in ('pedido_confirmado','orcamento','cancelada')) then
    raise exception 'Informe um relatório e um período válido de até 3.660 dias.';
  end if;

  with vendas_filtradas as materialized (
    select v.id, v.numero, v.data_venda, v.cliente_id, v.status, v.condicao_pagamento,
      v.total, v.desconto, v.subtotal, v.criado_por, v.validade_orcamento
    from public.vendas v
    where v.data_venda between p_inicio and p_fim
      and (p_cliente is null or v.cliente_id = p_cliente)
      and (p_vendedor is null or v.criado_por = p_vendedor)
      and (p_status is null or v.status::text = p_status)
      and (p_pagamento is null or v.condicao_pagamento = p_pagamento)
      and (p_produto is null or exists (select from public.itens_venda i where i.venda_id = v.id and i.produto_id = p_produto))
  ), confirmadas as materialized (
    select * from vendas_filtradas where status = 'pedido_confirmado'
  ), resumo as (
    select coalesce(sum(total) filter (where status = 'pedido_confirmado'), 0) as faturamento,
      coalesce(round(avg(total) filter (where status = 'pedido_confirmado'), 2), 0) as ticket,
      count(*) filter (where status = 'pedido_confirmado') as pedidos,
      count(*) filter (where status = 'orcamento') as orcamentos,
      coalesce(sum(total) filter (where status = 'orcamento'), 0) as valor_orcamentos,
      count(*) filter (where status = 'cancelada') as cancelados,
      coalesce(sum(total) filter (where status = 'cancelada'), 0) as valor_cancelado
    from vendas_filtradas where p_aba = 'resumo'
  ), evolucao as (
    select data_venda as data, sum(total) as faturamento from confirmadas
    where p_aba = 'resumo' group by data_venda
  ), analitico as (
    select v.numero, v.data_venda as data, coalesce(c.nome_razao_social, 'Sem cliente') as cliente,
      c.cidade, c.estado as uf, v.condicao_pagamento as pagamento, v.status, v.total,
      coalesce(i.resumo, '') as itens,
      case when i.bruto is not null then greatest(0, i.bruto - v.total)
        else greatest(v.desconto, v.subtotal - v.total, 0) end as desconto,
      u.nome as vendedor
    from vendas_filtradas v
    left join public.clientes_fornecedores c on c.id = v.cliente_id
    left join public.usuarios u on u.id = v.criado_por
    left join lateral (
      select string_agg(p.nome || ' (' || trim_scale(i.quantidade)::text || ' ' || p.unidade_medida::text || ')', ' · ' order by p.nome, i.id) as resumo,
        round(sum(i.quantidade * i.preco_unitario), 2) as bruto
      from public.itens_venda i join public.produtos p on p.id = i.produto_id where i.venda_id = v.id
    ) i on true
    where p_aba = 'analitico'
  ), volumes as (
    select v.cliente_id, p.unidade_medida as unidade, sum(i.quantidade) as quantidade
    from confirmadas v join public.itens_venda i on i.venda_id = v.id
    join public.produtos p on p.id = i.produto_id
    where p_aba = 'clientes' group by v.cliente_id, p.unidade_medida
  ), clientes_agrupados as (
    select v.cliente_id, count(*) as pedidos, sum(v.total) as receita, round(avg(v.total), 2) as ticket
    from confirmadas v where p_aba = 'clientes' group by v.cliente_id
  ), ranking as (
    select c.cliente_id, coalesce(p.nome_razao_social, 'Sem cliente') as cliente, p.cidade, p.estado as uf,
      c.pedidos, c.receita, c.ticket, u.ultima_compra,
      coalesce((select jsonb_agg(jsonb_build_object('unidade', vol.unidade, 'quantidade', vol.quantidade) order by vol.unidade)
        from volumes vol where vol.cliente_id is not distinct from c.cliente_id), '[]'::jsonb) as volumes,
      sum(c.receita) over () as receita_total,
      coalesce(sum(c.receita) over (order by c.receita desc, c.cliente_id nulls last
        rows between unbounded preceding and 1 preceding), 0) as receita_anterior
    from clientes_agrupados c
    left join public.clientes_fornecedores p on p.id = c.cliente_id
    left join lateral (
      select max(v.data_venda) as ultima_compra from public.vendas v
      where v.cliente_id = c.cliente_id and v.status = 'pedido_confirmado'
    ) u on true
  ), ranking_abc as (
    select cliente_id, cliente, cidade, uf, pedidos, receita, ticket, ultima_compra, volumes,
      coalesce(round(100 * receita / nullif(receita_total, 0), 2), 0) as participacao,
      case when receita_total = 0 or receita = 0 then 'C'
        when receita_anterior < receita_total * 0.8 then 'A'
        when receita_anterior < receita_total * 0.95 then 'B' else 'C' end as classe
    from ranking
  ), produtos as (
    select p.id, p.nome as produto, p.categoria, p.unidade_medida as unidade, sum(i.quantidade) as quantidade,
      round(sum(i.quantidade * i.preco_unitario), 2) as faturamento_bruto, sum(i.total_item) as faturamento_liquido,
      round(sum(i.quantidade * p.custo_medio), 2) as custo
    from confirmadas v join public.itens_venda i on i.venda_id = v.id
    join public.produtos p on p.id = i.produto_id
    where p_aba = 'mix' and (p_produto is null or i.produto_id = p_produto)
    group by p.id, p.nome, p.categoria, p.unidade_medida
  ), mix as (
    select p.*, round(faturamento_liquido / nullif(quantidade, 0), 2) as preco_medio,
      faturamento_liquido - custo as margem,
      round(100 * (faturamento_liquido - custo) / nullif(faturamento_liquido, 0), 2) as margem_percentual
    from produtos p
  ), pagamentos as (
    select condicao_pagamento as pagamento, count(*) as pedidos, sum(total) as faturamento,
      coalesce(round(100 * sum(total) / nullif(sum(sum(total)) over (), 0), 2), 0) as participacao
    from confirmadas where p_aba = 'pagamentos' group by condicao_pagamento
  ), orcamentos as (
    select v.numero, v.data_venda as data, v.validade_orcamento as validade, v.total,
      coalesce(c.nome_razao_social, 'Sem cliente') as cliente, c.telefone, u.nome as vendedor,
      case when v.validade_orcamento is null then 'Sem validade informada'
        when v.validade_orcamento < (now() at time zone 'America/Sao_Paulo')::date then 'Vencido'
        else 'Em aberto' end as situacao
    from vendas_filtradas v
    left join public.clientes_fornecedores c on c.id = v.cliente_id
    left join public.usuarios u on u.id = v.criado_por
    where p_aba = 'pagamentos' and v.status = 'orcamento'
  )
  select jsonb_build_object(
    'emitido_em', statement_timestamp(),
    'resumo', case when p_aba = 'resumo' then (select to_jsonb(r) ||
      jsonb_build_object('conversao', coalesce(round(100.0 * r.pedidos / nullif(r.pedidos + r.orcamentos, 0), 2), 0)) from resumo r) end,
    'evolucao', coalesce((select jsonb_agg(to_jsonb(e) order by data) from evolucao e), '[]'::jsonb),
    'linhas', coalesce(case p_aba
      when 'analitico' then (select jsonb_agg(to_jsonb(a) order by data desc, numero desc) from analitico a)
      when 'clientes' then (select jsonb_agg(to_jsonb(r) order by receita desc, cliente_id nulls last) from ranking_abc r)
      when 'mix' then (select jsonb_agg(to_jsonb(m) order by faturamento_liquido desc, produto, id) from mix m)
      when 'pagamentos' then (select jsonb_agg(to_jsonb(p) order by faturamento desc, pagamento) from pagamentos p)
    end, '[]'::jsonb),
    'totais', case when p_aba = 'analitico' then (select jsonb_build_object(
      'desconto', coalesce(sum(desconto), 0), 'total', coalesce(sum(total), 0),
      'confirmado', coalesce(sum(total) filter (where status = 'pedido_confirmado'), 0)
    ) from analitico) end,
    'orcamentos', coalesce((select jsonb_agg(to_jsonb(o) order by validade nulls last, data, numero) from orcamentos o), '[]'::jsonb)
  ) into resultado;
  return resultado;
end;
$$;

revoke all on function public.registrar_venda_com_validade(uuid,date,text,integer,uuid,boolean,boolean,boolean,text,jsonb,date),
  public.filtros_relatorios_vendas(), public.dados_relatorios_vendas(text,date,date,uuid,uuid,text,text,uuid) from public, anon;
grant execute on function public.registrar_venda_com_validade(uuid,date,text,integer,uuid,boolean,boolean,boolean,text,jsonb,date),
  public.filtros_relatorios_vendas(), public.dados_relatorios_vendas(text,date,date,uuid,uuid,text,text,uuid) to authenticated;
