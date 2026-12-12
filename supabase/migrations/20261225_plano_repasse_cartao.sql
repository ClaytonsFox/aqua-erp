begin;
set local lock_timeout = '2s';

alter table public.adquirentes_cartoes
  add column parcelas_exclusivas integer check (parcelas_exclusivas between 2 and 12),
  add column repasse_unico boolean not null default false;

create function private.aplicar_plano_repasse_cartao()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  parcelas_plano integer;
  repasse_integral boolean;
begin
  if new.adquirente_id is null or new.status='cancelada' then return new; end if;
  select a.parcelas_exclusivas,a.repasse_unico into parcelas_plano,repasse_integral
  from public.adquirentes_cartoes a where a.id=new.adquirente_id;
  if parcelas_plano is not null and (
    new.condicao_pagamento is distinct from 'cartao_credito_parcelado' or new.parcelas is distinct from parcelas_plano
  ) then
    raise exception 'Escolha crédito parcelado em %x para usar este plano de cartão.', parcelas_plano;
  end if;
  if repasse_integral and new.condicao_pagamento='cartao_credito_parcelado' then
    new.antecipar_cartao := true;
  end if;
  return new;
end;
$$;
revoke all on function private.aplicar_plano_repasse_cartao() from public,anon,authenticated;
create trigger aplicar_plano_repasse_cartao
  before insert or update of adquirente_id,condicao_pagamento,parcelas,antecipar_cartao,status on public.vendas
  for each row execute function private.aplicar_plano_repasse_cartao();

notify pgrst, 'reload schema';
commit;
