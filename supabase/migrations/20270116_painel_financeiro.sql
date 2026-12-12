begin;
create function public.painel_financeiro() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  dia date := (now() at time zone 'America/Sao_Paulo')::date;
  resultado jsonb;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Acesso restrito ao Financeiro.'; end if;
  -- O relatório já trata estornos, transferências e baixas antigas.
  with contas as (
    select c.nome,c.tipo,c.saldo_atual,
      public.dados_relatorios_financeiros(dia,dia,c.id) as fluxo
    from public.contas_financeiras c where c.ativo
  ), saldos as (
    select nome,tipo,saldo_atual, (fluxo->>'saldoInicial')::numeric
      + coalesce((fluxo#>>'{diario,0,entradas}')::numeric,0)
      - coalesce((fluxo#>>'{diario,0,saidas}')::numeric,0) as realizado
    from contas
  ), repasses as (
    select id from public.listar_repasses_cartao(null,'-infinity','infinity') where pagamento_confirmado
  ), abertos as (
    select f.vencimento, f.tipo, r.id is not null as cartao, f.valor_original-f.valor_pago as restante
    from public.financeiro f left join repasses r on r.id=f.id
    where f.status in ('aberto','parcial','vencido') and f.valor_original>f.valor_pago
      and (f.tipo='pagar' or f.venda_id is null or f.adquirente_id is null or r.id is not null)
  ), agenda as (
    select vencimento, count(*) as quantidade,
      coalesce(sum(restante) filter(where tipo='receber' and not cartao),0) as clientes,
      coalesce(sum(restante) filter(where cartao),0) as cartoes,
      coalesce(sum(restante) filter(where tipo='pagar'),0) as pagar
    from abertos group by vencimento
  )
  select jsonb_build_object('hoje',dia,
    'contas',coalesce((select jsonb_agg(s order by s.nome) from saldos s),'[]'),
    'agenda',coalesce((select jsonb_agg(a order by a.vencimento) from agenda a),'[]'))
  into resultado;
  return resultado;
end;
$$;
revoke all on function public.painel_financeiro() from public,anon;
grant execute on function public.painel_financeiro() to authenticated;
notify pgrst,'reload schema';
commit;
