begin;

create table public.auditoria_financeira (
  id bigint generated always as identity primary key,
  ocorrido_em timestamptz not null default clock_timestamp(),
  tabela text not null check (tabela in ('financeiro','financeiro_baixas','transferencias_financeiras')),
  operacao text not null check (operacao in ('INSERT','UPDATE','DELETE')),
  registro_id uuid not null,
  usuario_id uuid,
  usuario_nome text,
  origem text not null,
  anterior jsonb,
  posterior jsonb,
  check ((operacao = 'INSERT') = (anterior is null)),
  check ((operacao = 'DELETE') = (posterior is null))
);

create index auditoria_financeira_registro_idx on public.auditoria_financeira(tabela, registro_id, id desc);
create index auditoria_financeira_usuario_idx on public.auditoria_financeira(usuario_id, id desc);
alter table public.auditoria_financeira enable row level security;
revoke all on public.auditoria_financeira from public, anon, authenticated, service_role;
revoke all on sequence public.auditoria_financeira_id_seq from public, anon, authenticated, service_role;
grant select on public.auditoria_financeira to authenticated;
create policy auditoria_financeira_admin_leitura on public.auditoria_financeira
  for select to authenticated using ((select private.tem_permissao('administracao')));

create function private.registrar_auditoria_financeira()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  autor uuid := auth.uid();
  nome text;
  antes jsonb;
  depois jsonb;
  origem text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', session_user);
begin
  if tg_op <> 'INSERT' then antes := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then depois := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (antes - 'atualizado_em') = (depois - 'atualizado_em') then return null; end if;
  select u.nome into nome from public.usuarios u where u.id = autor;
  insert into public.auditoria_financeira(tabela,operacao,registro_id,usuario_id,usuario_nome,origem,anterior,posterior)
    values (tg_table_name,tg_op,coalesce(depois->>'id',antes->>'id')::uuid,autor,nome,origem,antes,depois);
  return null;
end;
$$;

revoke all on function private.registrar_auditoria_financeira() from public, anon, authenticated, service_role;

create trigger auditar_titulo_financeiro after insert or update or delete on public.financeiro
for each row execute function private.registrar_auditoria_financeira();

create trigger auditar_baixa_financeira after insert or update or delete on public.financeiro_baixas
for each row execute function private.registrar_auditoria_financeira();

create trigger auditar_transferencia_financeira after insert or update or delete on public.transferencias_financeiras
for each row execute function private.registrar_auditoria_financeira();

notify pgrst, 'reload schema';
commit;
