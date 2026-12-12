begin;
set local lock_timeout='4s';
-- Instalação exclusiva na base inicial de homologação.
do $$begin
 if not exists(select from public.empresa where id=1 and razao_social='AquaERP - HOMOLOGACAO')
 or (select count(*) from public.usuarios where status='ativo' and nivel_acesso='administrador' and arquivado_em is null)<>1
 or exists(select from public.vendas) or exists(select from public.financeiro)
 or exists(select from public.produtos) then raise exception 'Esperada homologação inicial sem operações'; end if;
end$$;

create table public.empresas (
 id uuid primary key default gen_random_uuid(),
 numero bigint generated always as identity unique,
 codigo text generated always as ('EMP-'||lpad(numero::text,greatest(6,length(numero::text)),'0')) stored unique,
 cadastro_original smallint unique references public.empresa(id),
 nome text not null check(length(btrim(nome)) between 1 and 150),
 ativa boolean not null default true,
 criada_em timestamptz not null default now()
);
create table public.empresa_usuarios (
 empresa_id uuid references public.empresas(id),
 usuario_id uuid references public.usuarios(id),
 perfil public.nivel_acesso not null,
 ativo boolean not null default true,
 primary key(empresa_id,usuario_id)
);
create index vinculos_por_usuario on public.empresa_usuarios(usuario_id,empresa_id);
create table public.configuracoes_empresa (
 empresa_id uuid primary key references public.empresas(id),
 validade_orcamento_dias integer not null default 7 check(validade_orcamento_dias between 1 and 365),
 alerta_vencimento_dias integer not null default 3 check(alerta_vencimento_dias between 0 and 90)
);
create table private.sequencias_empresa (
 empresa_id uuid references public.empresas(id),
 documento text check(documento in ('produto','compra','venda','pre_venda')),
 ultimo bigint not null default 0 check(ultimo>=0),
 primary key(empresa_id,documento)
);
create table private.planos (
 codigo text primary key,
 nome text not null unique
);
create table private.assinaturas_empresa (
 empresa_id uuid primary key references public.empresas(id),
 plano text not null references private.planos(codigo),
 inicio date not null default current_date,
 fim date check(fim>=inicio)
);
alter table public.empresas enable row level security;
alter table public.empresa_usuarios enable row level security;
alter table public.configuracoes_empresa enable row level security;
alter table private.sequencias_empresa enable row level security;
alter table private.planos enable row level security;
alter table private.assinaturas_empresa enable row level security;
revoke all on public.empresas,public.empresa_usuarios,public.configuracoes_empresa,
 private.sequencias_empresa,private.planos,private.assinaturas_empresa from public,anon,authenticated;
grant select on public.empresas,public.empresa_usuarios,public.configuracoes_empresa to authenticated;
grant update(validade_orcamento_dias,alerta_vencimento_dias) on public.configuracoes_empresa to authenticated;

-- Nenhum contexto global de empresa. Toda operação valida o vínculo no momento da chamada.
create function private.perfil_empresa(p_empresa uuid) returns public.nivel_acesso
language sql stable security definer set search_path='' as $$
 select v.perfil from public.empresa_usuarios v
 join public.usuarios u on u.id=v.usuario_id
 join public.empresas e on e.id=v.empresa_id
 where v.usuario_id=auth.uid() and v.empresa_id=p_empresa and v.ativo and e.ativa
 and u.status='ativo' and u.arquivado_em is null
 and (v.perfil<>'administrador' or u.nivel_acesso='administrador')
$$;
revoke all on function private.perfil_empresa(uuid) from public,anon;
grant execute on function private.perfil_empresa(uuid) to authenticated;
create policy ler_empresas on public.empresas for select to authenticated
 using(private.perfil_empresa(id) is not null);
create policy ler_vinculo on public.empresa_usuarios for select to authenticated
 using(usuario_id=(select auth.uid()) and private.perfil_empresa(empresa_id) is not null);
create policy ler_config on public.configuracoes_empresa for select to authenticated
 using(private.perfil_empresa(empresa_id) is not null);
create policy configurar on public.configuracoes_empresa for update to authenticated
 using(private.perfil_empresa(empresa_id)='administrador')
 with check(private.perfil_empresa(empresa_id)='administrador');

-- Uso futuro dentro de operações autorizadas, sem acesso direto dos clientes.
create function private.numerar_documento(p_empresa uuid,p_documento text) returns bigint
language plpgsql security definer set search_path='' as $$
declare n bigint;
begin
 if private.perfil_empresa(p_empresa) is null then raise exception 'Vínculo indisponível'; end if;
 insert into private.sequencias_empresa(empresa_id,documento,ultimo) values(p_empresa,p_documento,1)
 on conflict(empresa_id,documento) do update set ultimo=private.sequencias_empresa.ultimo+1
 returning ultimo into n;
 return n;
end$$;
revoke all on function private.numerar_documento(uuid,text) from public,anon,authenticated;

create function private.sincronizar_nome_empresa() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.empresas set nome=coalesce(nullif(btrim(new.nome_fantasia),''),new.razao_social)
 where cadastro_original=new.id;
 return new;
end$$;
revoke all on function private.sincronizar_nome_empresa() from public,anon,authenticated;
create trigger atualizar_nome_empresa after update of nome_fantasia,razao_social on public.empresa
for each row execute function private.sincronizar_nome_empresa();

insert into public.empresas(cadastro_original,nome)
select id,coalesce(nullif(btrim(nome_fantasia),''),razao_social) from public.empresa where id=1;
insert into public.empresas(nome) values('Viveiros Horizonte • Teste B');
insert into public.empresa_usuarios(empresa_id,usuario_id,perfil)
select e.id,u.id,u.nivel_acesso from public.empresas e cross join public.usuarios u
where u.status='ativo' and u.nivel_acesso='administrador' and u.arquivado_em is null;
insert into public.configuracoes_empresa(empresa_id,validade_orcamento_dias)
select id,case when cadastro_original=1 then 7 else 15 end from public.empresas;
insert into private.planos values('teste','Homologação sem cobrança');
insert into private.assinaturas_empresa(empresa_id,plano) select id,'teste' from public.empresas;
notify pgrst,'reload schema';
commit;
select codigo,nome from public.empresas order by numero;
