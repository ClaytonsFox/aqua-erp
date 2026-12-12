begin;

create table private.pagamentos_cartao_confirmados (
  venda_id uuid primary key references public.vendas(id),
  valor numeric(14,2) not null check (valor>0),
  confirmado_por uuid not null references public.usuarios(id),
  confirmado_em timestamptz not null default now()
);

-- A conversão no caixa já exige a confirmação de que a maquininha aprovou.
create function private.registrar_cartao_pre_venda() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.pagamentos_cartao_confirmados(venda_id,valor,confirmado_por)
  select v.id,v.total,auth.uid() from public.vendas v
  where v.id=new.venda_id and v.adquirente_id is not null and v.status='pedido_confirmado'
  on conflict (venda_id) do nothing;
  return new;
end;
$$;
create trigger registrar_cartao_pre_venda after update of venda_id on public.pre_vendas
for each row when (new.status='convertida' and new.venda_id is distinct from old.venda_id)
execute function private.registrar_cartao_pre_venda();

insert into private.pagamentos_cartao_confirmados(venda_id,valor,confirmado_por,confirmado_em)
select v.id,v.total,v.criado_por,p.atualizada_em
from public.pre_vendas p join public.vendas v on v.id=p.venda_id
where p.status='convertida' and v.adquirente_id is not null and v.criado_por is not null and v.total>0;

create function public.confirmar_pagamento_cartao(p_venda uuid,p_total numeric) returns void
language plpgsql security definer set search_path='' as $$
declare venda public.vendas;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Acesso restrito ao Financeiro.'; end if;
  select * into venda from public.vendas where id=p_venda for update;
  if not found or venda.status<>'pedido_confirmado' or venda.adquirente_id is null
    or venda.total is distinct from p_total then raise exception 'Confira o status e o total da venda.'; end if;
  insert into private.pagamentos_cartao_confirmados(venda_id,valor,confirmado_por)
  values(venda.id,venda.total,auth.uid()) on conflict (venda_id) do nothing;
end;
$$;

create function public.pagamentos_cartao_das_vendas(p_vendas uuid[]) returns setof uuid
language sql stable security definer set search_path='' as $$
  select p.venda_id from private.pagamentos_cartao_confirmados p
  where private.tem_permissao('vendas') and p.venda_id=any(p_vendas);
$$;

alter function public.baixar_titulo_financeiro(uuid,date,numeric,numeric,numeric,numeric,text,uuid,numeric,uuid)
  set schema private;
revoke all on function private.baixar_titulo_financeiro(uuid,date,numeric,numeric,numeric,numeric,text,uuid,numeric,uuid)
  from public,anon,authenticated;
create function public.baixar_titulo_financeiro(
  p_titulo uuid,p_data date,p_principal numeric,p_juros numeric,p_multa numeric,
  p_desconto numeric,p_forma text,p_conta uuid,p_saldo_esperado numeric,p_operacao uuid
) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.tem_permissao('financeiro') then raise exception 'Acesso restrito ao Financeiro.'; end if;
  if exists(select from public.financeiro where id=p_titulo and venda_id is not null and adquirente_id is not null) then
    raise exception 'Baixe o repasse de cartão pela Conciliação Bancária.';
  end if;
  perform private.baixar_titulo_financeiro(p_titulo,p_data,p_principal,p_juros,p_multa,p_desconto,
    p_forma,p_conta,p_saldo_esperado,p_operacao);
end;
$$;
revoke all on function public.baixar_titulo_financeiro(uuid,date,numeric,numeric,numeric,numeric,text,uuid,numeric,uuid) from public,anon;
grant execute on function public.baixar_titulo_financeiro(uuid,date,numeric,numeric,numeric,numeric,text,uuid,numeric,uuid) to authenticated;

