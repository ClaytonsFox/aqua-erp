begin;

create function public.registrar_venda_erp(
  p_cliente uuid, p_data date, p_condicao text, p_parcelas integer,
  p_adquirente uuid, p_antecipar boolean, p_confirmar boolean,
  p_permitir_negativo boolean, p_observacoes text, p_itens jsonb, p_validade date,
  p_frete numeric
) returns public.vendas
language plpgsql security invoker set search_path = '' as $$
declare venda public.vendas;
begin
  if p_frete is null or not (p_frete >= 0 and p_frete < 1e12) or p_frete <> round(p_frete,2) then
    raise exception 'Informe um valor de frete válido.';
  end if;
  venda := public.registrar_venda_com_validade(p_cliente,p_data,p_condicao,p_parcelas,
    p_adquirente,p_antecipar,false,p_permitir_negativo,p_observacoes,p_itens,p_validade);
  update public.vendas set frete_valor=p_frete,total=total+p_frete,
    status=case when p_confirmar then 'pedido_confirmado'::public.status_venda else status end
  where id=venda.id returning * into venda;
  return venda;
end;
$$;
revoke all on function public.registrar_venda_erp(uuid,date,text,integer,uuid,boolean,boolean,boolean,text,jsonb,date,numeric)
  from public,anon,authenticated;
grant execute on function public.registrar_venda_erp(uuid,date,text,integer,uuid,boolean,boolean,boolean,text,jsonb,date,numeric)
  to authenticated;

alter table public.financeiro add column parcelamento_id uuid;

create function public.parcelar_titulo_financeiro(p_titulo uuid,p_parcelas integer,p_primeiro date,p_valor_esperado numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  titulo public.financeiro;
  classe text;
  grupo uuid := gen_random_uuid();
  parcela numeric;
  centavos bigint;
  vencimento_parcela date;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Usuário sem acesso ao Financeiro.'; end if;
  if p_parcelas is null or p_parcelas not between 2 and 12 or p_primeiro is null or not isfinite(p_primeiro) then
    raise exception 'Informe entre 2 e 12 parcelas e um primeiro vencimento válido.';
  end if;
  select * into titulo from public.financeiro where id=p_titulo for update;
  if not found or titulo.status not in ('aberto','vencido') or titulo.valor_pago<>0 or titulo.conciliado
    or titulo.venda_id is not null or titulo.adquirente_id is not null or coalesce(titulo.valor_taxa,0)<>0
    or titulo.recorrencia_id is not null or titulo.parcelamento_id is not null
    or titulo.valor_original is distinct from p_valor_esperado
    or exists(select from public.financeiro_baixas where financeiro_id=p_titulo and data_estorno is null)
    or exists(select from public.extratos_linhas where financeiro_id=p_titulo) then
    raise exception 'O título precisa estar em aberto, sem baixa, recorrência, parcelamento ou vínculo com venda ou adquirente.';
  end if;
  centavos := (titulo.valor_original*100)::bigint;
  if centavos < p_parcelas then raise exception 'Cada parcela precisa ter valor de pelo menos R$ 0,01.'; end if;
  classe := coalesce((select '@dre:'||codigo from public.classificacoes_dre where id=titulo.classificacao_dre_id),titulo.grupo_dre);
  for indice in 1..p_parcelas loop
    parcela := (centavos / p_parcelas + case when indice <= centavos % p_parcelas then 1 else 0 end)/100.0;
    vencimento_parcela := (p_primeiro + make_interval(months=>indice-1))::date;
    if indice=1 then
      update public.financeiro set descricao=titulo.descricao||' - Parcela 1/'||p_parcelas,
        valor_original=parcela,valor_bruto=parcela,valor_liquido=parcela,vencimento=vencimento_parcela,
        parcelamento_id=grupo,status=case when vencimento_parcela<hoje then 'vencido' else 'aberto' end::public.status_lancamento_financeiro
      where id=p_titulo;
    else
      insert into public.financeiro(tipo,descricao,parceiro_id,categoria,centro_custo,grupo_dre,competencia,
        vencimento,valor_original,valor_bruto,valor_liquido,observacoes,conta_financeira_id,criado_por,parcelamento_id,status)
      values(titulo.tipo,titulo.descricao||' - Parcela '||indice||'/'||p_parcelas,titulo.parceiro_id,titulo.categoria,
        titulo.centro_custo,classe,titulo.competencia,vencimento_parcela,parcela,parcela,parcela,titulo.observacoes,
        titulo.conta_financeira_id,auth.uid(),grupo,
        case when vencimento_parcela<hoje then 'vencido' else 'aberto' end::public.status_lancamento_financeiro);
    end if;
  end loop;
end;
$$;
revoke all on function public.parcelar_titulo_financeiro(uuid,integer,date,numeric) from public,anon,authenticated;
grant execute on function public.parcelar_titulo_financeiro(uuid,integer,date,numeric) to authenticated;
notify pgrst, 'reload schema';

commit;
