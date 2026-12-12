alter table public.movimentacoes_estoque add column motivo_classificado text
  check (motivo_classificado is null or (
    tipo = 'saida' and venda_id is null
    and motivo_classificado in ('consumo_interno', 'perda', 'quebra', 'mortalidade', 'outra_saida')
  ));

create index estoque_relatorios_movimento on public.movimentacoes_estoque(data_movimentacao, produto_id);
create index estoque_relatorios_venda_confirmada on public.vendas(data_venda, id)
  where status = 'pedido_confirmado';
create index estoque_relatorios_item_venda on public.itens_venda(venda_id, produto_id);

-- O perfil de Estoque usa os dados oficiais do emitente nos relatórios.
alter policy "perfil le empresa" on public.empresa
  using ((select private.tem_permissao('administracao')) or (select private.tem_permissao('financeiro'))
    or (select private.tem_permissao('vendas')) or (select private.tem_permissao('estoque')));

-- A busca histórica lê os itens de venda e o nome do responsável, sem
-- conceder ao estoquista acesso ao cadastro de usuários ou às vendas completas.
create function public.dados_relatorios_estoque(
  p_aba text, p_inicio date, p_fim date, p_categoria text, p_produto text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  resultado jsonb;
begin
  if not private.tem_permissao('estoque') then raise exception 'Usuário sem acesso aos relatórios de Estoque.'; end if;
  if p_aba is null or p_aba not in ('inventario','kardex','reposicao','vendas','consumo','perdas')
    or p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 3660 then
    raise exception 'Selecione um relatório e um período válido de até 3.660 dias.';
  end if;
  if p_categoria is not null and not exists (
    select from unnest(enum_range(null::public.categoria_produto)) categoria where categoria::text = p_categoria
  ) then raise exception 'Selecione uma categoria válida.'; end if;

  with produtos_filtrados as materialized (
    select p.id, p.nome, p.codigo, p.categoria, p.unidade_medida, p.ativo,
      p.estoque_atual, p.estoque_minimo, p.custo_medio, p.preco_venda
    from public.produtos p
    where (p_categoria is null or p.categoria::text = p_categoria)
      and (nullif(btrim(p_produto), '') is null
        or strpos(
          translate(lower(concat_ws(' ', p.nome, p.codigo)), 'áàâãäéêèëíìîïóôõòöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
          translate(lower(btrim(p_produto)), 'áàâãäéêèëíìîïóôõòöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        ) > 0)
  ), inventario as (
    select p.nome, p.codigo, p.categoria, p.unidade_medida, p.estoque_atual, p.estoque_minimo, p.custo_medio, p.preco_venda,
      round(p.estoque_atual * p.custo_medio, 2) as valor_custo,
      round(p.estoque_atual * p.preco_venda, 2) as valor_venda,
      p.estoque_atual <= p.estoque_minimo as critico
    from produtos_filtrados p
    where p_aba = 'inventario' and p.ativo
  ), reposicao as (
    select p.nome, p.codigo, p.categoria, p.unidade_medida, p.estoque_atual, p.estoque_minimo,
      p.estoque_atual <= p.estoque_minimo as critico,
      greatest(0, p.estoque_minimo - p.estoque_atual) as falta_minimo,
      case when p.unidade_medida::text in ('unidade', 'saco')
        then greatest(1, floor(p.estoque_minimo * 1.2 - p.estoque_atual) + 1)
        else greatest(0.001, floor((p.estoque_minimo * 1.2 - p.estoque_atual) * 1000) / 1000 + 0.001)
      end as sugerido
    from produtos_filtrados p where p_aba = 'reposicao' and p.ativo
      and (p.estoque_atual <= p.estoque_minimo or (p.estoque_minimo > 0 and p.estoque_atual <= p.estoque_minimo * 1.2))
  ), movimentos as materialized (
    select m.id, m.produto_id, p.nome, p.categoria, p.unidade_medida, m.tipo,
      m.quantidade, m.data_movimentacao, m.criado_em, m.origem, m.observacoes, u.nome as responsavel,
      coalesce(m.custo_unitario, p.custo_medio) as custo_unitario,
      case
        when m.venda_id is not null then case when m.tipo = 'saida' then 'venda' else 'estorno_venda' end
        when m.tipo <> 'saida' then null
        when m.motivo_classificado is not null then m.motivo_classificado
        when motivo.valor ~ '\mmortalidade\M|\mpeixes?[[:space:]]+mort[oa]s?\M' then 'mortalidade'
        when motivo.valor ~ '\mquebras?\M|\mavarias?\M' then 'quebra'
        when motivo.valor ~ '\mperdas?\M|\mdesperdicio\M|\mdescarte\M' then 'perda'
        when motivo.valor ~ '\mconsumo\M|\malimentacao\M|\mtrato\M' then 'consumo_interno'
        else null
      end as classificacao
    from public.movimentacoes_estoque m
    join produtos_filtrados p on p.id = m.produto_id
    left join public.usuarios u on u.id = m.criado_por
    cross join lateral (select translate(lower(concat_ws(' ', m.origem, m.observacoes)), 'áàâãäéêèëíìîïóôõòöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') as valor) motivo
    where p_aba in ('kardex','perdas','consumo') and m.data_movimentacao between p_inicio and p_fim
  ), kardex as (
    select nome, categoria, unidade_medida, tipo, quantidade, data_movimentacao, criado_em,
      origem, observacoes, responsavel, classificacao, id
    from movimentos where p_aba = 'kardex'
  ), vendas_por_produto as (
    select p.id, p.nome, p.categoria, p.unidade_medida, sum(i.quantidade) as quantidade,
      sum(i.total_item) as receita, round(sum(i.quantidade * p.custo_medio), 2) as custo
    from public.vendas v
    join public.itens_venda i on i.venda_id = v.id
    join produtos_filtrados p on p.id = i.produto_id
    where p_aba = 'vendas' and v.status = 'pedido_confirmado' and v.data_venda between p_inicio and p_fim
    group by p.id, p.nome, p.categoria, p.unidade_medida
  ), participacao as (
    select v.*, sum(receita) over () as receita_total,
      coalesce(sum(receita) over (order by receita desc, nome, id rows between unbounded preceding and 1 preceding), 0) as receita_anterior
    from vendas_por_produto v
  ), vendas as (
    select nome, categoria, unidade_medida, quantidade, receita, custo, receita - custo as margem,
      round(100 * (receita - custo) / nullif(receita, 0), 2) as margem_pct,
      coalesce(round(100 * receita / nullif(receita_total, 0), 2), 0) as participacao,
      coalesce(round(100 * (receita_anterior + receita) / nullif(receita_total, 0), 2), 0) as acumulado,
      case when receita_total = 0 or receita = 0 then 'C'
        when receita_anterior < receita_total * 0.8 then 'A'
        when receita_anterior < receita_total * 0.95 then 'B' else 'C' end as classe,
      id
    from participacao
  ), consumo as (
    select produto_id, nome, categoria, unidade_medida, sum(quantidade) as quantidade,
      round(sum(quantidade * custo_unitario), 2) as custo
    from movimentos where p_aba = 'consumo' and classificacao = 'consumo_interno'
      and categoria::text in ('racao', 'insumos', 'insumos_medicamentos')
    group by produto_id, nome, categoria, unidade_medida
  ), perdas as (
    select produto_id, nome, categoria, unidade_medida, classificacao, sum(quantidade) as quantidade,
      count(*) as ocorrencias, round(sum(quantidade * custo_unitario), 2) as prejuizo
    from movimentos where p_aba = 'perdas' and classificacao in ('perda', 'quebra', 'mortalidade')
    group by produto_id, nome, categoria, unidade_medida, classificacao
  ), perdas_categoria as (
    select categoria, sum(prejuizo) as prejuizo, sum(ocorrencias) as ocorrencias from perdas group by categoria
  ), perdas_produto as (
    select produto_id, nome, categoria, unidade_medida, sum(quantidade) as quantidade,
      sum(ocorrencias) as ocorrencias, sum(prejuizo) as prejuizo
    from perdas group by produto_id, nome, categoria, unidade_medida
  )
  select jsonb_build_object(
    'emitido_em', statement_timestamp(),
    'linhas', coalesce(case p_aba
      when 'inventario' then (select jsonb_agg(to_jsonb(i) order by nome, codigo) from inventario i)
      when 'kardex' then (select jsonb_agg(to_jsonb(k) order by data_movimentacao desc, criado_em desc, id) from kardex k)
      when 'reposicao' then (select jsonb_agg(to_jsonb(r) order by critico desc, falta_minimo desc, nome, codigo) from reposicao r)
      when 'vendas' then (select jsonb_agg(to_jsonb(v) order by receita desc, nome, id) from vendas v)
      when 'consumo' then (select jsonb_agg(to_jsonb(c) order by quantidade desc, nome, produto_id) from consumo c)
      when 'perdas' then (select jsonb_agg(to_jsonb(p) order by prejuizo desc, nome, produto_id, classificacao) from perdas p)
    end, '[]'::jsonb),
    'perdas_categoria', coalesce((select jsonb_agg(to_jsonb(pc) order by prejuizo desc, categoria) from perdas_categoria pc), '[]'::jsonb),
    'perdas_produto', coalesce((select jsonb_agg(to_jsonb(pp) order by prejuizo desc, nome, produto_id) from perdas_produto pp), '[]'::jsonb),
    'resumo', case when p_aba = 'inventario' then jsonb_build_object(
      'cadastrados', (select count(*) from produtos_filtrados),
      'custo', coalesce((select sum(valor_custo) from inventario), 0),
      'potencial', coalesce((select sum(valor_venda) from inventario), 0),
      'criticos', (select count(*) from inventario where critico)
    ) end
  ) into resultado;
  return resultado;
end;
$$;

revoke all on function public.dados_relatorios_estoque(text,date,date,text,text) from public, anon;
grant execute on function public.dados_relatorios_estoque(text,date,date,text,text) to authenticated;