do $$
declare definicao text;
begin
  definicao := pg_get_functiondef('private.titulo_compativel(public.extratos_linhas,public.financeiro,integer,numeric)'::regprocedure);
  if strpos(definicao,'and not (titulo).conciliado')=0 then raise exception 'Regra de conciliação anterior não localizada.'; end if;
  execute replace(definicao,'and not (titulo).conciliado',
    'and not (titulo).conciliado and ((titulo).venda_id is null or (titulo).adquirente_id is null or (titulo).status = ''quitado'')');

  definicao := pg_get_functiondef('private.validar_revisao_venda(uuid)'::regprocedure);
  if strpos(definicao,'  if exists(select from public.pre_vendas')=0 then raise exception 'Regra de revisão anterior não localizada.'; end if;
  execute replace(definicao,'  if exists(select from public.pre_vendas',
    '  if exists(select from private.pagamentos_cartao_confirmados where venda_id=p_venda) then
    raise exception ''Esta venda já tem pagamento no cartão confirmado.'';
  end if;
  if exists(select from public.pre_vendas');
end;
$$;

create table private.conciliacao_repasse_cartao (
  extrato_id uuid not null references public.extratos_linhas(id),
  titulo_id uuid primary key references public.financeiro(id),
  baixa_id uuid not null unique references public.financeiro_baixas(id),
  conciliado_por uuid not null references public.usuarios(id),
  conciliado_em timestamptz not null default now()
);
create index conciliacao_repasse_extrato on private.conciliacao_repasse_cartao(extrato_id);

create function public.conciliar_repasses_cartao(p_extrato uuid,p_titulos uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare
  extrato public.extratos_linhas;
  titulo public.financeiro;
  baixa uuid;
  soma numeric := 0;
  quantidade integer := 0;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Acesso restrito ao Financeiro.'; end if;
  if coalesce(cardinality(p_titulos),0) not between 1 and 200 then raise exception 'Selecione de 1 a 200 repasses.'; end if;
  select * into extrato from public.extratos_linhas where id=p_extrato for update;
  if not found or extrato.valor<=0 or extrato.conciliado or extrato.financeiro_id is not null then
    raise exception 'Selecione um crédito bancário disponível.';
  end if;
  for titulo in select * from public.financeiro where id=any(p_titulos) order by id for update loop
    if titulo.status not in ('aberto','vencido') or titulo.tipo<>'receber' or titulo.valor_pago<>0 or titulo.conciliado
      or titulo.adquirente_id is null or titulo.conta_financeira_id is distinct from extrato.conta_financeira_id
      or not exists(select from private.pagamentos_cartao_confirmados p join public.vendas v on v.id=p.venda_id
        where p.venda_id=titulo.venda_id and v.status='pedido_confirmado') then
      raise exception 'Selecione repasses em aberto, da mesma conta e com pagamento no cartão confirmado.';
    end if;
    soma := soma+titulo.valor_original;
    quantidade := quantidade+1;
  end loop;
  if quantidade<>cardinality(p_titulos) or soma<>extrato.valor then
    raise exception 'A soma líquida dos repasses deve ser igual ao crédito no extrato.';
  end if;
  for titulo in select * from public.financeiro where id=any(p_titulos) order by id loop
    baixa := gen_random_uuid();
    perform private.baixar_titulo_financeiro(titulo.id,extrato.data_movimento,titulo.valor_original,0,0,0,
      'Repasse de cartão',extrato.conta_financeira_id,titulo.valor_original,baixa);
    insert into private.conciliacao_repasse_cartao(extrato_id,titulo_id,baixa_id,conciliado_por)
    values(extrato.id,titulo.id,baixa,auth.uid());
    update public.financeiro set conciliado=true where id=titulo.id;
  end loop;
  update public.extratos_linhas set conciliado=true where id=extrato.id;
  update public.contas_financeiras set saldo_atual=saldo_atual+extrato.valor,atualizado_em=now()
  where id=extrato.conta_financeira_id;
end;
$$;

create function public.desfazer_repasses_cartao(p_extrato uuid,p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare extrato public.extratos_linhas; vinculo record;
begin
  if not private.tem_permissao('financeiro') then raise exception 'Acesso restrito ao Financeiro.'; end if;
  select * into extrato from public.extratos_linhas where id=p_extrato for update;
  if not found or not extrato.conciliado or not exists(
    select from private.conciliacao_repasse_cartao where extrato_id=p_extrato
  ) then raise exception 'Conciliação de repasses indisponível.'; end if;
  for vinculo in select * from private.conciliacao_repasse_cartao where extrato_id=p_extrato order by titulo_id loop
    update public.financeiro set conciliado=false where id=vinculo.titulo_id;
    perform public.estornar_baixa_financeira(vinculo.titulo_id,vinculo.baixa_id,
      (now() at time zone 'America/Sao_Paulo')::date,p_motivo);
    insert into public.conciliacoes_desfeitas(extrato_linha_id,financeiro_id,conta_financeira_id,valor,motivo,desfeito_por)
    select p_extrato,vinculo.titulo_id,extrato.conta_financeira_id,b.principal,btrim(p_motivo),auth.uid()
    from public.financeiro_baixas b where b.id=vinculo.baixa_id;
  end loop;
  delete from private.conciliacao_repasse_cartao where extrato_id=p_extrato;
  update public.extratos_linhas set conciliado=false where id=p_extrato;
  update public.contas_financeiras set saldo_atual=saldo_atual-extrato.valor,atualizado_em=now()
  where id=extrato.conta_financeira_id;
end;
$$;

create function public.listar_repasses_cartao(p_conta uuid,p_inicio date,p_fim date)
returns table(id uuid,venda_id uuid,numero bigint,competencia date,vencimento date,condicao text,
  adquirente text,bandeira text,banco text,parcela text,bruto numeric,taxa numeric,liquido numeric,
  total_venda numeric,pagamento_confirmado boolean,conciliado boolean,status text,extrato_id uuid)
language sql stable security definer set search_path='' as $$
  select f.id,v.id,v.numero::bigint,f.competencia,f.vencimento,v.condicao_pagamento,a.nome,
    case when a.nome ilike '%AMEX%' then 'Amex' when a.nome ilike '%ELO%' then 'Elo'
      when a.nome ilike '%VISA%MASTER%' then 'Visa e Master' when a.nome ilike '%VISA%' then 'Visa'
      when a.nome ilike '%MASTER%' then 'Mastercard' else 'Não informada' end,
    coalesce(c.banco,c.nome),f.numero_parcela,coalesce(f.valor_bruto,f.valor_original),f.valor_taxa,f.valor_original,
    v.total,p.venda_id is not null,f.conciliado,f.status::text,r.extrato_id
  from public.financeiro f join public.vendas v on v.id=f.venda_id
  join public.adquirentes_cartoes a on a.id=f.adquirente_id
  join public.contas_financeiras c on c.id=f.conta_financeira_id
  left join private.pagamentos_cartao_confirmados p on p.venda_id=v.id
  left join private.conciliacao_repasse_cartao r on r.titulo_id=f.id
  where private.tem_permissao('financeiro') and f.tipo='receber' and f.status<>'cancelado'
    and (p_conta is null or f.conta_financeira_id=p_conta) and f.vencimento between p_inicio and p_fim
  order by f.vencimento,v.numero,f.id;
$$;

revoke all on function public.confirmar_pagamento_cartao(uuid,numeric), public.pagamentos_cartao_das_vendas(uuid[]),
  public.conciliar_repasses_cartao(uuid,uuid[]),public.desfazer_repasses_cartao(uuid,text),
  public.listar_repasses_cartao(uuid,date,date) from public,anon,authenticated;
grant execute on function public.confirmar_pagamento_cartao(uuid,numeric), public.pagamentos_cartao_das_vendas(uuid[]),
  public.conciliar_repasses_cartao(uuid,uuid[]),public.desfazer_repasses_cartao(uuid,text),
  public.listar_repasses_cartao(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
