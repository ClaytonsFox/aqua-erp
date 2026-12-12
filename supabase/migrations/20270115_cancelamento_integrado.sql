begin;

create table private.cancelamentos_venda (
  venda_id uuid primary key references public.vendas(id),
  motivo text not null check (length(btrim(motivo)) between 1 and 500),
  operacao text not null check (operacao in ('cancelamento','devolucao','revisao')),
  protocolo_cartao text check (length(btrim(protocolo_cartao)) between 1 and 120),
  registrado_por uuid not null default auth.uid(),
  registrado_em timestamptz not null default now()
);
revoke all on private.cancelamentos_venda from public, anon, authenticated;

create function private.proteger_cancelamento() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.status = 'cancelada' and new.status is distinct from old.status then
    raise exception 'Venda cancelada. Registre um novo pedido.';
  end if;
  if old.status <> 'pedido_confirmado' or new.status is not distinct from old.status then return new; end if;
  if new.status is distinct from 'cancelada' then raise exception 'Use o cancelamento da venda.'; end if;

  perform 1 from public.financeiro where venda_id=old.id order by id for update;
  if exists(select from public.financeiro f where f.venda_id=old.id and
    (f.conciliado or exists(select from private.conciliacao_repasse_cartao where titulo_id=f.id)
    or exists(select from public.extratos_linhas where financeiro_id=f.id))) then
    raise exception 'Há conciliação bancária. Confira o extrato no Financeiro antes de cancelar. Não desfaça um crédito real para simular um reembolso.';
  end if;
  if exists(select from public.financeiro f where f.venda_id=old.id and
    (f.valor_pago<>0 or f.status not in ('aberto','vencido','cancelado')
    or exists(select from public.financeiro_baixas where financeiro_id=f.id and data_estorno is null))) then
    raise exception 'Há recebimento ativo. Confira o reembolso e o estorno da baixa no Financeiro antes de cancelar.';
  end if;
  if exists(select from private.pagamentos_cartao_confirmados where venda_id=old.id)
     and not exists(select from private.cancelamentos_venda where venda_id=old.id and protocolo_cartao is not null) then
    raise exception 'Informe o protocolo do estorno da operadora.';
  end if;
  if not exists(select from private.cancelamentos_venda where venda_id=old.id) then
    raise exception 'Informe o motivo do cancelamento pelo histórico de vendas.';
  end if;
  return new;
end;
$$;
revoke all on function private.proteger_cancelamento() from public,anon,authenticated;
create trigger proteger_cancelamento before update of status on public.vendas
for each row execute function private.proteger_cancelamento();

create function public.cancelar_venda_integral(p_venda uuid,p_total numeric,p_motivo text,p_devolucao boolean,p_protocolo text)
returns void language plpgsql security definer set search_path='' as $$
declare v public.vendas; cartao boolean;
begin
  if not private.tem_permissao('vendas') then raise exception 'Acesso restrito a Vendas.'; end if;
  select * into v from public.vendas where id=p_venda for update;
  if not found or v.status<>'pedido_confirmado' or v.total is distinct from p_total then
    raise exception 'Venda alterada ou cancelada. Atualize o histórico.';
  end if;
  if nullif(btrim(p_motivo),'') is null or length(btrim(p_motivo))>500 then
    raise exception 'Informe o motivo com até 500 caracteres.';
  end if;
  select exists(select from private.pagamentos_cartao_confirmados where venda_id=v.id) into cartao;
  if cartao and not private.tem_permissao('financeiro') then raise exception 'O estorno do cartão exige acesso ao Financeiro.'; end if;
  if not cartao and nullif(btrim(p_protocolo),'') is not null then raise exception 'Confira a situação do cartão.'; end if;
  insert into private.cancelamentos_venda(venda_id,motivo,operacao,protocolo_cartao)
    values(v.id,btrim(p_motivo),case when p_devolucao then 'devolucao' else 'cancelamento' end,nullif(btrim(p_protocolo),''));
  update public.vendas set status='cancelada' where id=v.id;
end;
$$;
revoke all on function public.cancelar_venda_integral(uuid,numeric,text,boolean,text) from public,anon;
grant execute on function public.cancelar_venda_integral(uuid,numeric,text,boolean,text) to authenticated;

-- A revisão substitui a venda dentro da mesma transação.
do $migration$
declare
  fonte text:=pg_get_functiondef('public.revisar_venda_erp'::regproc);
  trecho text:='update public.vendas set status=''cancelada'' where id=p_venda;';
begin
  if strpos(fonte,trecho)=0 then raise exception 'Revisão incompatível.'; end if;
  execute replace(fonte,trecho,$sql$insert into private.cancelamentos_venda(venda_id,motivo,operacao)
    values(p_venda,'Substituição do pedido por revisão','revisao');
  $sql$||trecho);
end;
$migration$;

create or replace function public.pagamentos_cartao_das_vendas(p_vendas uuid[]) returns setof uuid
language sql stable security definer set search_path='' as $$
  select p.venda_id from private.pagamentos_cartao_confirmados p join public.vendas v on v.id=p.venda_id
  where private.tem_permissao('vendas') and p.venda_id=any(p_vendas) and v.status='pedido_confirmado';
$$;
notify pgrst,'reload schema';
commit;
