begin;
set local lock_timeout = '2s';

alter table public.pre_vendas
  add column condicao_sugerida text check (condicao_sugerida in ('dinheiro','pix','credito','debito','a_combinar')),
  add column entrega boolean not null default false,
  add column endereco_entrega text,
  add column frete_empresa text,
  add column frete_valor numeric(14,2) not null default 0 check (frete_valor >= 0 and frete_valor <> 'NaN'::numeric),
  add column observacoes text,
  add column chave_envio uuid,
  add column status_entrega text check (status_entrega in ('liberado','impedido','em_transporte')),
  add constraint pre_venda_entrega_coerente check (
    (entrega and nullif(btrim(endereco_entrega),'') is not null) or
    (not entrega and endereco_entrega is null and frete_empresa is null and frete_valor=0)
  );
create unique index pre_venda_chave_envio on public.pre_vendas(vendedor_id,chave_envio) where chave_envio is not null;

alter table public.pre_venda_itens add column desconto numeric(14,2) not null default 0
  check (desconto >= 0 and desconto <= round(quantidade * preco_unitario, 2));
alter table public.vendas add column frete_valor numeric(14,2) not null default 0
  check (frete_valor >= 0 and frete_valor <> 'NaN'::numeric);

create or replace function public.recalcular_totais_venda()
returns trigger language plpgsql security definer set search_path = '' as $$
declare id_venda uuid := coalesce(new.venda_id, old.venda_id);
begin
  update public.vendas v set
    subtotal = coalesce((select sum(quantidade * preco_unitario) from public.itens_venda where venda_id=id_venda),0),
    total = coalesce((select sum(total_item) from public.itens_venda where venda_id=id_venda),0) + v.frete_valor
  where v.id=id_venda;
  return coalesce(new, old);
end;
$$;

create function public.salvar_pedido_app(p_id uuid, p_revisao integer, p_cliente uuid, p_itens jsonb, p_detalhes jsonb)
returns public.pre_vendas language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pre_vendas;
  com_entrega boolean := coalesce((p_detalhes->>'entrega')::boolean,false);
  frete numeric := coalesce((p_detalhes->>'frete_valor')::numeric,0);
  endereco text := nullif(btrim(p_detalhes->>'endereco_entrega'),'');
  empresa text := nullif(btrim(p_detalhes->>'frete_empresa'),'');
  condicao text := nullif(p_detalhes->>'condicao_sugerida','');
  obs text := nullif(btrim(p_detalhes->>'observacoes'),'');
  chave uuid := (p_detalhes->>'chave_envio')::uuid;
