begin;
set local lock_timeout='2s';

create table public.classificacoes_dre (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default ('dre_'||gen_random_uuid()::text),
  nome text not null check (length(btrim(nome)) between 1 and 120),
  grupo text not null check (grupo in ('impostos','producao','administrativo')),
  ativo boolean not null default true
);
create table public.centros_custo (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  nome text not null check (length(btrim(nome)) between 1 and 120),
  classificacao_dre_id uuid references public.classificacoes_dre(id),
  ativo boolean not null default true
);
create table public.formas_pagamento (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  nome text not null check (length(btrim(nome)) between 1 and 120),
  conta_financeira_id uuid references public.contas_financeiras(id),
  adquirente_id uuid references public.adquirentes_cartoes(id),
  ativo boolean not null default true,
  check (conta_financeira_id is null or adquirente_id is null)
);
create unique index centros_custo_nome on public.centros_custo (lower(btrim(nome)));
create unique index classificacoes_dre_nome on public.classificacoes_dre (lower(btrim(nome)));
create unique index formas_pagamento_nome on public.formas_pagamento (lower(btrim(nome)));

insert into public.classificacoes_dre(codigo,nome,grupo) values
  ('impostos','Impostos e deduções','impostos'),('producao','Custos de produção','producao'),
  ('administrativo','Despesas administrativas','administrativo');
insert into public.centros_custo(codigo,nome)
select c,c from unnest(array['Produção de Alevinos','Engorda/Ração','Manutenção de Tanques','Administrativo','Impostos','Folha de Pagamento']) c;
insert into public.formas_pagamento(codigo,nome)
select f,f from unnest(array['PIX','Dinheiro','Transferência','Boleto','Cartão','Outros']) f;

do $$
declare tabela text;
begin
  foreach tabela in array array['classificacoes_dre','centros_custo','formas_pagamento'] loop
    execute format('alter table public.%I enable row level security',tabela);
    execute format('revoke all on public.%I from public,anon,authenticated',tabela);
    execute format('grant select,insert,update on public.%I to authenticated',tabela);
    execute format('create policy catalogo_leitura on public.%I for select to authenticated using ((select private.tem_permissao(''financeiro'')))',tabela);
    execute format('create policy catalogo_insert on public.%I for insert to authenticated with check ((select private.tem_permissao(''administracao'')))',tabela);
    execute format('create policy catalogo_update on public.%I for update to authenticated using ((select private.tem_permissao(''administracao''))) with check ((select private.tem_permissao(''administracao'')))',tabela);
  end loop;
end;
$$;

create policy adquirentes_admin_insert on public.adquirentes_cartoes as restrictive for insert to authenticated
  with check ((select private.tem_permissao('administracao')));
create policy adquirentes_admin_update on public.adquirentes_cartoes as restrictive for update to authenticated
  using ((select private.tem_permissao('administracao'))) with check ((select private.tem_permissao('administracao')));
create policy adquirentes_admin_delete on public.adquirentes_cartoes as restrictive for delete to authenticated
  using ((select private.tem_permissao('administracao')));

alter table public.financeiro
  add column centro_custo_id uuid references public.centros_custo(id),
  add column classificacao_dre_id uuid references public.classificacoes_dre(id);
alter table public.financeiro_baixas add column forma_pagamento_id uuid references public.formas_pagamento(id);

create function private.vincular_classificacao_financeira()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  centro public.centros_custo;
  classe public.classificacoes_dre;
