begin;

alter table public.usuarios
  add column areas_acesso text[],
  add column arquivado_em timestamptz,
  add column revisao_acesso uuid not null default gen_random_uuid(),
  add constraint usuarios_areas_validas check (
    areas_acesso is null or (
      coalesce(array_ndims(areas_acesso),1)=1
      and array_position(areas_acesso,null) is null
      and areas_acesso <@ array['comercial','estoque','financeiro']::text[]
    )
  ),
  add constraint usuarios_arquivado_inativo check (arquivado_em is null or status='inativo');

create function private.areas_efetivas(p_perfil text,p_areas text[])
returns text[] language sql immutable set search_path = '' as $$
  select case when p_perfil='administrador' then array['comercial','estoque','financeiro']::text[]
    else coalesce(p_areas, case p_perfil
      when 'operador' then array['comercial','estoque','financeiro']::text[]
      when 'comercial' then array['comercial']::text[]
      when 'estoque' then array['estoque']::text[]
      when 'financeiro' then array['financeiro']::text[]
      else array[]::text[] end)
    end;
$$;

create or replace function private.tem_permissao(p_modulo text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.usuarios u
    where u.id = (select auth.uid()) and u.status='ativo' and u.arquivado_em is null
      and case p_modulo
        when 'administracao' then u.nivel_acesso::text='administrador'
        when 'cadastros' then 'comercial'=any(private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
        when 'vendas' then 'comercial'=any(private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
        when 'estoque' then 'estoque'=any(private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
        when 'financeiro' then 'financeiro'=any(private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
        else false
      end
  );
$$;

create or replace function public.crm_responsaveis()
returns table (id uuid,nome text) language sql stable security definer set search_path = '' as $$
  select u.id,u.nome from public.usuarios u
  where private.tem_permissao('vendas') and u.status='ativo' and u.arquivado_em is null
    and 'comercial'=any(private.areas_efetivas(u.nivel_acesso::text,u.areas_acesso))
  order by u.nome;
$$;
revoke all on function private.areas_efetivas(text,text[]) from public, anon, authenticated;

alter table private.historico_acessos
  add column areas_anteriores text[],
  add column areas_novas text[],
  add column nome_usuario text,
  add column nome_autor text,
  add column operacao text not null default 'alteracao',
  add constraint historico_operacao_valida check (operacao in ('alteracao','exclusao','bloqueio','reativacao','arquivamento'));

create or replace function private.proteger_e_auditar_acessos()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  mudou_acesso boolean := true;
  remove_admin boolean := true;
  operacao text := 'exclusao';
  autor text;
begin
  if tg_op='UPDATE' then
    if new.areas_acesso is not null and not exists (select from unnest(new.areas_acesso) a where a is null) then
      select coalesce(array_agg(distinct a order by a),array[]::text[]) into new.areas_acesso from unnest(new.areas_acesso) a;
    end if;
    mudou_acesso := (new.nivel_acesso,new.status,new.areas_acesso,new.arquivado_em)
      is distinct from (old.nivel_acesso,old.status,old.areas_acesso,old.arquivado_em);
    if mudou_acesso or (new.nome,new.cargo) is distinct from (old.nome,old.cargo) then
      new.revisao_acesso := gen_random_uuid();
    else
      new.revisao_acesso := old.revisao_acesso;
    end if;
    if not mudou_acesso then return new; end if;
    remove_admin := new.nivel_acesso::text <> 'administrador' or new.status <> 'ativo';
    operacao := case
      when old.arquivado_em is null and new.arquivado_em is not null then 'arquivamento'
      when old.status='ativo' and new.status='inativo' then 'bloqueio'
      when old.status='inativo' and new.status='ativo' then 'reativacao'
      else 'alteracao' end;
  end if;
  if old.id=auth.uid() then raise exception 'Outro administrador precisa alterar seu acesso.'; end if;
  if old.nivel_acesso::text='administrador' and old.status='ativo' and remove_admin then
    perform pg_advisory_xact_lock(20261208,1);
    if not exists (select from public.usuarios u where u.id<>old.id and u.nivel_acesso::text='administrador' and u.status='ativo') then
      raise exception 'O AquaERP precisa manter pelo menos um administrador ativo.';
    end if;
  end if;

  select u.nome into autor from public.usuarios u where u.id=auth.uid();
  insert into private.historico_acessos (
    usuario_id,alterado_por,perfil_anterior,perfil_novo,status_anterior,status_novo,
    areas_anteriores,areas_novas,nome_usuario,nome_autor,operacao
  ) values (
    old.id,auth.uid(),old.nivel_acesso::text,coalesce(new.nivel_acesso::text,'excluido'),
    old.status::text,coalesce(new.status::text,'excluido'),private.areas_efetivas(old.nivel_acesso::text,old.areas_acesso),
    case when tg_op='UPDATE' then private.areas_efetivas(new.nivel_acesso::text,new.areas_acesso) else array[]::text[] end,
    old.nome,autor,operacao
  );
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger proteger_alteracoes_de_acesso on public.usuarios;
create trigger proteger_alteracoes_de_acesso
before update or delete on public.usuarios
for each row execute function private.proteger_e_auditar_acessos();

create function public.historico_gestao_usuarios()
returns table (id text,usuario text,autor text,operacao text,areas_anteriores text[],areas_novas text[],
  perfil_anterior text,perfil_novo text,status_anterior text,status_novo text,alterado_em timestamptz)
language sql stable security definer set search_path = '' as $$
  select h.id::text,coalesce(h.nome_usuario,u.nome,h.usuario_id::text),
    coalesce(h.nome_autor,a.nome,h.alterado_por::text,'Sistema'),h.operacao,
    coalesce(h.areas_anteriores,private.areas_efetivas(h.perfil_anterior,null)),
    coalesce(h.areas_novas,private.areas_efetivas(h.perfil_novo,null)),
    h.perfil_anterior,h.perfil_novo,h.status_anterior,h.status_novo,h.alterado_em
  from private.historico_acessos h left join public.usuarios u on u.id=h.usuario_id
  left join public.usuarios a on a.id=h.alterado_por
  where private.tem_permissao('administracao') order by h.id desc limit 50;
$$;

create function public.excluir_usuario_sem_vinculos(p_id uuid,p_revisao uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  alvo public.usuarios;
  referencia record;
  possui_vinculo boolean;
begin
  if not private.tem_permissao('administracao') or p_id=auth.uid() then
    raise exception 'Operação não permitida.';
  end if;
  -- Bloqueia a conta de Auth e o perfil antes de verificar os vínculos.
  perform from auth.users where id=p_id for update;
  select * into alvo from public.usuarios where id=p_id for update;
  if not found or alvo.revisao_acesso is distinct from p_revisao then
    raise exception 'O usuário mudou. Atualize a lista antes de excluir.';
  end if;
  if alvo.arquivado_em is null then raise exception 'Arquive o usuário antes da exclusão definitiva.'; end if;
  for referencia in
    select ns.nspname esquema,rel.relname tabela,atr.attname coluna
    from pg_constraint fk
    join pg_class rel on rel.oid=fk.conrelid
    join pg_namespace ns on ns.oid=rel.relnamespace
    join lateral unnest(fk.conkey,fk.confkey) as ch(origem,destino) on true
    join pg_attribute atr on atr.attrelid=rel.oid and atr.attnum=ch.origem
    join pg_attribute dst on dst.attrelid=fk.confrelid and dst.attnum=ch.destino
    where fk.contype='f' and dst.attname='id'
      and (fk.confrelid='public.usuarios'::regclass
        or (fk.confrelid='auth.users'::regclass and ns.nspname<>'auth' and fk.conrelid<>'public.usuarios'::regclass))
  loop
    execute format('select exists(select from %I.%I where %I=$1)',referencia.esquema,referencia.tabela,referencia.coluna)
      into possui_vinculo using p_id;
    if possui_vinculo then raise exception 'Há registros vinculados a esse usuário. A conta deve permanecer arquivada.'; end if;
  end loop;
  delete from auth.users where id=p_id;
  if not found then
    delete from public.usuarios where id=p_id;
  end if;
end;
$$;

revoke all on function public.historico_gestao_usuarios(),public.excluir_usuario_sem_vinculos(uuid,uuid) from public, anon, authenticated;
grant execute on function public.historico_gestao_usuarios(),public.excluir_usuario_sem_vinculos(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
