begin;

-- Transferir o cálculo existente (taxas, arredondamento e prazos) para a aprovação.
do $migration$
declare
  fonte text := replace(pg_get_functiondef('public.processar_status_venda()'::regprocedure),chr(13),'');
  inicio int := strpos(fonte,'      select a.* into adquirente from public.adquirentes_cartoes a');
  fim int := strpos(fonte,E'    else\n      quantidade_parcelas := case when new.condicao_pagamento');
  bloco text := substr(fonte,inicio,fim-inicio);
begin
  if inicio=0 or fim<=inicio or strpos(bloco,'insert into public.financeiro')=0 then
    raise exception 'Bloco de repasses não localizado.';
  end if;
  execute overlay(fonte placing E'      null; -- Aguardar aprovação no Financeiro.\n' from inicio for fim-inicio);
  bloco := replace(replace(replace(bloco,'new.','venda.'),'venda.data_venda','dia'),'venda.criado_por','new.confirmado_por');
  execute $prefix$
create function private.gerar_repasses_aprovados() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  venda public.vendas;
  dia date := (new.confirmado_em at time zone 'America/Sao_Paulo')::date;
  quantidade_parcelas integer;
  indice integer;
  vencimento date;
  adquirente public.adquirentes_cartoes;
  percentual_taxa numeric(7,4);
  bruto_acumulado numeric(14,2) := 0;
  proximo_bruto_acumulado numeric(14,2);
  bruto_parcela numeric(14,2);
  taxa_parcela numeric(14,2);
  liquido_parcela numeric(14,2);
  taxas numeric;
begin
  select * into strict venda from public.vendas where id=new.venda_id for update;
  if venda.status<>'pedido_confirmado' or venda.total is distinct from new.valor then
    raise exception 'Confira o pedido e o valor aprovado.';
  end if;
  -- Substituir apenas previsões antigas sem movimentação.
  perform 1 from public.financeiro where venda_id=venda.id for update;
  if exists(select from public.financeiro f where f.venda_id=venda.id and f.status<>'cancelado'
    and (f.adquirente_id is null or f.valor_pago<>0 or f.conciliado or f.status not in ('aberto','vencido')
      or exists(select from public.financeiro_baixas b where b.financeiro_id=f.id)
      or exists(select from public.extratos_linhas l where l.financeiro_id=f.id))) then
    raise exception 'Já existe movimentação financeira nesta venda.';
  end if;
  update public.financeiro set status='cancelado' where venda_id=venda.id and status in ('aberto','vencido');
$prefix$ || bloco || $suffix$
  -- Atualizar só a taxa rateada. Receita e custo continuam na competência da venda.
  select sum(valor_taxa) into taxas from public.financeiro where venda_id=venda.id and status<>'cancelado';
  with pesos as (
    select id,total_item,sum(total_item) over(order by id) acumulado,sum(total_item) over() total,
      row_number() over(order by id) posicao from public.itens_venda where venda_id=venda.id
  )
  update private.dre_venda_itens d set taxa=case when p.total>0 then
    round(taxas*(p.acumulado/p.total),2)-round(taxas*((p.acumulado-p.total_item)/p.total),2)
    when p.posicao=1 then taxas else 0 end
  from pesos p where d.item_id=p.id and d.venda_id=venda.id;
  return new;
end;
$$;
$suffix$;
end;
$migration$;
revoke all on function private.gerar_repasses_aprovados() from public,anon,authenticated;
create trigger gerar_repasses_aprovados after insert on private.pagamentos_cartao_confirmados
for each row execute function private.gerar_repasses_aprovados();

create function public.receber_cartao_integral(p_venda uuid,p_total numeric,p_forma text,p_plano uuid,p_parcelas int)
returns void language plpgsql security definer set search_path='' as $$
declare v public.vendas;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Acesso restrito ao Financeiro.'; end if;
  select * into v from public.vendas where id=p_venda for update;
  if not found or v.status<>'pedido_confirmado' or v.adquirente_id is null or v.total is distinct from p_total then
    raise exception 'Confira o status e o total da venda.';
  end if;
  if exists(select from private.pagamentos_cartao_confirmados where venda_id=v.id) then
    raise exception 'Venda já recebida. Não passe o cartão novamente.';
  end if;
  if p_plano is null or p_forma is null or p_parcelas is null
    or p_forma not in ('cartao_credito_parcelado','cartao_credito_vencimento','cartao_debito')
    or (p_forma='cartao_credito_parcelado' and p_parcelas not between 2 and 12)
    or (p_forma<>'cartao_credito_parcelado' and p_parcelas<>1) then
    raise exception 'Confira modalidade, plano e parcelas.';
  end if;
  update public.vendas set adquirente_id=p_plano,condicao_pagamento=p_forma,parcelas=p_parcelas,
    antecipar_cartao=v.antecipar_cartao and v.adquirente_id=p_plano and v.condicao_pagamento=p_forma
    where id=v.id;
  perform public.confirmar_pagamento_cartao(v.id,p_total);
end;
$$;

create function public.caixa_cartao(p_recebidas boolean)
returns table(id uuid,numero bigint,cliente text,plano uuid,adquirente text,condicao text,parcelas int,total numeric,
  pendente numeric,antecipado boolean)
language sql stable security definer set search_path='' as $$
  select v.id,v.numero::bigint,coalesce(c.nome_razao_social,'Cliente não informado'),
    a.id,a.nome,v.condicao_pagamento,v.parcelas,v.total,
    case when p.venda_id is not null then coalesce((
      select sum(f.valor_original-f.valor_pago) from public.financeiro f where f.venda_id=v.id
      and f.adquirente_id is not null and f.status<>'cancelado'),0) end,v.antecipar_cartao
  from public.vendas v join public.adquirentes_cartoes a on a.id=v.adquirente_id
  left join public.clientes_fornecedores c on c.id=v.cliente_id
  left join private.pagamentos_cartao_confirmados p on p.venda_id=v.id
  where private.tem_permissao('financeiro') and v.status='pedido_confirmado'
    and (p.venda_id is not null)=p_recebidas
    and (p_recebidas or not exists(select from public.financeiro f where f.venda_id=v.id
      and f.status<>'cancelado' and (f.valor_pago<>0 or f.conciliado or f.adquirente_id is null)))
  order by p.confirmado_em desc,v.numero desc,v.id;
$$;
create or replace function public.vendas_cartao_a_receber()
returns table(id uuid,numero bigint,cliente text,adquirente text,condicao text,parcelas integer,total numeric)
language sql stable security definer set search_path='' as $$
 select id,numero,cliente,adquirente,condicao,parcelas,total from public.caixa_cartao(false);
$$;
revoke all on function public.caixa_cartao(boolean), public.receber_cartao_integral(uuid,numeric,text,uuid,int) from public,anon,authenticated;
grant execute on function public.caixa_cartao(boolean), public.receber_cartao_integral(uuid,numeric,text,uuid,int) to authenticated;
notify pgrst,'reload schema';
commit;
