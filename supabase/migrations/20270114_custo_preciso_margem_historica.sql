begin;
set local lock_timeout='8s';

alter table public.produtos
  alter column custo_medio type numeric(26,12),
  add column valor_estoque numeric(38,12);
alter table public.movimentacoes_estoque
  alter column custo_unitario type numeric(26,12),
  add column valor_movimento numeric(38,12),
  add column item_venda_id uuid;
create index movimento_item_venda on public.movimentacoes_estoque(item_venda_id)
  where item_venda_id is not null;
-- A coluna derivada depende do tipo do custo. Recriar a mesma expressão
-- preserva o cálculo das perdas anteriores e permite bases fracionárias.
alter table public.perdas_operacionais drop column prejuizo;
alter table public.perdas_operacionais
  alter column custo_base type numeric(26,12),
  alter column custo_unitario type numeric(26,12),
  add column prejuizo numeric(27,2) generated always as (round(quantidade*custo_unitario,2)) stored;

-- Para os saldos legados sem base comprovada, conservar a avaliação existente.
update public.produtos set valor_estoque=estoque_atual*custo_medio;
alter table public.produtos alter column valor_estoque set not null;

-- Cadastro inicial e ajuste explícito de custo. A movimentação fornece o
-- total exato, que prevalece sobre a multiplicação pelo preço exibido.
create function private.inicializar_valor_estoque() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or pg_trigger_depth()=1 then
    if tg_op='INSERT' or new.custo_medio is distinct from old.custo_medio
      or new.estoque_atual is distinct from old.estoque_atual then
      new.valor_estoque:=new.estoque_atual*new.custo_medio;
    else
      new.valor_estoque:=old.valor_estoque;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.inicializar_valor_estoque() from public,anon,authenticated;
create trigger inicializar_valor_estoque before insert or update of estoque_atual,custo_medio,valor_estoque
  on public.produtos for each row execute function private.inicializar_valor_estoque();

-- Um único cálculo com a linha do produto bloqueada. O gatilho de compra
-- anterior arredondava o custo a cada nova entrada.
drop trigger zz_custo_compra on public.movimentacoes_estoque;
drop function private.atualizar_custo_compra();
create or replace function public.aplicar_movimentacao_estoque() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  p public.produtos;
  saldo numeric;
  valor numeric;
  medio numeric;
  entrada numeric;
begin
  select * into strict p from public.produtos where id=new.produto_id for update;
  saldo:=p.estoque_atual;
  valor:=p.valor_estoque;
  medio:=p.custo_medio;
  if new.tipo='saida' then
    saldo:=saldo-new.quantidade;
    if saldo<0 and (pg_trigger_depth()<2 or not exists(
      select from public.vendas where id=new.venda_id and status='pedido_confirmado' and permitir_estoque_negativo
    )) then raise exception 'Estoque insuficiente para esta saída.'; end if;
    new.custo_unitario:=coalesce(new.custo_unitario,medio);
    valor:=case when saldo=0 then 0 else round(valor-new.quantidade*medio,12) end;
  elsif new.tipo='entrada' then
    saldo:=saldo+new.quantidade;
    if new.venda_id is not null then
      -- Devolver o valor retirado, mesmo se o produto tiver sido recomprado.
      select m.valor_movimento into entrada from public.movimentacoes_estoque m
        where m.item_venda_id=new.item_venda_id and m.venda_id=new.venda_id and m.tipo='saida';
      if entrada is null then
        select d.custo into entrada from private.dre_venda_itens d
          where d.item_id=new.item_venda_id and d.venda_id=new.venda_id and not d.custo_ausente;
      end if;
    else
      entrada:=coalesce(new.custo_total_compra,new.quantidade*nullif(new.custo_unitario,0));
    end if;
    entrada:=coalesce(entrada,new.quantidade*medio);
    new.custo_unitario:=entrada/nullif(new.quantidade,0);
    if p.estoque_atual<=0 then
      medio:=entrada/new.quantidade;
      valor:=case when saldo=new.quantidade then entrada else saldo*medio end;
    else
      valor:=valor+entrada;
      medio:=valor/saldo;
    end if;
  end if;
  new.valor_movimento:=abs(valor-p.valor_estoque);
  update public.produtos set estoque_atual=saldo,valor_estoque=valor,custo_medio=medio where id=p.id;
  if new.criado_por is null then new.criado_por:=auth.uid(); end if;
  return new;
end;
$$;

-- Associar item e movimento nas novas vendas e nos cancelamentos.
do $$
declare
  f text:=pg_get_functiondef('public.processar_status_venda()'::regprocedure);
  trecho text:='movimentacoes_estoque(produto_id,tipo,quantidade,data_movimentacao,origem,observacoes,venda_id,criado_por) values(item.produto_id,';