begin
  if not private.acesso_piloto_pre_venda('vendas') then raise exception 'Acesso de vendas necessário.'; end if;
  if p_id is null and chave is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text||':'||chave::text,0));
    select * into pedido from public.pre_vendas where vendedor_id=auth.uid() and chave_envio=chave;
    if found then return pedido; end if;
  end if;
  if frete < 0 or frete > 99999999 or frete <> round(frete,2) then raise exception 'Informe um valor de frete válido.'; end if;
  if com_entrega and endereco is null then raise exception 'Informe o endereço de entrega.'; end if;
  if not com_entrega and frete <> 0 then raise exception 'O frete exige um pedido para entrega.'; end if;
  if length(endereco)>500 or length(empresa)>160 or length(obs)>1000 then raise exception 'Confira o tamanho dos dados de entrega e observações.'; end if;
  pedido := public.salvar_pre_venda(p_id,p_revisao,p_cliente,p_itens);

  if exists (
    select 1 from jsonb_to_recordset(p_itens) as x(produto_id uuid, preco_unitario numeric)
    join public.pre_venda_itens i on i.pre_venda_id=pedido.id and i.produto_id=x.produto_id
    where x.preco_unitario is distinct from i.preco_unitario
  ) then raise exception 'O preço de um item mudou. Atualize o catálogo e revise o pedido.'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_itens) as x(produto_id uuid, desconto numeric)
    join public.pre_venda_itens i on i.pre_venda_id=pedido.id and i.produto_id=x.produto_id
    where coalesce(x.desconto,0)<0 or x.desconto>round(i.quantidade*i.preco_unitario,2) or x.desconto<>round(x.desconto,2)
      or (x.desconto>0 and not private.tem_permissao('administracao'))
  ) then raise exception 'Confira o desconto. Descontos manuais exigem acesso de administrador.'; end if;

  update public.pre_venda_itens i set desconto=coalesce(x.desconto,0)
  from jsonb_to_recordset(p_itens) as x(produto_id uuid, desconto numeric)
  where i.pre_venda_id=pedido.id and i.produto_id=x.produto_id;
  update public.pre_vendas set entrega=com_entrega, endereco_entrega=case when com_entrega then endereco end,
    frete_empresa=case when com_entrega then empresa end, frete_valor=frete, condicao_sugerida=condicao, observacoes=obs,
    chave_envio=coalesce(chave_envio,chave)
  where id=pedido.id returning * into pedido;
  update public.expedicao_fila set dados=dados||jsonb_build_object(
    'entrega',pedido.entrega,'endereco_entrega',pedido.endereco_entrega,'frete_empresa',pedido.frete_empresa,'observacoes',pedido.observacoes)
  where pre_venda_id=pedido.id and revisao=pedido.revisao and tipo in ('separar','revisar');
  return pedido;
