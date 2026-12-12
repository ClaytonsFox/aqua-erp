begin;
set local lock_timeout='2s';

create table public.categorias_financeiras (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  nome text not null check (length(btrim(nome)) between 1 and 120),
  ativo boolean not null default true
);
create unique index categorias_financeiras_nome on public.categorias_financeiras (lower(btrim(nome)));

insert into public.categorias_financeiras(codigo,nome)
select categoria,categoria from unnest(array[
  'Vendas','Energia Copel','Contabilidade','Internet','Ração','Alevinos',
  'Manutenção de Tanques','Impostos','Folha de Pagamento','Tarifa bancária','IOF','Outros'
]) categoria;
insert into public.categorias_financeiras(codigo,nome)
select distinct btrim(categoria),btrim(categoria)
from public.financeiro
where length(btrim(categoria)) between 1 and 120
on conflict do nothing;

alter table public.categorias_financeiras enable row level security;
revoke all on public.categorias_financeiras from public,anon,authenticated;
grant select,insert,update on public.categorias_financeiras to authenticated;
create policy categorias_leitura on public.categorias_financeiras for select to authenticated
  using ((select private.tem_permissao('financeiro')));
create policy categorias_insert on public.categorias_financeiras for insert to authenticated
  with check ((select private.tem_permissao('administracao')));
create policy categorias_update on public.categorias_financeiras for update to authenticated
  using ((select private.tem_permissao('administracao'))) with check ((select private.tem_permissao('administracao')));

alter table public.financeiro add column categoria_id uuid references public.categorias_financeiras(id);

create function private.vincular_categoria_financeira()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  select c.id into new.categoria_id from public.categorias_financeiras c where c.codigo=new.categoria;
  return new;
end;
$$;
revoke all on function private.vincular_categoria_financeira() from public,anon,authenticated;
create trigger vincular_categoria_financeira before insert or update of categoria,categoria_id on public.financeiro
  for each row execute function private.vincular_categoria_financeira();

do $$
declare
  definicao text;
  anterior text := $expr$coalesce(nullif(t.categoria, ''), 'Sem categoria') as categoria,$expr$;
begin
  select pg_get_functiondef('public.dados_relatorios_financeiros(date,date,uuid)'::regprocedure) into definicao;
  if strpos(definicao,anterior)=0 then raise exception 'Confira a consulta de relatórios financeiros.'; end if;
  execute replace(definicao,anterior,$expr$
    coalesce((select c.nome from public.categorias_financeiras c where c.id=t.categoria_id or c.codigo=t.categoria
      order by (c.id=t.categoria_id) desc nulls last limit 1),nullif(t.categoria,''),'Sem categoria') as categoria,
  $expr$);
end;
$$;

notify pgrst, 'reload schema';
commit;
