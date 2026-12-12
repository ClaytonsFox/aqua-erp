import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const base=readFileSync('.homologacao/cloud.sql','utf8').replaceAll('\r','');
assert.doesNotMatch(base,/^(COPY |INSERT INTO |SELECT pg_catalog.setval)|[\w.-]+@[\w.-]+/im);
const lines=base.split('\n');
const ddl=lines.filter(l=>! /^(\\|SET |SELECT pg_catalog.set_config|--|ALTER DEFAULT |GRANT |REVOKE ALL )/.test(l)).join('\n').replace(/\n{3,}/g,'\n');
const grants=lines.filter(l=>/^GRANT /.test(l)&&/ TO (authenticated|service_role);$/.test(l)).map(l=>l.replace('GRANT ALL ON TABLE','GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE')).join('\n');
const sql=`begin;
do $$begin if exists(select from pg_tables where schemaname in ('public','private')) or exists(select from auth.users) or exists(select from pg_proc where pronamespace='public'::regnamespace and proname<>'rls_auto_enable') then raise exception 'Somente em homologacao vazia';end if;end$$;
create schema private;
create extension if not exists btree_gist schema extensions;
create extension if not exists pgcrypto schema extensions;
set local check_function_bodies=false;
set local search_path=pg_catalog,extensions,public;
${ddl}
create trigger auth_usuario_criado after insert on auth.users for each row execute function public.criar_perfil_usuario();
revoke all on all tables in schema public,private from public,anon,authenticated;
revoke all on all sequences in schema public,private from public,anon,authenticated;
do $permissoes$ declare f record; begin
 for f in select oid::regprocedure as assinatura from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace) and proname<>'rls_auto_enable' loop
 execute format('revoke all on function %s from public,anon,authenticated',f.assinatura);
 end loop;
end $permissoes$;
grant usage on schema private to authenticated,service_role;
${grants}
insert into private.contador_compras(chave,ultimo) values(true,0);
insert into public.empresa(razao_social) values ('AquaERP - HOMOLOGACAO');
do $$begin
 if (select count(*) from pg_tables where schemaname in ('public','private'))<>55
 or (select count(*) from pg_policies where schemaname in ('public','private'))<>123
 or exists(select from pg_tables where schemaname='public' and not rowsecurity)
 then raise exception 'Estrutura incompleta'; end if;
end$$;
notify pgrst,'reload schema';
commit;
select 'AQUA_HML_OK' as resultado, count(*) as tabelas from pg_tables where schemaname in ('public','private');`;
writeFileSync('.homologacao/instalar.txt',sql);