begin
  if tg_op='INSERT' or new.centro_custo is distinct from old.centro_custo then
    select * into centro from public.centros_custo c where c.codigo=new.centro_custo;
    if found and not centro.ativo then raise exception 'O centro de custo está inativo.'; end if;
    new.centro_custo_id := centro.id;
  end if;
  if new.tipo<>'pagar' then
    new.classificacao_dre_id := null;
  elsif new.grupo_dre is not null then
    -- Uma baixa posterior preserva o vínculo e o grupo já escriturado.
    if tg_op='UPDATE' and new.grupo_dre is not distinct from old.grupo_dre and old.classificacao_dre_id is not null then
      return new;
    end if;
    select * into classe from public.classificacoes_dre c where c.codigo=
      case when left(new.grupo_dre,5)='@dre:' then substr(new.grupo_dre,6) else new.grupo_dre end;
    if not found or not classe.ativo then
      if new.grupo_dre in ('impostos','producao','administrativo') then
        new.classificacao_dre_id := null;
        return new;
      end if;
      raise exception 'Selecione uma classificação ativa na DRE.';
    end if;
    new.classificacao_dre_id := classe.id;
    new.grupo_dre := classe.grupo;
  else
    new.classificacao_dre_id := null;
  end if;
  return new;
end;
$$;
revoke all on function private.vincular_classificacao_financeira() from public,anon,authenticated;
create trigger vincular_classificacao_financeira before insert or update of centro_custo,grupo_dre,tipo on public.financeiro
  for each row execute function private.vincular_classificacao_financeira();

create function private.vincular_forma_baixa()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  forma public.formas_pagamento;
  conta uuid;
  operadora uuid;
begin
  select * into forma from public.formas_pagamento f where f.codigo=new.forma_pagamento;
  if not found then return new; end if;
  if not forma.ativo then raise exception 'A forma de pagamento está inativa.'; end if;
  select t.adquirente_id into operadora from public.financeiro t where t.id=new.financeiro_id;
  if forma.adquirente_id is not null then
    select a.conta_financeira_id into conta from public.adquirentes_cartoes a where a.id=forma.adquirente_id and a.ativo;
    if not found or operadora is distinct from forma.adquirente_id then
      raise exception 'A forma de pagamento exige um título vinculado à adquirente configurada.';
    end if;
  else
    conta := forma.conta_financeira_id;
  end if;
  if conta is not null and (new.conta_financeira_id is distinct from conta
    or not exists (select 1 from public.contas_financeiras c where c.id=conta and c.ativo)) then
    raise exception 'Selecione a conta ativa vinculada à forma de pagamento.';
  end if;
  new.forma_pagamento_id := forma.id;
  return new;
end;
$$;
revoke all on function private.vincular_forma_baixa() from public,anon,authenticated;
create trigger vincular_forma_baixa before insert on public.financeiro_baixas
  for each row execute function private.vincular_forma_baixa();

-- O lançamento à vista compara também a classificação escolhida na repetição da mesma operação.
do $$
declare
  definicao text;
  anterior text := 't.grupo_dre is not distinct from p_grupo';
begin
  select pg_get_functiondef('public.registrar_lancamento_caixa(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,numeric,text)'::regprocedure)
    into definicao;
  if strpos(definicao,anterior)=0 then raise exception 'A rotina de caixa precisa ser conferida antes da migração.'; end if;
  execute replace(definicao,anterior,$expr$(
    t.grupo_dre is not distinct from p_grupo or (
      left(p_grupo,5)='@dre:' and t.classificacao_dre_id =
        (select d.id from public.classificacoes_dre d where d.codigo=substr(p_grupo,6))
    )
  )$expr$);
end;
$$;

do $$
declare
  definicao text;
  anterior text := $expr$coalesce(nullif(t.centro_custo, ''), 'Sem centro de custo') as centro,$expr$;
begin
  select pg_get_functiondef('public.dados_relatorios_financeiros(date,date,uuid)'::regprocedure) into definicao;
  if strpos(definicao,anterior)=0 then raise exception 'Confira a consulta de relatórios financeiros.'; end if;
  execute replace(definicao,anterior,$expr$
    coalesce((select c.nome from public.centros_custo c where c.id=t.centro_custo_id),
      nullif(t.centro_custo,''),'Sem centro de custo') as centro,
    (select d.nome from public.classificacoes_dre d where d.id=t.classificacao_dre_id) as classificacao,
  $expr$);
end;
$$;

notify pgrst, 'reload schema';
commit;
