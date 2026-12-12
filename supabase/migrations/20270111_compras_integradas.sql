begin;

create table private.compras_revenda (
  id uuid primary key,
  fornecedor uuid not null references public.clientes_fornecedores(id),
  documento text,
  data_entrada date not null,
  total numeric(14,2) not null check (total>0),
  parcelas int not null check (parcelas between 1 and 12),
  criado_por uuid not null references public.usuarios(id),
  criado_em timestamptz not null default now()
);
create unique index compras_documento_fornecedor on private.compras_revenda
  (fornecedor,lower(documento)) where documento is not null;
revoke all on private.compras_revenda from public,anon,authenticated;
alter table public.movimentacoes_estoque add column compra_id uuid references private.compras_revenda(id);
alter table public.financeiro add column compra_id uuid references private.compras_revenda(id);
create index movimentos_compra on public.movimentacoes_estoque(compra_id) where compra_id is not null;
create index titulos_compra on public.financeiro(compra_id) where compra_id is not null;

-- Um identificador por envio. O primeiro título conserva esse identificador após a divisão.
create function public.criar_titulo_parcelado(
  p_operacao uuid,p_tipo public.tipo_lancamento_financeiro,p_descricao text,p_parceiro uuid,
  p_categoria text,p_centro text,p_grupo text,p_conta uuid,p_competencia date,p_vencimento date,
  p_valor numeric,p_parcelas int,p_itens jsonb default null,p_documento text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  documento_nf text := nullif(btrim(p_documento),'');
  descricao_titulo text := nullif(btrim(p_descricao),'');
  item record;
  soma numeric := 0;
  grupo uuid;
  categoria_titulo text := nullif(btrim(p_categoria),'');
  centro text := nullif(btrim(p_centro),'');
begin
  if not private.tem_permissao('financeiro') or (p_itens is not null and not private.tem_permissao('estoque')) then
    raise exception 'Sem acesso aos módulos necessários.';
  end if;
  if p_operacao is null or p_tipo is null or p_competencia is null or not isfinite(p_competencia)
    or p_vencimento is null or not isfinite(p_vencimento) or p_valor is null or p_valor<=0
    or p_valor>=1e12 or p_valor<>round(p_valor,2) or p_parcelas is null or p_parcelas not between 1 and 12
    or p_valor*100<p_parcelas then raise exception 'Confira datas, valor total e parcelas.'; end if;
  if p_conta is not null and not exists(select from public.contas_financeiras where id=p_conta and ativo)
    then raise exception 'Selecione uma conta ativa.'; end if;
  if centro is not null and not exists(select from public.centros_custo where codigo=centro and ativo)
    then raise exception 'Centro de custo inválido.'; end if;
  if p_parceiro is not null and not exists(select from public.clientes_fornecedores where id=p_parceiro
    and ativo and (tipo='ambos' or (tipo='cliente' and p_tipo='receber') or (tipo='fornecedor' and p_tipo='pagar')))
    then raise exception 'Confira o cliente ou fornecedor.'; end if;

  if p_itens is not null then
    if p_tipo<>'pagar' or p_parceiro is null or p_competencia>(now() at time zone 'America/Sao_Paulo')::date
      or jsonb_typeof(p_itens)<>'array' or jsonb_array_length(p_itens) not between 1 and 200
      or length(documento_nf)>80 then raise exception 'Confira fornecedor, data, documento e itens.'; end if;
    categoria_titulo := 'compra-estoque-revenda';
    if not exists(select from public.categorias_financeiras where ativo and compra_estoque and codigo=categoria_titulo)
      then raise exception 'Ative a categoria de compra para revenda.'; end if;
    p_grupo := null;
    descricao_titulo := 'Compra para revenda · '||coalesce(documento_nf,left(p_operacao::text,8));
    insert into private.compras_revenda(id,fornecedor,documento,data_entrada,total,parcelas,criado_por)
      values(p_operacao,p_parceiro,documento_nf,p_competencia,p_valor,p_parcelas,auth.uid())
      on conflict do nothing;
    if not found then raise exception 'Compra ou documento já registrado. Confira o Financeiro antes de repetir.'; end if;

    -- Travar os produtos na mesma ordem em compras simultâneas.
    for item in select *,count(*) over(partition by produto_id) repeticoes
      from jsonb_to_recordset(p_itens) x(produto_id uuid,quantidade numeric,custo numeric)
      order by produto_id
    loop
      if item.repeticoes<>1 or item.quantidade is null or item.quantidade<=0 or item.quantidade>=1e11
        or item.quantidade<>round(item.quantidade,3) or item.custo is null or item.custo<=0 or item.custo>=1e12
        or item.custo<>round(item.custo,2) or round(item.quantidade*item.custo,2)<=0 then
        raise exception 'Confira produtos repetidos, quantidades e custos.'; end if;
      perform 1 from public.produtos where id=item.produto_id and ativo for update;
      if not found then raise exception 'Produto indisponível.'; end if;
      soma := soma+round(item.quantidade*item.custo,2);
      insert into public.movimentacoes_estoque(compra_id,produto_id,tipo,quantidade,custo_unitario,
        data_movimentacao,parceiro_id,origem,documento_referencia,observacoes)
      values(p_operacao,item.produto_id,'entrada',item.quantidade,item.custo,p_competencia,p_parceiro,
        'Compra para revenda',documento_nf,descricao_titulo);
    end loop;
    if soma<>p_valor then raise exception 'O total diverge dos itens. Confira a compra.'; end if;
  elsif descricao_titulo is null or p_parcelas<2 or (p_tipo='pagar' and p_grupo is null)
    or (p_tipo='receber' and p_grupo is not null) then raise exception 'Confira título e parcelamento.';
  end if;

  insert into public.financeiro(id,tipo,descricao,parceiro_id,categoria,centro_custo,grupo_dre,
    conta_financeira_id,competencia,vencimento,valor_original,valor_bruto,valor_liquido,criado_por)
  values(p_operacao,p_tipo,descricao_titulo,p_parceiro,categoria_titulo,centro,p_grupo,
    p_conta,p_competencia,p_vencimento,p_valor,p_valor,p_valor,auth.uid());
  if p_parcelas>1 then
    perform public.parcelar_titulo_financeiro(p_operacao,p_parcelas,p_vencimento,p_valor);
    select parcelamento_id into strict grupo from public.financeiro where id=p_operacao;
  end if;
  if p_itens is not null then
    update public.financeiro set compra_id=p_operacao where id=p_operacao or parcelamento_id=grupo;
  end if;
  return p_operacao;
end;
$$;
revoke all on function public.criar_titulo_parcelado(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,date,numeric,int,jsonb,text) from public,anon,authenticated;
grant execute on function public.criar_titulo_parcelado(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,date,numeric,int,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
