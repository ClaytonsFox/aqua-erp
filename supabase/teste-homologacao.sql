-- Apenas leitura. Conferir o projeto AquaERP-Homologacao no painel antes de executar.
begin read only;
select (select count(*) from pg_tables where schemaname in ('public','private')) as tabelas,
       (select count(*) from pg_tables where schemaname='public' and rowsecurity) as protegidas,
       (select count(*) from pg_policies where schemaname in ('public','private')) as politicas,
       (select count(*) from auth.users) as logins,
       (select count(*) from public.usuarios) as perfis,
       (select count(*) from public.financeiro) as titulos;
commit;