end;
$$;
revoke all on function public.salvar_pedido_app(uuid,integer,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.salvar_pedido_app(uuid,integer,uuid,jsonb,jsonb) to authenticated;

create or replace function private.enfileirar_expedicao(p_pre_venda public.pre_vendas, p_tipo text)
returns void language sql security definer set search_path = '' as $$
  insert into public.expedicao_fila (pre_venda_id, revisao, tipo, dados)
  select p_pre_venda.id, p_pre_venda.revisao, p_tipo,
    jsonb_build_object('pedido', p_pre_venda.numero, 'cliente', c.nome_razao_social,
      'entrega',p_pre_venda.entrega,'endereco_entrega',p_pre_venda.endereco_entrega,
      'frete_empresa',p_pre_venda.frete_empresa,'observacoes',p_pre_venda.observacoes,
      'itens', (select coalesce(jsonb_agg(jsonb_build_object('produto', p.nome, 'codigo', p.codigo,
        'quantidade', i.quantidade, 'unidade', p.unidade_medida) order by p.nome, p.id), '[]'::jsonb)
        from public.pre_venda_itens i join public.produtos p on p.id=i.produto_id where i.pre_venda_id=p_pre_venda.id))
  from public.clientes_fornecedores c where c.id=p_pre_venda.cliente_id;
$$;

create or replace function public.converter_pre_venda(p_id uuid, p_revisao integer, p_forma text, p_conta uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pre_vendas;
  venda public.vendas;
  titulo public.financeiro;
  operador uuid := auth.uid();
  dia date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.acesso_piloto_pre_venda('financeiro') then raise exception 'Acesso de caixa necessário.'; end if;
  select * into pedido from public.pre_vendas where id = p_id for update;
  if pedido.status = 'convertida' and pedido.revisao = p_revisao then return pedido.venda_id; end if;
  if not found or pedido.revisao is distinct from p_revisao or pedido.status <> 'aberta'
    or pedido.caixa_id is distinct from auth.uid() or pedido.caixa_ate <= clock_timestamp()
    or pedido.expira_em <= clock_timestamp() then raise exception 'Reabra o atendimento no caixa.'; end if;
  if p_forma is null or p_forma not in ('pix','dinheiro') or p_conta is null
    or not exists (select 1 from public.contas_financeiras where id = p_conta and ativo) then
    raise exception 'Selecione uma conta ativa e o pagamento em PIX ou dinheiro.';
  end if;

  perform p.id from public.produtos p join public.pre_venda_itens i on i.produto_id = p.id
    where i.pre_venda_id = p_id order by p.id for no key update;

  if not exists (select 1 from public.clientes_fornecedores
    where id = pedido.cliente_id and ativo and tipo in ('cliente','ambos')) then
    raise exception 'O cliente da pré-venda não está ativo.';
  end if;

  -- Libera a própria reserva apenas nesta transação. Em caso de erro, ela volta a valer.
  update public.pre_vendas set status = 'cancelada' where id = p_id;
  -- A permissão do caixa vale somente para converter os itens já travados deste pedido.
  -- Os gatilhos normais de venda validam preço e lançam estoque e financeiro.
  insert into public.vendas (cliente_id, data_venda, status, condicao_pagamento, parcelas,
    permitir_estoque_negativo, observacoes, criado_por, frete_valor)
  values (pedido.cliente_id, dia, 'orcamento', p_forma, 1, false,
    concat_ws(E'\n','Pré-venda #' || pedido.numero, nullif(pedido.observacoes,'')), pedido.vendedor_id, pedido.frete_valor) returning * into venda;
  perform set_config('request.jwt.claim.sub', pedido.vendedor_id::text, true);
  insert into public.itens_venda (venda_id, produto_id, quantidade, preco_unitario, desconto, total_item)
    select venda.id, produto_id, quantidade, preco_unitario, desconto, round(quantidade * preco_unitario, 2) - desconto
    from public.pre_venda_itens where pre_venda_id = p_id order by produto_id;
  perform set_config('request.jwt.claim.sub', operador::text, true);
  update public.vendas set status = 'pedido_confirmado' where id = venda.id returning * into venda;
  select * into strict titulo from public.financeiro where venda_id = venda.id and tipo = 'receber';
  perform public.baixar_titulo_financeiro(titulo.id, dia, titulo.valor_original, 0, 0, 0,
    p_forma, p_conta, titulo.valor_original, gen_random_uuid());
  update public.pre_vendas set status = 'convertida', venda_id = venda.id,
    caixa_id = null, caixa_ate = null, atualizada_em = clock_timestamp()
    where id = p_id returning * into pedido;
  perform private.enfileirar_expedicao(pedido, 'liberar');
  return venda.id;
end;
$$;

create function public.consulta_financeira_app(p_cliente uuid)
returns table (descricao text, vencimento date, situacao text)
language sql stable security definer set search_path = '' as $$
  select f.descricao, f.vencimento, f.status::text
  from public.financeiro f
  where f.parceiro_id=p_cliente and f.tipo='receber' and f.status<>'cancelado'
    and private.acesso_piloto_pre_venda('vendas')
    and (exists (select 1 from public.pre_vendas p where p.cliente_id=p_cliente and p.vendedor_id=auth.uid())
      or exists (select 1 from public.vendas v where v.cliente_id=p_cliente and v.criado_por=auth.uid()))
  order by f.vencimento desc limit 30;
$$;
revoke all on function public.consulta_financeira_app(uuid) from public,anon;
grant execute on function public.consulta_financeira_app(uuid) to authenticated;

create function public.atualizar_transporte_pre_venda(p_id uuid,p_situacao text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.acesso_piloto_pre_venda('estoque') then raise exception 'Acesso de expedição necessário.'; end if;
  if p_situacao is null or p_situacao not in ('liberado','impedido','em_transporte') then raise exception 'Situação inválida.'; end if;
  update public.pre_vendas set status_entrega=p_situacao,atualizada_em=clock_timestamp()
  where id=p_id and status='convertida' and entrega;
  if not found then raise exception 'Somente pedidos pagos com entrega podem ter o transporte atualizado.'; end if;
end;
$$;
revoke all on function public.atualizar_transporte_pre_venda(uuid,text) from public,anon;
grant execute on function public.atualizar_transporte_pre_venda(uuid,text) to authenticated;

create table public.campanhas_vendas_app (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  descricao text,
  inicio date not null,
  fim date not null check (fim>=inicio)
);
create table public.comissoes_vendas_app (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references public.usuarios(id),
  venda_id uuid not null unique references public.vendas(id),
  valor numeric(14,2) not null check (valor>=0 and valor<>'NaN'::numeric),
  situacao text not null check (situacao in ('em_apuracao','apurada','paga')),
  competencia date not null
);
alter table public.campanhas_vendas_app enable row level security;
alter table public.comissoes_vendas_app enable row level security;
revoke all on public.campanhas_vendas_app,public.comissoes_vendas_app from public,anon,authenticated;
grant select on public.campanhas_vendas_app,public.comissoes_vendas_app to authenticated;
create policy campanhas_vendas_app_leitura on public.campanhas_vendas_app for select to authenticated using (
  (select private.acesso_piloto_pre_venda('vendas')) and
  (now() at time zone 'America/Sao_Paulo')::date between inicio and fim
);
create policy comissoes_vendas_app_leitura on public.comissoes_vendas_app for select to authenticated using (
  (select private.acesso_piloto_pre_venda('vendas')) and vendedor_id=(select auth.uid())
);

create function public.buscar_clientes_app(p_busca text)
returns table (id uuid, nome_razao_social text, endereco text, cidade text, estado char(2))
language sql stable security invoker set search_path = '' as $$
  select c.id,c.nome_razao_social,c.endereco,c.cidade,c.estado
  from public.clientes_fornecedores c
  where private.acesso_piloto_pre_venda('vendas') and c.ativo and c.tipo in ('cliente','ambos')
    and length(btrim(p_busca)) >= 2 and (
      strpos(lower(c.nome_razao_social),lower(btrim(p_busca)))>0
      or (p_busca ~ '^[0-9()./ +\-]+$' and length(regexp_replace(p_busca,'[^0-9]','','g'))>=3 and (
        strpos(regexp_replace(c.cpf_cnpj,'[^0-9]','','g'),regexp_replace(p_busca,'[^0-9]','','g'))>0 or
        strpos(regexp_replace(c.telefone,'[^0-9]','','g'),regexp_replace(p_busca,'[^0-9]','','g'))>0
      ))
    )
  order by c.nome_razao_social,c.id limit 15;
$$;
revoke all on function public.buscar_clientes_app(text) from public,anon;
grant execute on function public.buscar_clientes_app(text) to authenticated;

create function public.cadastrar_cliente_app(p_nome text,p_documento text,p_telefone text,p_endereco text)
returns table (id uuid, nome_razao_social text, endereco text, cidade text, estado char(2))
language plpgsql security invoker set search_path = '' as $$
declare
  doc text := regexp_replace(coalesce(p_documento,''),'[^0-9]','','g');
  fone text := regexp_replace(coalesce(p_telefone,''),'[^0-9]','','g');
begin
  if not private.acesso_piloto_pre_venda('vendas') then raise exception 'Acesso de vendas necessário.'; end if;
  if p_nome is null or length(btrim(p_nome)) not between 2 and 160 or length(doc) not in (11,14)
    or length(fone) not between 10 and 13 or length(p_endereco)>500 then
    raise exception 'Confira nome, CPF/CNPJ, telefone e endereço.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('aqua-cliente:'||doc,0));
  if exists (select 1 from public.clientes_fornecedores c where regexp_replace(c.cpf_cnpj,'[^0-9]','','g')=doc) then
    raise exception 'CPF/CNPJ já cadastrado. Pesquise pelo documento para selecionar o cliente.';
  end if;
  return query
    insert into public.clientes_fornecedores as c(tipo,nome_razao_social,cpf_cnpj,telefone,endereco)
    values ('cliente',btrim(p_nome),doc,fone,nullif(btrim(p_endereco),''))
    returning c.id,c.nome_razao_social,c.endereco,c.cidade,c.estado;
end;
$$;
revoke all on function public.cadastrar_cliente_app(text,text,text,text) from public,anon;
grant execute on function public.cadastrar_cliente_app(text,text,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
