begin;
create function private.identidade_operacional() returns uuid
language sql stable security definer set search_path='' as $$
 select auth.uid()
$$;
revoke all on function private.identidade_operacional() from public,anon,authenticated;
grant execute on function private.identidade_operacional() to aqua_operacao;

-- O Supabase restringe o esquema auth. Apenas o identificador da sessão é necessário.
do $$declare r record;
begin
 for r in select p.oid,pg_get_functiondef(p.oid) def from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('private','public') and p.proowner='aqua_operacao'::regrole
 and p.prosecdef and lower(p.prosrc) like '%auth.uid()%' loop
  execute regexp_replace(r.def,'auth[.]uid[(][)]','private.identidade_operacional()','gi');
  if (select proowner from pg_proc where oid=r.oid)<>'aqua_operacao'::regrole then
   raise exception 'Proprietário da função alterado';
  end if;
 end loop;
end$$;
commit;
select count(*) as dependencias_diretas from pg_proc where proowner='aqua_operacao'::regrole and lower(prosrc) like '%auth.uid()%';
