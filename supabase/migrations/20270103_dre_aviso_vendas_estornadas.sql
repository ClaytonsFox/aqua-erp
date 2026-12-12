begin;

create or replace function public.dados_dre_gerencial(p_inicio date,p_fim date,p_centro uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
  if not (select private.tem_permissao('financeiro')) then raise exception 'Acesso restrito ao Financeiro.'; end if;
  if p_inicio is null or p_fim is null or p_inicio>p_fim then raise exception 'Período inválido.'; end if;
  with vendas as (
    select * from private.dre_venda_itens
    where (p_centro is null or centro_id=p_centro)
      and (competencia between p_inicio and p_fim or cancelada_em between p_inicio and p_fim)
  ), titulos as (
    select f.*, coalesce(d.conta_gerencial,c.conta_gerencial) conta
    from public.financeiro f
    left join public.classificacoes_dre d on d.id=f.classificacao_dre_id
    left join public.categorias_financeiras c on c.id=f.categoria_id or (f.categoria_id is null and c.codigo=f.categoria)
    where f.venda_id is null and f.status<>'cancelado' and f.competencia between p_inicio and p_fim
      and (p_centro is null or f.centro_custo_id=p_centro)
      and not coalesce(c.compra_estoque,false)
  ), fatos as (
    select receita codigo,bruto valor from vendas where competencia between p_inicio and p_fim
    union all select '2.03',-desconto from vendas where competencia between p_inicio and p_fim
    union all select cmv,-custo from vendas where competencia between p_inicio and p_fim
    union all select '5.02.02',-taxa from vendas where competencia between p_inicio and p_fim
    union all select '2.02',-(bruto-desconto) from vendas where cancelada_em between p_inicio and p_fim
    union all select cmv,custo from vendas where cancelada_em between p_inicio and p_fim
    union all select case when a.sinal=case when t.tipo='pagar' then -1 else 1 end then a.codigo end,
      case when t.tipo='pagar' then -t.valor_original else t.valor_original end
      from titulos t left join public.plano_contas_gerencial a on a.codigo=t.conta
    union all select '3.04',-l.prejuizo from public.perdas_operacionais l where p_centro is null
      and l.competencia between p_inicio and p_fim
  ), totais as (select codigo,sum(valor) valor from fatos group by codigo)
  select jsonb_build_object(
    'contas',(select jsonb_agg(jsonb_build_object('codigo',a.codigo,'pai_codigo',a.pai_codigo,'nome',a.nome,
      'analitica',a.analitica,'valor',coalesce(t.valor,0)) order by a.codigo)
      from public.plano_contas_gerencial a left join totais t on t.codigo=a.codigo),
    'pendente',coalesce((select valor from totais where codigo is null),0),
    -- A venda e seu estorno no mesmo periodo anulam o efeito do custo.
    'custos_ausentes',(select count(*) from vendas where custo_ausente
      and not (competencia between p_inicio and p_fim
        and coalesce(cancelada_em between p_inicio and p_fim,false))),
    'itens_sem_classificacao',(select count(*) from vendas where receita is null),
    'titulos_sem_classificacao',(select count(*) from titulos t where not exists (
      select from public.plano_contas_gerencial a where a.codigo=t.conta
        and a.sinal=case when t.tipo='pagar' then -1 else 1 end))
  ) into resultado;
  return resultado;
end;
$$;

commit;
