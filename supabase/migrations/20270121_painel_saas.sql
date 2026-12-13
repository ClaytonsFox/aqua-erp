begin;
set local lock_timeout='5s';
do $$begin
 if not exists(select from public.empresas where nome='AquaERP - HOMOLOGACAO' and codigo='EMP-000001')
 or (select count(*) from public.contas_usuario where nivel_acesso='administrador' and status='ativo' and arquivado_em is null)<>1
 then raise exception 'Requer homologação da fase 5 com o administrador inicial'; end if;
end$$;

-- Lista privada, independente dos administradores das empresas. Nenhuma API altera esta lista.
create table private.gestores_saas(usuario_id uuid primary key references public.contas_usuario(id));
insert into private.gestores_saas select id from public.contas_usuario
 where nivel_acesso='administrador' and status='ativo' and arquivado_em is null;
create table private.auditoria_saas(
 id bigint generated always as identity primary key,
 instante timestamptz not null default now(), operador uuid not null, acao text not null,
 alvo text not null, detalhes jsonb not null
);
create table private.revisao_saas(unica boolean primary key default true check(unica), versao uuid not null default gen_random_uuid());
insert into private.revisao_saas default values;
alter table private.planos add column mensalidade numeric(12,2) not null default 0 check(mensalidade>=0 and mensalidade<'Infinity'),
 add column limite integer check(limite between 1 and 100000),add column ativo boolean not null default true;
alter table private.assinaturas_empresa add column suspensa boolean not null default false;
-- O histórico de contas globais não deve aparecer nos relatórios de um cliente.
create table private.historico_contas_saas(like private.historico_acessos including defaults including identity);
alter table private.historico_contas_saas drop column empresa_id;
alter table private.historico_contas_saas add primary key(id);
alter table private.gestores_saas enable row level security;
alter table private.auditoria_saas enable row level security;
alter table private.revisao_saas enable row level security;
alter table private.historico_contas_saas enable row level security;
revoke all on private.gestores_saas,private.auditoria_saas,private.revisao_saas,private.historico_contas_saas
 from public,anon,authenticated,aqua_operacao;
do $$declare fonte text;
begin
 fonte:=pg_get_functiondef('private.proteger_e_auditar_acessos()'::regprocedure);
 if position('private.historico_acessos' in fonte)=0 then raise exception 'Auditoria incompatível'; end if;
 execute replace(fonte,'private.historico_acessos','private.historico_contas_saas');
end$$;
alter function private.proteger_e_auditar_acessos() owner to current_user;
revoke execute on function private.proteger_e_auditar_acessos() from public,anon,authenticated;

create function public.gestor_saas() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.gestores_saas g
 join public.contas_usuario u on u.id=g.usuario_id
 join auth.sessions s on s.user_id=u.id and s.id=private.sessao_atual()
 where g.usuario_id=auth.uid() and u.status='ativo' and u.arquivado_em is null and u.nivel_acesso='administrador'
 and not exists(select from private.sessoes_empresa se where se.sessao=s.id and se.encerrada))
$$;

