begin;
set local lock_timeout='5s';
do $$begin
 if not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 or (select count(*) from pg_policies where policyname='escopo_empresa')<>53
 then raise exception 'Requer a fase 4 da homologação'; end if;
end$$;

-- Cada sessão autenticada tem uma única empresa. O cliente não fornece o usuário nem a sessão.
create table private.sessoes_empresa(
 sessao uuid primary key,
 usuario_id uuid not null,
 empresa_id uuid not null,
 inicio timestamptz not null default now(),
 encerrada boolean not null default false,
 foreign key(empresa_id,usuario_id) references public.empresa_usuarios(empresa_id,usuario_id) on delete cascade
);
alter table private.sessoes_empresa enable row level security;
revoke all on private.sessoes_empresa from public,anon,authenticated,aqua_operacao;
create index on private.sessoes_empresa(usuario_id,empresa_id);

create function private.sessao_atual() returns uuid language sql stable security definer set search_path='' as $$
 select nullif(auth.jwt()->>'session_id','')::uuid
$$;
revoke all on function private.sessao_atual() from public,anon,authenticated;

-- As funções de cadastro usam a identidade global. O ERP lê o perfil da empresa pela interface usuarios.
alter table public.usuarios rename to contas_usuario;
do $$declare r record;
begin
 for r in select pg_get_functiondef(oid) def from pg_proc where oid in
 ('public.criar_perfil_usuario()'::regprocedure,'private.perfil_empresa(uuid)'::regprocedure,
 'private.proteger_e_auditar_acessos()'::regprocedure,'public.excluir_usuario_sem_vinculos(uuid,uuid)'::regprocedure)
 loop execute replace(r.def,'public.usuarios','public.contas_usuario'); end loop;
end$$;
create or replace function private.empresa_atual() returns uuid language sql stable security definer set search_path='' as $$
 select s.empresa_id from private.sessoes_empresa s
 where s.sessao=private.sessao_atual() and s.usuario_id=auth.uid() and not s.encerrada
 and private.perfil_empresa(s.empresa_id) is not null
$$;

create function private.perfil_local(p_usuario uuid) returns public.nivel_acesso
language sql stable security definer set search_path='' as $$
 select v.perfil from public.empresa_usuarios v join public.contas_usuario u on u.id=v.usuario_id
 where v.empresa_id=private.empresa_atual() and v.usuario_id=p_usuario and v.ativo

 and (v.perfil<>'administrador' or u.nivel_acesso='administrador')
