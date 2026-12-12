begin;
-- Impede inserções entre a numeração do histórico e a ativação do gatilho.
lock table private.compras_revenda in share row exclusive mode;
create table public.compras_codigos (
  compra_id uuid primary key references private.compras_revenda(id),
  numero bigint not null unique check(numero>0),
  codigo text generated always as
    ('CMP-' || lpad(numero::text,greatest(6,length(numero::text)),'0')) stored unique
);
alter table public.compras_codigos enable row level security;
revoke all on public.compras_codigos from public,anon,authenticated;
grant select on public.compras_codigos to authenticated;
create policy consultar_codigos on public.compras_codigos for select to authenticated
  using ((select private.tem_permissao('estoque')) or (select private.tem_permissao('financeiro')));

insert into public.compras_codigos(compra_id,numero)
  select id,row_number() over(order by criado_em,id) from private.compras_revenda;

-- O contador participa da transação: uma compra rejeitada não consome número.
create table private.contador_compras (
  chave boolean primary key check(chave),
  ultimo bigint not null
);
revoke all on private.contador_compras from public,anon,authenticated;
insert into private.contador_compras select true,coalesce(max(numero),0) from public.compras_codigos;

create function private.numerar_compra() returns trigger
language plpgsql security definer set search_path='' as $$
declare proximo bigint;
begin
  update private.contador_compras set ultimo=ultimo+1 where chave returning ultimo into strict proximo;
  insert into public.compras_codigos(compra_id,numero) values(new.id,proximo);
  return new;
end;
$$;
revoke all on function private.numerar_compra() from public,anon,authenticated;
create trigger numerar_compra after insert on private.compras_revenda
for each row execute function private.numerar_compra();

-- Relações consultáveis pelo PostgREST sem duplicar códigos nos lançamentos.
alter table public.financeiro add constraint financeiro_codigo_compra
  foreign key(compra_id) references public.compras_codigos(compra_id);
alter table public.movimentacoes_estoque add constraint estoque_codigo_compra
  foreign key(compra_id) references public.compras_codigos(compra_id);

create function public.historico_compras()
returns table(codigo text,numero bigint,fornecedor text,documento text,entrada date,nota numeric,
  frete_externo numeric,total numeric,pago numeric,saldo numeric,situacao text)
language sql stable security definer set search_path='' as $$
  select k.codigo,k.numero,f.nome_razao_social::text,c.documento,c.data_entrada,c.total,
    extra.valor,c.total+extra.valor,t.pago,t.saldo,
    case when t.quantidade=0 then 'Sem títulos'
      when t.ativos=0 then 'Cancelada'
      when t.vencida then 'Vencida'
      when t.cancelados>0 then 'Cancelamento parcial'
      when t.saldo=0 then 'Quitada'
      when t.pago>0 then 'Parcial' else 'Em aberto' end
  from private.compras_revenda c
  join public.compras_codigos k on k.compra_id=c.id
  join public.clientes_fornecedores f on f.id=c.fornecedor
  cross join lateral (select case when c.transportadora is not null then c.frete else 0 end valor) extra
  cross join lateral (
    select count(*) quantidade,count(*) filter(where status<>'cancelado') ativos,
      count(*) filter(where status='cancelado') cancelados,
      coalesce(sum(valor_pago) filter(where status<>'cancelado'),0) pago,
      coalesce(sum(greatest(valor_original-valor_pago,0)) filter(where status<>'cancelado'),0) saldo,
      bool_or(status not in ('cancelado','quitado') and vencimento<(now() at time zone 'America/Sao_Paulo')::date) vencida
    from public.financeiro where compra_id=c.id
  ) t
  where private.tem_permissao('estoque') and private.tem_permissao('financeiro')
  order by k.numero desc;
$$;

create function public.detalhar_compra(p_codigo text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'codigo',k.codigo,'fornecedor',f.nome_razao_social,'documento',c.documento,
    'emissao',c.emissao,'entrada',c.data_entrada,'nota',c.total,'seguro',c.seguro,
    'frete',c.frete,'despesas',c.despesas,'desconto',c.desconto,'transportadora',tr.nome_razao_social,
    'itens',coalesce((
      select jsonb_agg(jsonb_build_object('produto',p.nome,'codigo',p.codigo,'unidade',p.unidade_medida,
        'quantidade',m.quantidade,'unitario',coalesce(m.custo_unitario_nota,m.custo_unitario),
        'bruto',round(m.quantidade*coalesce(m.custo_unitario_nota,m.custo_unitario),2),
        'total',coalesce(m.custo_total_compra,round(m.quantidade*m.custo_unitario,2)))
        order by p.nome,m.id)
      from public.movimentacoes_estoque m join public.produtos p on p.id=m.produto_id
      where m.compra_id=c.id and m.tipo='entrada'),'[]'::jsonb),
    'titulos',coalesce((
      select jsonb_agg(jsonb_build_object('id',t.id,'descricao',t.descricao,'credor',par.nome_razao_social,
        'vencimento',t.vencimento,'valor',t.valor_original,'pago',t.valor_pago,'status',t.status,
        'centro',coalesce(cc.nome,t.centro_custo),'conciliado',t.conciliado,
        'baixas',coalesce((select jsonb_agg(jsonb_build_object('data',b.data_baixa,'valor',b.valor_efetivo,
          'forma',b.forma_pagamento,'conta',a.nome,'estorno',b.data_estorno,
          'principal',b.principal,'juros',b.juros,'multa',b.multa,'desconto',b.desconto)
          order by b.data_baixa,b.criado_em)
          from public.financeiro_baixas b left join public.contas_financeiras a on a.id=b.conta_financeira_id
          where b.financeiro_id=t.id),'[]'::jsonb)) order by t.vencimento,t.descricao)
      from public.financeiro t left join public.clientes_fornecedores par on par.id=t.parceiro_id
      left join public.centros_custo cc on cc.id=t.centro_custo_id
      where t.compra_id=c.id),'[]'::jsonb))
  from public.compras_codigos k join private.compras_revenda c on c.id=k.compra_id
  join public.clientes_fornecedores f on f.id=c.fornecedor
  left join public.clientes_fornecedores tr on tr.id=c.transportadora
  where k.codigo=p_codigo and private.tem_permissao('estoque') and private.tem_permissao('financeiro');
$$;
revoke all on function public.historico_compras(),public.detalhar_compra(text) from public,anon,authenticated;
grant execute on function public.historico_compras(),public.detalhar_compra(text) to authenticated;
-- Se o Financeiro dividir posteriormente um boleto avulso, todas as novas
-- parcelas devem manter o vínculo original, inclusive no frete separado.
do $$
declare
  fonte text:=pg_get_functiondef('public.parcelar_titulo_financeiro(uuid,integer,date,numeric)'::regprocedure);
  campos text:='insert into public.financeiro(tipo,descricao,parceiro_id,categoria,';
  valores text:='values(titulo.tipo,titulo.descricao';
begin
  if strpos(fonte,campos)=0 or strpos(fonte,valores)=0 then
    raise exception 'Confira a função de parcelamento antes de aplicar a migração.';
  end if;
  execute replace(replace(fonte,campos,'insert into public.financeiro(compra_id,tipo,descricao,parceiro_id,categoria,'),
    valores,'values(titulo.compra_id,titulo.tipo,titulo.descricao');
end;
$$;
notify pgrst,'reload schema';
commit;