-- Os planos retirados do catálogo continuam válidos para assinaturas existentes.
create or replace function private.perfil_empresa(p_empresa uuid) returns public.nivel_acesso
language sql stable security definer set search_path='' as $$
 select v.perfil from public.empresa_usuarios v join public.contas_usuario u on u.id=v.usuario_id
 join public.empresas e on e.id=v.empresa_id
 join private.assinaturas_empresa a on a.empresa_id=e.id
 where v.usuario_id=auth.uid() and v.empresa_id=p_empresa and v.ativo and e.ativa
 and not a.suspensa and (now() at time zone 'America/Sao_Paulo')::date between a.inicio and coalesce(a.fim,'infinity'::date)
 and u.status='ativo' and u.arquivado_em is null
 and (v.perfil<>'administrador' or u.nivel_acesso='administrador')
 and (v.perfil=u.nivel_acesso or private.areas_efetivas(v.perfil::text,null) <@ private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
$$;
create function public.painel_saas() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.gestor_saas() then raise exception 'Acesso restrito à gestão SaaS'; end if;
 return jsonb_build_object(
  'versao',(select versao from private.revisao_saas),
  'hoje',(now() at time zone 'America/Sao_Paulo')::date,
  'empresas',coalesce((select jsonb_agg(to_jsonb(d) order by d.codigo) from
   (select e.id,e.codigo,e.nome,e.ativa,a.plano,a.inicio,a.fim,a.suspensa from public.empresas e
    join private.assinaturas_empresa a on a.empresa_id=e.id) d),'[]'),
  'planos',coalesce((select jsonb_agg(to_jsonb(p) order by p.nome) from private.planos p),'[]'),
  'usuarios',coalesce((select jsonb_agg(to_jsonb(d) order by d.nome) from
   (select u.id,u.nome,u.email,u.nivel_acesso,u.status,g.usuario_id is not null protegido,
     (au.email_confirmed_at is not null and lower(au.email)=lower(u.email)) confirmado
    from public.contas_usuario u join auth.users au on au.id=u.id
    left join private.gestores_saas g on g.usuario_id=u.id where u.arquivado_em is null) d),'[]'),
  'vinculos',coalesce((select jsonb_agg(to_jsonb(v)) from public.empresa_usuarios v),'[]'),
  'eventos',coalesce((select jsonb_agg(to_jsonb(d) order by d.id desc) from
   (select id,instante,operador,acao,alvo from private.auditoria_saas order by id desc limit 30) d),'[]'));
end$$;

create function public.salvar_saas(p_versao uuid,p_acao text,p_dados jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
 eid uuid:=(p_dados->>'empresa')::uuid;
 uid uuid:=(p_dados->>'usuario')::uuid;
 plano_id text:=lower(btrim(p_dados->>'plano'));
 titulo text:=btrim(p_dados->>'nome');
 habilitar boolean:=(p_dados->>'ativo')::boolean;
 papel public.nivel_acesso:=(p_dados->>'perfil')::public.nivel_acesso;
 teto integer; alvo text; antes jsonb; depois jsonb; conta public.contas_usuario;
 inicio_novo date:=(p_dados->>'inicio')::date;
 fim_novo date:=nullif(p_dados->>'fim','')::date;
begin
 if not public.gestor_saas() then raise exception 'Acesso restrito à gestão SaaS'; end if;
 if (select versao from private.revisao_saas for update) is distinct from p_versao then
  raise exception 'O painel mudou. Recarregue antes de salvar.'; end if;
 if p_acao in ('empresa','plano') and coalesce(length(titulo),0) not between 2 and 150 then raise exception 'Confira o nome'; end if;
 if p_acao in ('empresa','assinatura') then
  if inicio_novo is null or fim_novo<inicio_novo then raise exception 'Confira a vigência'; end if;
  select p.limite into teto from private.planos p where p.codigo=plano_id and
   (p.ativo or (p_acao='assinatura' and exists(select from private.assinaturas_empresa a where a.empresa_id=eid and a.plano=p.codigo)));
  if not found then raise exception 'Plano indisponível'; end if;
 end if;
 case p_acao
 when 'plano' then
  if plano_id is null or plano_id !~ '^[a-z0-9_-]{2,32}$' then raise exception 'Código de plano inválido'; end if;
  teto:=nullif(p_dados->>'limite','')::integer;
  if exists(select from private.assinaturas_empresa a join public.empresa_usuarios v on v.empresa_id=a.empresa_id
   where a.plano=plano_id and v.ativo group by a.empresa_id having count(*)>teto) then raise exception 'Há empresas acima desse limite'; end if;
  select to_jsonb(p) into antes from private.planos p where p.codigo=plano_id;
  if (antes is null) is distinct from (p_dados->>'novo')::boolean then raise exception 'Confira o código do plano'; end if;
  insert into private.planos as p(codigo,nome,mensalidade,limite,ativo)
   values(plano_id,titulo,(p_dados->>'mensalidade')::numeric,teto,habilitar)
   on conflict(codigo) do update set nome=excluded.nome,mensalidade=excluded.mensalidade,limite=excluded.limite,ativo=excluded.ativo
   returning to_jsonb(p) into depois;
  alvo:=plano_id;
 when 'empresa' then
  insert into public.empresas(nome) values(titulo) returning id,codigo into eid,alvo;
  insert into public.empresa(empresa_id,razao_social) values(eid,titulo);
  insert into public.configuracoes_empresa(empresa_id) values(eid);
  insert into private.assinaturas_empresa(empresa_id,plano,inicio,fim) values(eid,plano_id,inicio_novo,fim_novo);
  depois:=jsonb_build_object('empresa',eid,'plano',plano_id,'inicio',inicio_novo,'fim',fim_novo,'nome',titulo);
 when 'situacao' then
  select to_jsonb(e) into antes from public.empresas e where e.id=eid;
  update public.empresas e set ativa=habilitar where e.id=eid returning e.codigo,to_jsonb(e) into alvo,depois;
 when 'assinatura' then
  if (select count(*) from public.empresa_usuarios where empresa_id=eid and ativo)>teto then raise exception 'Limite inferior aos vínculos ativos'; end if;
  select to_jsonb(a) into antes from private.assinaturas_empresa a where a.empresa_id=eid;
  update private.assinaturas_empresa a set plano=plano_id,inicio=inicio_novo,fim=fim_novo,
   suspensa=not habilitar where a.empresa_id=eid returning to_jsonb(a) into depois;
  select e.codigo into alvo from public.empresas e where e.id=eid;
 when 'conta' then
  if uid=auth.uid() or exists(select from private.gestores_saas where usuario_id=uid) then raise exception 'Conta protegida'; end if;
  select * into strict conta from public.contas_usuario where id=uid and arquivado_em is null for update;
  if habilitar and not exists(select from auth.users where id=uid and email_confirmed_at is not null and lower(email)=lower(conta.email))
   then raise exception 'Aguarde a confirmação do e-mail'; end if;
  if not habilitar and papel is distinct from conta.nivel_acesso then raise exception 'Bloqueie sem alterar o perfil'; end if;
  if papel is distinct from conta.nivel_acesso and exists(select from public.empresa_usuarios v where v.usuario_id=uid and v.ativo
    and ((v.perfil='administrador' and papel<>'administrador') or not (private.areas_efetivas(v.perfil::text,null)<@private.areas_efetivas(papel::text,null))))
   then raise exception 'Ajuste os vínculos antes de reduzir o acesso'; end if;
  antes:=jsonb_build_object('status',conta.status,'perfil',conta.nivel_acesso);
  if habilitar is null then raise exception 'Informe a situação'; end if;
  update public.contas_usuario set status=(case when habilitar then 'ativo' else 'inativo' end)::public.status_usuario,
   nivel_acesso=papel,areas_acesso=case when papel=conta.nivel_acesso then conta.areas_acesso else null end where id=uid;
  alvo:=uid::text;
  depois:=jsonb_build_object('ativo',habilitar,'perfil',papel);
 when 'vinculo' then
  select * into strict conta from public.contas_usuario where id=uid and arquivado_em is null for update;
  if habilitar and (conta.status<>'ativo' or (papel='administrador' and conta.nivel_acesso<>'administrador')
    or not (private.areas_efetivas(papel::text,null)<@private.areas_efetivas(conta.nivel_acesso::text,conta.areas_acesso)))
    then raise exception 'Confira a ativação e o perfil máximo da conta'; end if;
  select p.limite into strict teto from private.assinaturas_empresa a join private.planos p on p.codigo=a.plano where a.empresa_id=eid;
  if habilitar and (select count(*) from public.empresa_usuarios v where v.empresa_id=eid and v.ativo and v.usuario_id<>uid)>=teto
   then raise exception 'Limite de usuários do plano atingido'; end if;
  select to_jsonb(v) into antes from public.empresa_usuarios v where v.empresa_id=eid and v.usuario_id=uid for update;
  if coalesce(antes->>'perfil','') is distinct from coalesce(p_dados->>'anterior','') then raise exception 'Vínculo alterado. Recarregue o painel.'; end if;
  if antes is null and not habilitar then raise exception 'Vínculo inexistente'; end if;
  insert into public.empresa_usuarios as v(empresa_id,usuario_id,perfil,ativo) values(eid,uid,papel,habilitar)
   on conflict(empresa_id,usuario_id) do update set perfil=excluded.perfil,ativo=excluded.ativo returning to_jsonb(v) into depois;
  select e.codigo into alvo from public.empresas e where e.id=eid;
 else raise exception 'Ação desconhecida';
 end case;
 if alvo is null or depois is null then raise exception 'Registro indisponível'; end if;
 insert into private.auditoria_saas(operador,acao,alvo,detalhes) values(auth.uid(),p_acao,alvo,jsonb_build_object('antes',antes,'depois',depois));
 update private.revisao_saas set versao=gen_random_uuid();
end$$;
revoke all on function public.gestor_saas(),public.painel_saas(),public.salvar_saas(uuid,text,jsonb) from public,anon;
grant execute on function public.gestor_saas(),public.painel_saas(),public.salvar_saas(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
select count(*) as gestores from private.gestores_saas;
