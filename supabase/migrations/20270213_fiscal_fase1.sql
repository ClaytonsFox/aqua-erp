begin;
-- btree_gist já é usado por 20261215_precos_progressivos.
set local search_path = public, extensions, pg_catalog;
set local lock_timeout = '5s';

create table public.fiscal_perfis (
  id uuid primary key default gen_random_uuid(),
  empresa_id smallint not null references public.empresa(id),
  estabelecimento text not null check (estabelecimento ~ '^[A-Z0-9_-]{1,40}$'),
  uf text check (uf ~ '^[A-Z]{2}$'),
  inscricao_estadual text,
  inscricao_municipal text,
  regime text,
  modalidade_ibs_cbs text,
  inicio date not null check (isfinite(inicio)),
  fim date check (isfinite(fim) and fim >= inicio),
  estado text not null default 'pendente' check (estado in ('pendente','validado')),
  fonte text,
  check (estado <> 'validado' or (uf is not null and
    nullif(trim(regime),'') is not null and nullif(trim(fonte),'') is not null)),
  exclude using gist (empresa_id with =, estabelecimento with =,
    daterange(inicio,fim,'[]') with &&) where (estado='validado')
);

create table public.fiscal_classificacoes (
  id uuid primary key default gen_random_uuid(),
  -- Referência conferida na gravação sem criar restrição à remoção de produto no ERP.
  produto_id uuid not null,
  ncm text check (ncm ~ '^[0-9]{8}$'),
  origem text check (origem ~ '^[0-9]$'),
  cest text check (cest ~ '^[0-9]{7}$'),
  gtin text check (gtin ~ '^([0-9]{8}|[0-9]{12,14})$'),
  inicio date not null check (isfinite(inicio)),
  fim date check (isfinite(fim) and fim >= inicio),
  estado text not null default 'pendente' check (estado in ('pendente','validado')),
  fonte text,
  check (estado <> 'validado' or (ncm is not null and origem is not null
    and nullif(trim(fonte),'') is not null)),
  exclude using gist (produto_id with =, daterange(inicio,fim,'[]') with &&)
    where (estado='validado')
);

create table public.fiscal_tributos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[A-Z0-9_-]{1,32}$'),
  nome text not null check (length(trim(nome)) between 1 and 150)
);

create table public.fiscal_regras (
  id uuid primary key default gen_random_uuid(),
  perfil_id uuid not null references public.fiscal_perfis(id),
  classificacao_id uuid not null references public.fiscal_classificacoes(id),
  tributo_id uuid not null references public.fiscal_tributos(id),
  operacao text not null check (operacao ~ '^[A-Z0-9_-]{1,64}$'),
  destinatario text not null check (destinatario ~ '^[A-Z0-9_-]{1,64}$'),
  uf_destino text not null check (uf_destino ~ '^[A-Z]{2}$'),
  condicao text not null check (condicao ~ '^[A-Z0-9_-]{1,64}$'),
  fundamento text,
  cfop text check (cfop ~ '^[0-9]{4}$'),
  cst text check (cst ~ '^[0-9]{2,3}$'),
  cclasstrib text check (cclasstrib ~ '^[0-9]{6}$'),
  fonte text,
  inicio date not null check (isfinite(inicio)),
  fim date check (isfinite(fim) and fim >= inicio),
  estado text not null default 'pendente' check (estado in ('pendente','aprovada')),
  check (estado <> 'aprovada' or (nullif(trim(fonte),'') is not null and
    nullif(trim(fundamento),'') is not null)),
  exclude using gist (perfil_id with =, classificacao_id with =, tributo_id with =,
    operacao with =, destinatario with =, uf_destino with =, condicao with =,
    daterange(inicio,fim,'[]') with &&) where (estado='aprovada')
);

create table public.fiscal_auditoria (
  sequencia bigint generated always as identity primary key,
  tabela text not null, versao uuid not null, autor uuid not null,
  instante timestamptz not null default clock_timestamp(),
  anterior jsonb, atual jsonb not null
);
alter table public.fiscal_auditoria enable row level security;
revoke all on public.fiscal_auditoria from public, anon, authenticated;
grant select on public.fiscal_auditoria to authenticated;
create policy fiscal_revisao on public.fiscal_auditoria for select to authenticated
  using ((select private.eh_administrador()));

-- Só o gatilho escreve a trilha. O autor vem da sessão, nunca do formulário.
create function private.fiscal_registrar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  antigo jsonb := case when tg_op='UPDATE' then to_jsonb(old) end;
  novo jsonb := to_jsonb(new);
  encerrando boolean := false;
