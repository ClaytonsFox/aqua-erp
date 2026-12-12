begin;
set local lock_timeout = '2s';

create table private.expedicao_servicos (
  usuario_id uuid primary key references public.usuarios(id) on delete cascade
);
revoke all on private.expedicao_servicos from public, anon, authenticated;

create function private.acesso_servico_expedicao()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.expedicao_servicos s
    join public.usuarios u on u.id = s.usuario_id
    where s.usuario_id = auth.uid() and u.status = 'inativo'
      and u.nivel_acesso = 'basico' and cardinality(u.areas_acesso) = 0
  );
$$;
revoke all on function private.acesso_servico_expedicao() from public, anon, authenticated;

create or replace function public.tomar_ordem_expedicao()
returns public.expedicao_fila language plpgsql security definer set search_path = '' as $$
declare ordem public.expedicao_fila;
begin
  if not private.acesso_servico_expedicao() then raise exception 'Acesso de expedição necessário.'; end if;
  -- Um bloqueio pendente exige conferência antes de qualquer reenvio.
  perform pg_catalog.pg_advisory_xact_lock(20261219, 1);
  if exists (select 1 from public.expedicao_fila where tomada_em is not null and enviada_em is null) then
    return null;
  end if;
  update public.expedicao_fila set tomada_por = auth.uid(), tomada_em = clock_timestamp(), tentativa_id = gen_random_uuid()
  where id = (select id from public.expedicao_fila where enviada_em is null order by id limit 1)
  returning * into ordem;
  return ordem;
end;
$$;
create or replace function public.confirmar_envio_expedicao(p_id bigint, p_tentativa uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.acesso_servico_expedicao() then raise exception 'Acesso de expedição necessário.'; end if;
  update public.expedicao_fila set enviada_em = coalesce(enviada_em, clock_timestamp())
  where id = p_id and tomada_por = auth.uid() and tentativa_id = p_tentativa and tomada_em is not null;
  if not found then raise exception 'Ordem não atribuída a esta sessão.'; end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