begin
  if (length(f)-length(replace(f,trecho,'')))/length(trecho)<>2 then raise exception 'Confira os movimentos da venda.'; end if;
  execute replace(f,trecho,'movimentacoes_estoque(item_venda_id,produto_id,tipo,quantidade,data_movimentacao,origem,observacoes,venda_id,criado_por) values(item.id,item.produto_id,');
end;
$$;

-- Consultas de margem usam a fotografia do item na DRE (incluindo frete
-- de venda). Exibir separadamente a simulação pelo custo médio atual.
do $$
declare
  estoque text:=replace(pg_get_functiondef('public.dados_relatorios_estoque(text,date,date,text,text)'::regprocedure),chr(13),'');
  vendas text:=replace(pg_get_functiondef('public.dados_relatorios_vendas(text,date,date,uuid,uuid,text,text,uuid)'::regprocedure),chr(13),'');
  custo text:='round(sum(i.quantidade * p.custo_medio), 2) as custo';
  historico text:='case when bool_and(d.item_id is not null and not d.custo_ausente) then sum(d.custo) end as custo,
      round(sum(i.quantidade * p.custo_medio), 2) as custo_atual';
  mix text:='round(sum(i.quantidade * i.preco_unitario), 2) as faturamento_bruto, sum(i.total_item) as faturamento_liquido,';
  juncao text:=' left join private.dre_venda_itens d on d.item_id=i.id and d.venda_id=i.venda_id ';
begin
  if strpos(estoque,custo)=0 or strpos(vendas,custo)=0 or strpos(vendas,mix)=0
    or strpos(estoque,'round(p.estoque_atual * p.custo_medio, 2) as valor_custo')=0
    or strpos(estoque,'join produtos_filtrados p on p.id = i.produto_id')=0
    or strpos(vendas,'where p_aba = ''mix''')=0 then raise exception 'Confira as versões dos relatórios.'; end if;
  estoque:=replace(estoque,'p.ativo,'||chr(10)||'      p.estoque_atual', 'p.ativo, p.valor_estoque,'||chr(10)||'      p.estoque_atual');
  if strpos(estoque,'p.valor_estoque')=0 then
    estoque:=regexp_replace(estoque,'p\.ativo,\s+p\.estoque_atual','p.ativo, p.valor_estoque, p.estoque_atual');
  end if;
  estoque:=replace(estoque,'round(p.estoque_atual * p.custo_medio, 2) as valor_custo','round(p.valor_estoque,2) as valor_custo');
  estoque:=replace(estoque,'join produtos_filtrados p on p.id = i.produto_id','join produtos_filtrados p on p.id = i.produto_id'||juncao);
  estoque:=replace(estoque,'sum(i.total_item) as receita, '||custo,'sum(coalesce(d.bruto-d.desconto,i.total_item)) as receita, '||historico);
  estoque:=replace(estoque,'quantidade, receita, custo, receita - custo as margem','quantidade, receita, custo, custo_atual, receita - custo_atual as margem_atual, receita - custo as margem');
  vendas:=replace(vendas,'where p_aba = ''mix''',juncao||'where p_aba = ''mix''');
  -- Frete é acréscimo ao preço dos itens, não uma redução do desconto.
  vendas:=replace(vendas,'v.total, v.desconto, v.subtotal, v.criado_por','v.total, v.desconto, v.subtotal, v.frete_valor, v.criado_por');
  vendas:=replace(vendas,'case when i.bruto is not null then greatest(0, i.bruto - v.total)',
    'v.frete_valor as frete, case when i.bruto is not null then greatest(0, i.bruto + v.frete_valor - v.total)');
  vendas:=replace(vendas,'v.subtotal - v.total, 0) end as desconto','v.subtotal + v.frete_valor - v.total, 0) end as desconto');
  vendas:=replace(vendas,'''desconto'', coalesce(sum(desconto), 0), ''total''',
    '''frete'', coalesce(sum(frete), 0), ''desconto'', coalesce(sum(desconto), 0), ''total''');
  if strpos(vendas,'v.frete_valor as frete')=0 or strpos(vendas,'sum(frete)')=0 then
    raise exception 'Confira o relatório analítico de vendas.';
  end if;
  vendas:=replace(vendas,mix,'sum(coalesce(d.bruto,round(i.quantidade*i.preco_unitario,2))) as faturamento_bruto,
      sum(coalesce(d.bruto-d.desconto,i.total_item)) as faturamento_liquido, sum(i.total_item) as valor_produtos,');
  vendas:=replace(vendas,custo,historico);
  vendas:=replace(vendas,'round(faturamento_liquido / nullif(quantidade, 0), 2) as preco_medio',
    'round(valor_produtos / nullif(quantidade,0),2) as preco_medio, faturamento_liquido - custo_atual as margem_atual');
  if strpos(estoque,'as margem_atual')=0 or strpos(vendas,'as margem_atual')=0
    or strpos(estoque,'as custo_atual')=0 then raise exception 'Confira o cálculo de margem.'; end if;
  execute estoque;
  execute vendas;
end;
$$;
notify pgrst,'reload schema';
commit;