$$;
revoke all on function private.perfil_local(uuid) from public,anon;
grant execute on function private.perfil_local(uuid) to authenticated,aqua_operacao;
create view public.usuarios with (security_invoker=true) as
 select u.id,u.nome,u.email,u.cargo,u.status,p.perfil as nivel_acesso,u.criado_em,u.atualizado_em,
 array(select unnest(private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
       intersect select unnest(private.areas_efetivas(p.perfil::text,null))) as areas_acesso,
 u.arquivado_em,u.revisao_acesso
 from public.contas_usuario u cross join lateral (select private.perfil_local(u.id) perfil) p
 where p.perfil is not null;
revoke all on public.usuarios from public,anon,authenticated;
grant select on public.usuarios to authenticated,aqua_operacao;
grant execute on function private.areas_efetivas(text,text[]) to authenticated;
-- Um vínculo operacional nunca pode elevar o teto da conta global.
create or replace function private.perfil_empresa(p_empresa uuid) returns public.nivel_acesso
language sql stable security definer set search_path='' as $$
 select v.perfil from public.empresa_usuarios v join public.contas_usuario u on u.id=v.usuario_id
 join public.empresas e on e.id=v.empresa_id
 where v.usuario_id=auth.uid() and v.empresa_id=p_empresa and v.ativo and e.ativa
 and u.status='ativo' and u.arquivado_em is null
 and (v.perfil<>'administrador' or u.nivel_acesso='administrador')
 and (v.perfil=u.nivel_acesso or private.areas_efetivas(v.perfil::text,null) <@ private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
$$;

create function public.empresas_da_sessao()
returns table(id uuid,codigo text,nome text,perfil public.nivel_acesso,selecionada boolean)
language sql stable security definer set search_path='' as $$
 select e.id,e.codigo,e.nome,private.perfil_empresa(e.id),coalesce(e.id=s.empresa_id,false)
 from public.empresas e left join private.sessoes_empresa s on s.sessao=private.sessao_atual()
 where private.sessao_atual() is not null and private.perfil_empresa(e.id) is not null
 and (s.sessao is null or (s.usuario_id=auth.uid() and not s.encerrada and s.empresa_id=e.id))
 order by e.codigo
$$;
create function public.selecionar_empresa(p_empresa uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare sid uuid:=private.sessao_atual();
begin
 if sid is null or private.perfil_empresa(p_empresa) is null then raise exception 'Empresa indisponível'; end if;
 insert into private.sessoes_empresa(sessao,usuario_id,empresa_id) values(sid,auth.uid(),p_empresa)
 on conflict(sessao) do nothing;
 if private.empresa_atual() is distinct from p_empresa then raise exception 'Entre novamente para trocar de empresa'; end if;
 return p_empresa;
end$$;
create function public.encerrar_empresa() returns void language sql security definer set search_path='' as $$
 update private.sessoes_empresa set encerrada=true where sessao=private.sessao_atual() and usuario_id=auth.uid()
$$;
revoke all on function public.empresas_da_sessao(),public.selecionar_empresa(uuid),public.encerrar_empresa() from public,anon;
grant execute on function public.empresas_da_sessao(),public.selecionar_empresa(uuid),public.encerrar_empresa() to authenticated;
create policy empresa_em_uso on public.empresas as restrictive using(id=(select private.empresa_atual()));
create policy vinculo_em_uso on public.empresa_usuarios as restrictive using(empresa_id=(select private.empresa_atual()));
create policy config_em_uso on public.configuracoes_empresa as restrictive using(empresa_id=(select private.empresa_atual()));
create table private.alteracoes_perfil_empresa(
 empresa_id uuid not null references public.empresas,
 operador uuid not null, membro uuid not null,
 anterior public.nivel_acesso not null, novo public.nivel_acesso not null,
 instante timestamptz not null default now()
);
alter table private.alteracoes_perfil_empresa enable row level security;
revoke all on private.alteracoes_perfil_empresa from public,anon,authenticated,aqua_operacao;

create function public.ajustar_perfil_empresa(p_membro uuid,p_anterior public.nivel_acesso,p_novo public.nivel_acesso)
returns void language plpgsql security definer set search_path='' as $$
declare empresa uuid:=private.empresa_atual();
begin
 if private.perfil_empresa(empresa) is distinct from 'administrador' or p_membro=auth.uid()
 or p_novo='administrador' or p_anterior='administrador' then raise exception 'Alteração não autorizada'; end if;
 update public.empresa_usuarios v set perfil=p_novo from public.contas_usuario u
 where v.empresa_id=empresa and v.usuario_id=p_membro and v.ativo and v.perfil=p_anterior
 and u.id=p_membro and u.status='ativo' and u.arquivado_em is null
 and private.areas_efetivas(p_novo::text,null) <@ private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso);
 if not found then raise exception 'Confira o perfil atual e as áreas autorizadas da conta'; end if;
 insert into private.alteracoes_perfil_empresa(empresa_id,operador,membro,anterior,novo)
 values(empresa,auth.uid(),p_membro,p_anterior,p_novo);
end$$;
revoke all on function public.ajustar_perfil_empresa(uuid,public.nivel_acesso,public.nivel_acesso) from public,anon;
grant execute on function public.ajustar_perfil_empresa(uuid,public.nivel_acesso,public.nivel_acesso) to authenticated;
notify pgrst,'reload schema';
commit;
select count(*) as sessoes_iniciais from private.sessoes_empresa;
