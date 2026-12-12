begin;

-- total = dívida com o fornecedor. O frete externo fica em título próprio.
alter table private.compras_revenda
  drop constraint compras_revenda_parcelas_check,
  add check(parcelas>0),
  add column emissao date,
  add column frete numeric(14,2) not null default 0,
  add column seguro numeric(14,2) not null default 0,
  add column despesas numeric(14,2) not null default 0,
  add column desconto numeric(14,2) not null default 0,
  add column transportadora uuid references public.clientes_fornecedores(id);

alter table public.movimentacoes_estoque
  add column custo_unitario_nota numeric(14,2),
  add column custo_total_compra numeric(14,2),
  add check (custo_total_compra is null or (compra_id is not null and tipo='entrada' and custo_total_compra>0));

-- Usar o valor da linha inteira antes de arredondar a média unitária.
create or replace function private.atualizar_custo_compra() returns trigger
language plpgsql security definer set search_path='' as $$
declare valor numeric;
begin
  if new.tipo='entrada' and new.venda_id is null and (new.custo_unitario>0 or new.custo_total_compra>0) then
    valor := coalesce(new.custo_total_compra,new.quantidade*new.custo_unitario);
    update public.produtos set custo_medio=case when estoque_atual<=new.quantidade then valor/new.quantidade
      else ((estoque_atual-new.quantidade)*custo_medio+valor)/estoque_atual end
    where id=new.produto_id;
  end if;
  return new;
end;
$$;

