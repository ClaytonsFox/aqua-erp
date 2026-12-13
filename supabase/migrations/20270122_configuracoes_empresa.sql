begin;
set local lock_timeout='5s';
do $$begin
 if not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 or not exists(select from private.gestores_saas) then raise exception 'Requer a homologação da fase 6'; end if;
end$$;

alter table public.configuracoes_empresa
 add column desconto_maximo numeric(5,2) not null default 100 check(desconto_maximo between 0 and 100),
 add column bloquear_inadimplente boolean not null default false,
 add column autorizar_negativo boolean not null default true,
 add column alertar_estoque boolean not null default true,
 add column formato_venda text not null default 'bobina' check(formato_venda in ('bobina','a4')),
 add column formato_baixa text not null default 'bobina' check(formato_baixa in ('bobina','a4')),
 add column rodape text not null default '' check(length(rodape)<=180),
 add column cor text not null default '#087f6a' check(cor ~ '^#[a-fA-F0-9]{6}$'),
 add column logo text check(octet_length(logo)<=280000 and logo ~ '^data:image/(png|jpeg);base64,[a-zA-Z0-9+/]+=*$'),
 add column revisao uuid not null default gen_random_uuid();
grant update(desconto_maximo,bloquear_inadimplente,autorizar_negativo,alertar_estoque,
 formato_venda,formato_baixa,rodape,cor,logo) on public.configuracoes_empresa to authenticated;

create table private.historico_configuracoes(
 id bigint generated always as identity primary key,
 empresa_id uuid not null references public.empresas,
 usuario_id uuid not null, instante timestamptz not null default now(),
 anterior jsonb not null, atual jsonb not null, mudou_logo boolean not null
);
alter table private.historico_configuracoes enable row level security;
revoke all on private.historico_configuracoes from public,anon,authenticated,aqua_operacao;
create function private.registrar_parametros() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.empresa_id is distinct from private.empresa_atual() or private.perfil_empresa(new.empresa_id) is distinct from 'administrador'
 then raise exception 'Acesso restrito à administração desta empresa'; end if;
 new.revisao:=gen_random_uuid();
 insert into private.historico_configuracoes(empresa_id,usuario_id,anterior,atual,mudou_logo)
 values(new.empresa_id,auth.uid(),to_jsonb(old)-'logo',to_jsonb(new)-'logo',old.logo is distinct from new.logo);
 return new;
end$$;
create trigger registrar_parametros before update on public.configuracoes_empresa
 for each row execute function private.registrar_parametros();

-- Consultas privilegiadas sempre limitadas à empresa da sessão, inclusive o financeiro.
create function private.aplicar_regras_comerciais() returns trigger language plpgsql security definer set search_path='' as $$
declare eid uuid:=private.empresa_atual(); cfg record;
begin
 if eid is null or new.empresa_id is distinct from eid then raise exception 'Confira a empresa selecionada'; end if;
 select desconto_maximo,autorizar_negativo,bloquear_inadimplente into strict cfg
 from public.configuracoes_empresa where empresa_id=eid;
 if tg_table_name='itens_venda' then
  if new.desconto>round(new.preco_unitario*new.quantidade,2)*cfg.desconto_maximo/100 then
   raise exception 'O desconto manual excede o limite de % por cento por item.',cfg.desconto_maximo;
  end if;
  return new;
 end if;
 if new.permitir_estoque_negativo and not cfg.autorizar_negativo and
   (tg_op='INSERT' or not old.permitir_estoque_negativo or new.status='pedido_confirmado') then
  raise exception 'A empresa não permite autorizar vendas com estoque negativo.';
 end if;
 if new.status='pedido_confirmado' then
  if exists(select from public.itens_venda i where i.empresa_id=eid and i.venda_id=new.id
   and i.desconto>round(i.preco_unitario*i.quantidade,2)*cfg.desconto_maximo/100) then
    raise exception 'Revise os descontos antes de confirmar o pedido.'; end if;
  if cfg.bloquear_inadimplente and exists(select from public.financeiro f
    where f.empresa_id=eid and f.parceiro_id=new.cliente_id and f.tipo='receber'
    and f.adquirente_id is null and f.status not in ('cancelado','quitado')
    and f.valor_original>f.valor_pago and f.vencimento<(now() at time zone 'America/Sao_Paulo')::date) then
   raise exception 'Cliente com título vencido em aberto. Regularize a pendência antes de confirmar.';
  end if;
 end if;
 return new;
end$$;
revoke all on function private.registrar_parametros(),private.aplicar_regras_comerciais() from public,anon,authenticated,aqua_operacao;
create trigger regra_item_empresa before insert or update of desconto,quantidade,preco_unitario on public.itens_venda
 for each row execute function private.aplicar_regras_comerciais();
create trigger regra_venda_empresa before insert or update of status,permitir_estoque_negativo,cliente_id on public.vendas
 for each row when (new.status='pedido_confirmado' or new.permitir_estoque_negativo)
 execute function private.aplicar_regras_comerciais();
notify pgrst,'reload schema';
commit;
select count(*) as empresas_configuradas from public.configuracoes_empresa;
