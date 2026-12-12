begin;

alter table public.vendas add column revisao_de uuid unique references public.vendas(id);

create function private.validar_revisao_venda(p_venda uuid) returns void
language plpgsql stable set search_path='' as $$
begin
  if not private.tem_permissao('vendas') or not exists (
    select from public.vendas v where v.id=p_venda and v.status='pedido_confirmado'
      and (v.criado_por=auth.uid() or private.tem_permissao('administracao'))
  ) then raise exception 'Somente o vendedor responsável ou um administrador pode editar esta venda confirmada.'; end if;
  if exists(select from public.pre_vendas where venda_id=p_venda) then
    raise exception 'Esta venda veio de uma pré-venda já finalizada pelo Financeiro.';
  end if;
  if exists(
    select from public.financeiro f where f.venda_id=p_venda and (
      f.status not in ('aberto','vencido') or f.valor_pago<>0 or f.conciliado
      or exists(select from public.financeiro_baixas b where b.financeiro_id=f.id and b.data_estorno is null)
      or exists(select from public.extratos_linhas l where l.financeiro_id=f.id)
    )
  ) then raise exception 'Esta venda tem títulos com baixa, conciliação ou outro bloqueio financeiro.'; end if;
end;
$$;
revoke all on function private.validar_revisao_venda(uuid) from public,anon,authenticated;

create function public.preparar_revisao_venda(p_venda uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.validar_revisao_venda(p_venda);
  return jsonb_build_object(
    'venda',(select jsonb_build_object('frete',v.frete_valor,'adquirente',v.adquirente_id,'antecipar',v.antecipar_cartao)
      from public.vendas v where v.id=p_venda),
    'itens',(select coalesce(jsonb_agg(jsonb_build_object('produto_id',i.produto_id,'quantidade',i.quantidade,
      'preco_unitario',i.preco_unitario,'desconto',i.desconto) order by i.id),'[]'::jsonb)
      from public.itens_venda i where i.venda_id=p_venda));
end;
$$;

create function public.revisar_venda_erp(
  p_venda uuid,p_cliente uuid,p_condicao text,p_parcelas integer,p_adquirente uuid,
  p_antecipar boolean,p_permitir_negativo boolean,p_observacoes text,p_itens jsonb,p_frete numeric
) returns public.vendas language plpgsql security definer set search_path='' as $$
declare nova public.vendas;
begin
  perform private.validar_revisao_venda(p_venda);
  perform 1 from public.vendas where id=p_venda for update;
  perform 1 from public.financeiro where venda_id=p_venda order by id for update;
  perform private.validar_revisao_venda(p_venda);
  perform p.id from public.produtos p where p.id in (
    select produto_id from public.itens_venda where venda_id=p_venda
    union select (item->>'produto_id')::uuid from jsonb_array_elements(p_itens) item
  ) order by p.id for update;

  update public.vendas set status='cancelada' where id=p_venda;
  nova := public.registrar_venda_erp(p_cliente,(now() at time zone 'America/Sao_Paulo')::date,p_condicao,p_parcelas,
    p_adquirente,p_antecipar,true,p_permitir_negativo,p_observacoes,p_itens,null,p_frete);
  update public.vendas set revisao_de=p_venda where id=nova.id returning * into nova;
  return nova;
end;
$$;
revoke all on function public.preparar_revisao_venda(uuid),
  public.revisar_venda_erp(uuid,uuid,text,integer,uuid,boolean,boolean,text,jsonb,numeric) from public,anon,authenticated;
grant execute on function public.preparar_revisao_venda(uuid),
  public.revisar_venda_erp(uuid,uuid,text,integer,uuid,boolean,boolean,text,jsonb,numeric) to authenticated;
notify pgrst,'reload schema';
commit;