create function public.registrar_compra_boletos(p_operacao uuid,p_compra jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  c record;
  item record;
  boleto record;
  subtotal numeric;
  nota numeric;
  aquisicao numeric;
  acumulado numeric:=0;
  rateado numeric:=0;
  proximo numeric;
  soma numeric:=0;
  n integer;
  indice integer:=0;
  grupo uuid;
  referencia text;
  categoria constant text:='compra-estoque-revenda';
begin
  if not private.tem_permissao('financeiro') or not private.tem_permissao('estoque') then
    raise exception 'São necessários os acessos a Estoque e Financeiro.';
  end if;
  select * into c from jsonb_to_record(p_compra) as x(
    fornecedor uuid,documento text,emissao date,entrada date,centro text,conta uuid,
    frete numeric,seguro numeric,despesas numeric,desconto numeric,transportadora uuid,
    vencimento_frete date,itens jsonb,boletos jsonb,total numeric
  );
  c.documento:=nullif(btrim(c.documento),'');
  c.centro:=nullif(btrim(c.centro),'');
  if p_operacao is null or c.emissao is null or c.entrada is null or not isfinite(c.emissao)
    or not isfinite(c.entrada) or c.emissao>c.entrada or c.entrada>(now() at time zone 'America/Sao_Paulo')::date
    or length(c.documento)>80 then raise exception 'Confira emissão, entrada e documento.'; end if;
  if jsonb_typeof(c.itens) is distinct from 'array' or jsonb_typeof(c.boletos) is distinct from 'array'
    or jsonb_array_length(c.itens) not between 1 and 200 or jsonb_array_length(c.boletos)<1 then
    raise exception 'Informe produtos e boletos.';
  end if;
  if not exists(select from public.clientes_fornecedores where id=c.fornecedor and ativo and tipo in ('ambos','fornecedor'))
    then raise exception 'Selecione um fornecedor ativo.'; end if;
  if c.conta is not null and not exists(select from public.contas_financeiras where id=c.conta and ativo)
    then raise exception 'Conta indisponível.'; end if;
  if c.centro is not null and not exists(select from public.centros_custo where codigo=c.centro and ativo)
    then raise exception 'Centro de custo indisponível.'; end if;
  if not exists(select from public.categorias_financeiras where ativo and compra_estoque and codigo=categoria)
    then raise exception 'Ative a categoria de compra para revenda.'; end if;
  if exists(select from unnest(array[c.frete,c.seguro,c.despesas,c.desconto]) v
    where v is null or v<0 or v>=1e12 or round(v,2)<>v) then
    raise exception 'Informe custos e desconto positivos ou zero, em centavos.';
  end if;
  if c.transportadora is not null then
    if c.frete<=0 or c.vencimento_frete is null or not isfinite(c.vencimento_frete)
      or c.vencimento_frete<c.emissao or not exists(select from public.clientes_fornecedores where
        id=c.transportadora and ativo and tipo in ('ambos','fornecedor')) then
      raise exception 'Confira transportadora, frete e vencimento.'; end if;
  elsif c.vencimento_frete is not null then raise exception 'Informe a transportadora do frete separado.';
  end if;

  select sum(round(x.quantidade*x.custo,2)) into subtotal
    from jsonb_to_recordset(c.itens) as x(quantidade numeric,custo numeric);
  aquisicao:=subtotal+c.seguro+c.despesas+c.frete-c.desconto;
  nota:=aquisicao-case when c.transportadora is null then 0 else c.frete end;
  if subtotal is null or subtotal<=0 or nota<=0 or nota is distinct from c.total or aquisicao>=1e12
    then raise exception 'Confira o total da nota e os custos.'; end if;
  n:=jsonb_array_length(c.boletos);
  referencia:=coalesce(c.documento,left(p_operacao::text,8));
  insert into private.compras_revenda(id,fornecedor,documento,data_entrada,total,parcelas,criado_por,
    emissao,frete,seguro,despesas,desconto,transportadora)
  values(p_operacao,c.fornecedor,c.documento,c.entrada,nota,n,auth.uid(),
    c.emissao,c.frete,c.seguro,c.despesas,c.desconto,c.transportadora) on conflict do nothing;
  if not found then raise exception 'Compra ou documento já registrado. Confira o Financeiro.'; end if;

  if n>1 then grupo:=gen_random_uuid(); end if;
  for boleto in select * from jsonb_to_recordset(c.boletos) as b(vencimento date,valor numeric)
  loop
    if boleto.vencimento is null or not isfinite(boleto.vencimento) or boleto.vencimento<c.emissao
      or boleto.valor is null or boleto.valor<=0 or boleto.valor>nota or boleto.valor<>round(boleto.valor,2)
      then raise exception 'Confira as datas e os valores dos boletos.'; end if;
    indice:=indice+1;
    soma:=soma+boleto.valor;
    insert into public.financeiro(compra_id,tipo,descricao,parceiro_id,categoria,centro_custo,
      conta_financeira_id,competencia,vencimento,valor_original,valor_bruto,valor_liquido,criado_por,parcelamento_id,numero_parcela)
    values(p_operacao,'pagar','Compra para revenda · '||referencia||' · Parcela '||indice||'/'||n,
      c.fornecedor,categoria,c.centro,c.conta,c.entrada,boleto.vencimento,boleto.valor,boleto.valor,boleto.valor,
      auth.uid(),grupo,indice||'/'||n);
  end loop;
  if soma<>nota then raise exception 'Os boletos devem somar o valor da nota.'; end if;
  if c.transportadora is not null then
    insert into public.financeiro(compra_id,tipo,descricao,parceiro_id,categoria,centro_custo,
      conta_financeira_id,competencia,vencimento,valor_original,valor_bruto,valor_liquido,criado_por)
    values(p_operacao,'pagar','Frete de compra · '||referencia,c.transportadora,categoria,c.centro,
      c.conta,c.entrada,c.vencimento_frete,c.frete,c.frete,c.frete,auth.uid());
  end if;

  -- Travar em ordem estável. O rateio segue a ordem da nota, inclusive no último centavo.
  perform 1 from public.produtos where id in
    (select x.produto_id from jsonb_to_recordset(c.itens) x(produto_id uuid)) order by id for update;
  for item in select x.*,count(*) over(partition by x.produto_id) repeticoes
    from jsonb_array_elements(c.itens) with ordinality j(dados,pos)
    cross join lateral jsonb_to_record(j.dados) x(produto_id uuid,quantidade numeric,custo numeric)
    order by j.pos
  loop
    if item.repeticoes<>1 or item.quantidade is null or item.quantidade<=0 or item.quantidade>=1e11
      or item.quantidade<>round(item.quantidade,3) or item.custo is null or item.custo<=0 or item.custo>=1e12
      or item.custo<>round(item.custo,2) or round(item.quantidade*item.custo,2)<=0
      or not exists(select from public.produtos where id=item.produto_id and ativo)
      then raise exception 'Confira produtos, quantidades e custos.'; end if;
    acumulado:=acumulado+round(item.quantidade*item.custo,2);
    proximo:=round(aquisicao*acumulado/subtotal,2);
    if proximo<=rateado then raise exception 'O rateio deve manter custo positivo para cada produto.'; end if;
    insert into public.movimentacoes_estoque(compra_id,produto_id,tipo,quantidade,custo_unitario,
      custo_unitario_nota,custo_total_compra,data_movimentacao,parceiro_id,origem,documento_referencia,observacoes)
    values(p_operacao,item.produto_id,'entrada',item.quantidade,(proximo-rateado)/item.quantidade,
      item.custo,proximo-rateado,c.entrada,c.fornecedor,'Compra para revenda',c.documento,
      'Compra '||referencia||' · Custo total com rateio R$ '||(proximo-rateado));
    rateado:=proximo;
  end loop;
  if rateado<>aquisicao then raise exception 'Confira o rateio da compra.'; end if;
  return p_operacao;
end;
$$;
revoke all on function public.registrar_compra_boletos(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.registrar_compra_boletos(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