begin
  if auth.uid() is null or private.eh_administrador() is not true then
    raise exception 'Acesso fiscal restrito à administração.';
  end if;
  if tg_op='UPDATE' then
    if new.id <> old.id or tg_table_name='fiscal_tributos' then
      raise exception 'Identificador e catálogo imutáveis.';
    end if;
    if antigo->>'estado' <> 'pendente' then
      if antigo-'fim' <> novo-'fim' or antigo->>'fim' is not null or novo->>'fim' is null
         or (novo->>'fim')::date < (now() at time zone 'America/Sao_Paulo')::date then
        raise exception 'Versão protegida. Encerre a vigência aberta e crie outra versão.';
      end if;
      encerrando := true;
    end if;
  end if;
  if not encerrando and tg_table_name='fiscal_classificacoes' then
    if not exists(select from public.produtos where id=new.produto_id) then
      raise exception 'Produto inexistente.';
    end if;
  end if;
  if not encerrando and tg_table_name='fiscal_regras' then
    if new.estado='aprovada' and not exists (
      select from public.fiscal_perfis p, public.fiscal_classificacoes c
      join public.produtos prod on prod.id=c.produto_id
      where p.id=new.perfil_id and c.id=new.classificacao_id
        and p.estado='validado' and c.estado='validado'
        and daterange(new.inicio,new.fim,'[]') <@ daterange(p.inicio,p.fim,'[]')
        and daterange(new.inicio,new.fim,'[]') <@ daterange(c.inicio,c.fim,'[]')
    ) then raise exception 'Confira a validação e a vigência do perfil e da classificação.'; end if;
  end if;
  insert into public.fiscal_auditoria(tabela,versao,autor,anterior,atual)
    values(tg_table_name,new.id,auth.uid(),antigo,novo);
  return new;
end $$;
revoke all on function private.fiscal_registrar() from public,anon,authenticated;

do $$
declare tabela text;
begin
  foreach tabela in array array['fiscal_perfis','fiscal_classificacoes','fiscal_tributos','fiscal_regras'] loop
    execute format('alter table public.%I enable row level security',tabela);
    execute format('revoke all on public.%I from public,anon,authenticated',tabela);
    execute format('grant select,insert on public.%I to authenticated',tabela);
    if tabela <> 'fiscal_tributos' then
      execute format('grant update on public.%I to authenticated',tabela);
    end if;
    execute format('create policy fiscal_admin on public.%I for all to authenticated
      using ((select private.eh_administrador())) with check ((select private.eh_administrador()))',tabela);
    execute format('create trigger fiscal_historico after insert or update on public.%I
      for each row execute function private.fiscal_registrar()',tabela);
  end loop;
end $$;

-- Consulta documental estrita. Não há cálculo, fallback de códigos ou alíquotas.
create function public.consultar_fiscal_fase1(
  p_empresa smallint, p_estabelecimento text, p_produto uuid, p_tributo uuid,
  p_data date, p_operacao text, p_destinatario text, p_uf_destino text, p_condicao text
) returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'perfil', p.id, 'classificacao', c.id, 'regra', r.id,
    'situacao', case when p.id is null then 'perfil_pendente'
                     when c.id is null then 'classificacao_pendente'
                     when r.id is null then 'regra_pendente' else 'referencia_encontrada' end,
    'aliquota', null, 'calculo_habilitado', false)
  from (select 1) base
  left join public.fiscal_perfis p on p.empresa_id=p_empresa and p.estabelecimento=p_estabelecimento
    and p.estado='validado' and p_data <@ daterange(p.inicio,p.fim,'[]')
  left join public.fiscal_classificacoes c on c.produto_id=p_produto and c.estado='validado'
    and p_data <@ daterange(c.inicio,c.fim,'[]') and exists(select from public.produtos where id=p_produto)
  left join public.fiscal_regras r on r.perfil_id=p.id and r.classificacao_id=c.id
    and r.tributo_id=p_tributo and r.operacao=p_operacao and r.destinatario=p_destinatario
    and r.uf_destino=p_uf_destino and r.condicao=p_condicao and r.estado='aprovada'
    and p_data <@ daterange(r.inicio,r.fim,'[]')
  where private.eh_administrador()
$$;
revoke all on function public.consultar_fiscal_fase1 from public,anon,authenticated;
grant execute on function public.consultar_fiscal_fase1 to authenticated;
commit;
