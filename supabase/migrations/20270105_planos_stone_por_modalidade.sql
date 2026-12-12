begin;

alter table public.adquirentes_cartoes
  add column modalidade text check (modalidade in ('cartao_credito_vencimento','cartao_credito_parcelado','cartao_debito')),
  add column taxa_credito_7_a_12 numeric(7,4) check (taxa_credito_7_a_12 between 0 and 100),
  add column exibir_em_vendas boolean not null default true,
  alter column prazo_recebimento_dias drop not null;

with base as (
  select conta_financeira_id,prazo_recebimento_dias from public.adquirentes_cartoes
  where nome like 'Stone%Visa 3x' and repasse_unico
)
insert into public.adquirentes_cartoes(nome,modalidade,taxa_debito,taxa_credito_avista,
  taxa_credito_parcelado,taxa_credito_7_a_12,prazo_recebimento_dias,conta_financeira_id)
select plano.nome,plano.modalidade,plano.debito,plano.avista,plano.parcelado,plano.faixa,
  case when plano.modalidade<>'cartao_debito' then base.prazo_recebimento_dias end,base.conta_financeira_id
from base cross join (values
  ('Stone VISA e MASTER - Vencimento','cartao_credito_vencimento',0,2.30,0,null),
  ('Stone ELO - Vencimento','cartao_credito_vencimento',0,2.60,0,null),
  ('Stone AMEX - Vencimento','cartao_credito_vencimento',0,4.29,0,null),
  ('Stone VISA e MASTER - Parcelado','cartao_credito_parcelado',0,0,2.65,4.00),
  ('Stone ELO - Parcelado','cartao_credito_parcelado',0,0,3.25,4.00),
  ('Stone AMEX - Parcelado','cartao_credito_parcelado',0,0,4.99,5.99),
  ('Stone VISA e MASTER - Vencimento (débito)','cartao_debito',1.12,0,0,null),
  ('Stone ELO - Vencimento (débito)','cartao_debito',1.50,0,0,null)
) plano(nome,modalidade,debito,avista,parcelado,faixa);

update public.adquirentes_cartoes set exibir_em_vendas=false
where nome like 'Stone%Visa 3x' or nome='Stone - Visa 3x (repasse parcelado)';

drop function public.adquirentes_para_venda();
create function public.adquirentes_para_venda()
returns table (id uuid,nome text,modalidade text,prazo_recebimento_dias integer)
language sql stable security definer set search_path='' as $$
  select a.id,a.nome,a.modalidade,a.prazo_recebimento_dias
  from public.adquirentes_cartoes a join public.contas_financeiras c on c.id=a.conta_financeira_id
  where (select private.tem_permissao('vendas')) and a.ativo and c.ativo and a.exibir_em_vendas
  order by a.nome;
$$;
revoke all on function public.adquirentes_para_venda() from public,anon;
grant execute on function public.adquirentes_para_venda() to authenticated;

create function private.validar_modalidade_cartao() returns trigger
language plpgsql security definer set search_path='' as $$
declare plano public.adquirentes_cartoes;
begin
  if new.status='cancelada' then return new; end if;
  if new.condicao_pagamento in ('cartao_alimentacao','cartao_refeicao') then
    raise exception 'Esta condição de pagamento está indisponível para novas vendas.';
  end if;
  if new.adquirente_id is null then return new; end if;
  select * into plano from public.adquirentes_cartoes where id=new.adquirente_id;
  if plano.modalidade is not null and plano.modalidade<>new.condicao_pagamento then
    raise exception 'Selecione um plano compatível com a condição de pagamento.';
  end if;
  if new.status='pedido_confirmado' and plano.prazo_recebimento_dias is null then
    raise exception 'Configure o prazo de repasse desta adquirente antes de confirmar a venda.';
  end if;
  return new;
end;
$$;
create trigger validar_modalidade_cartao before insert or update of adquirente_id,condicao_pagamento,status on public.vendas
for each row execute function private.validar_modalidade_cartao();

do $$
declare
  definicao text := pg_get_functiondef('public.processar_status_venda()'::regprocedure);
  trecho text := 'when ''cartao_credito_parcelado'' then adquirente.taxa_credito_parcelado';
begin
  if strpos(definicao,trecho)=0 then raise exception 'Não foi localizada a regra de taxa de crédito parcelado.'; end if;
  execute replace(definicao,trecho,
    'when ''cartao_credito_parcelado'' then case when new.parcelas>=7
      then coalesce(adquirente.taxa_credito_7_a_12,adquirente.taxa_credito_parcelado)
      else adquirente.taxa_credito_parcelado end');
end;
$$;
notify pgrst,'reload schema';
commit;
