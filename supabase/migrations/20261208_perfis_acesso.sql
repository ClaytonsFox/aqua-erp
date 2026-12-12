alter type public.nivel_acesso add value if not exists 'comercial';
alter type public.nivel_acesso add value if not exists 'estoque';
alter type public.nivel_acesso add value if not exists 'financeiro';
alter type public.nivel_acesso add value if not exists 'basico';

-- A função do gatilho de Auth usa os defaults da tabela. Novos perfis
-- externos ao fluxo administrativo não recebem acesso operacional.
alter table public.usuarios alter column status set default 'inativo';

create function private.tem_permissao(p_modulo text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.usuarios u where u.id = (select auth.uid()) and u.status = 'ativo'
      and case p_modulo
        when 'administracao' then u.nivel_acesso::text = 'administrador'
        when 'cadastros' then u.nivel_acesso::text in ('administrador', 'operador', 'comercial')
        when 'estoque' then u.nivel_acesso::text in ('administrador', 'operador', 'estoque')
        when 'vendas' then u.nivel_acesso::text in ('administrador', 'operador', 'comercial')
        when 'financeiro' then u.nivel_acesso::text in ('administrador', 'operador', 'financeiro')
        else false
      end
  );
$$;
revoke all on function private.tem_permissao(text) from public, anon;
grant execute on function private.tem_permissao(text) to authenticated;

-- Políticas restritivas complementam as existentes. Uma política permissiva
-- de outro módulo não pode abrir acesso ao Financeiro ou aos cadastros.
create policy "perfil le parceiros" on public.clientes_fornecedores as restrictive for select to authenticated
  using ((select private.tem_permissao('cadastros')) or (select private.tem_permissao('financeiro'))
    or ((select private.tem_permissao('estoque')) and tipo in ('fornecedor','ambos')));
create policy "perfil insere parceiros" on public.clientes_fornecedores as restrictive for insert to authenticated
  with check ((select private.tem_permissao('cadastros')));
create policy "perfil edita parceiros" on public.clientes_fornecedores as restrictive for update to authenticated
  using ((select private.tem_permissao('cadastros'))) with check ((select private.tem_permissao('cadastros')));
create policy "perfil exclui parceiros" on public.clientes_fornecedores as restrictive for delete to authenticated
  using ((select private.tem_permissao('administracao')));

create policy "perfil le produtos" on public.produtos as restrictive for select to authenticated
  using ((select private.tem_permissao('estoque')) or (select private.tem_permissao('vendas')));
create policy "perfil insere produtos" on public.produtos as restrictive for insert to authenticated
  with check ((select private.tem_permissao('estoque')));
create policy "perfil edita produtos" on public.produtos as restrictive for update to authenticated
  using ((select private.tem_permissao('estoque'))) with check ((select private.tem_permissao('estoque')));
create policy "perfil exclui produtos" on public.produtos as restrictive for delete to authenticated
  using ((select private.tem_permissao('administracao')));

create policy "perfil movimenta estoque" on public.movimentacoes_estoque as restrictive for all to authenticated
  using ((select private.tem_permissao('estoque'))) with check ((select private.tem_permissao('estoque')));
create policy "perfil opera vendas" on public.vendas as restrictive for all to authenticated
  using ((select private.tem_permissao('vendas'))) with check ((select private.tem_permissao('vendas')));
create policy "perfil opera itens" on public.itens_venda as restrictive for all to authenticated
  using ((select private.tem_permissao('vendas'))) with check ((select private.tem_permissao('vendas')));
create policy "perfil opera financeiro" on public.financeiro as restrictive for all to authenticated
  using ((select private.tem_permissao('financeiro'))) with check ((select private.tem_permissao('financeiro')));
create policy "perfil opera contas" on public.contas_financeiras as restrictive for all to authenticated
  using ((select private.tem_permissao('financeiro'))) with check ((select private.tem_permissao('financeiro')));
create policy "perfil opera adquirentes" on public.adquirentes_cartoes as restrictive for all to authenticated
  using ((select private.tem_permissao('financeiro'))) with check ((select private.tem_permissao('financeiro')));
create policy "perfil le extratos" on public.extratos_importados as restrictive for select to authenticated
  using ((select private.tem_permissao('financeiro')));
create policy "perfil le movimentos" on public.extratos_linhas as restrictive for select to authenticated
  using ((select private.tem_permissao('financeiro')));
create policy "perfil le baixas" on public.financeiro_baixas as restrictive for select to authenticated
  using ((select private.tem_permissao('financeiro')));
create policy "perfil le empresa" on public.empresa as restrictive for select to authenticated
  using ((select private.tem_permissao('administracao')) or (select private.tem_permissao('financeiro'))
    or (select private.tem_permissao('vendas')));

-- A venda precisa do identificador e do nome da adquirente, sem acesso ao saldo bancário.
create function public.adquirentes_para_venda()
returns table (id uuid, nome text) language sql stable security definer set search_path = '' as $$
  select a.id, a.nome from public.adquirentes_cartoes a
  join public.contas_financeiras c on c.id = a.conta_financeira_id
  where (select private.tem_permissao('vendas')) and a.ativo and c.ativo
  order by a.nome;
$$;
revoke all on function public.adquirentes_para_venda() from public, anon;
grant execute on function public.adquirentes_para_venda() to authenticated;

-- Substitui as checagens de entrada das RPCs existentes sem duplicar seus fluxos.
-- É necessário proteger também funções SECURITY DEFINER, que ignoram RLS.
do $$
declare
  assinatura regprocedure;
  definicao text;
  anterior text := 'private.usuario_ativo()';
begin
  foreach assinatura in array array[
    'public.importar_extrato(uuid,text,text,jsonb)'::regprocedure,
    'public.titulos_para_conciliar(uuid)'::regprocedure,
    'private.conciliar_movimento(uuid,uuid,integer,numeric)'::regprocedure,
    'public.conciliar_extrato_automatico(uuid)'::regprocedure,
    'public.lancar_movimento_extrato(uuid,text,text)'::regprocedure,
    'public.salvar_titulo_financeiro(uuid,public.tipo_lancamento_financeiro,text,uuid,text,text,text,uuid,date,date,numeric,integer)'::regprocedure,
    'public.baixar_titulo_financeiro(uuid,date,numeric,numeric,numeric,numeric,text,uuid,numeric,uuid)'::regprocedure,
    'public.dados_relatorios_financeiros(date,date,uuid)'::regprocedure
  ] loop
    definicao := pg_get_functiondef(assinatura);
    if position(anterior in definicao) = 0 then
      raise exception 'A função % está diferente da versão esperada.', assinatura;
    end if;
    execute replace(definicao, anterior, 'private.tem_permissao(''financeiro'')');
  end loop;

  assinatura := 'public.registrar_venda(uuid,date,text,integer,uuid,boolean,boolean,boolean,text,jsonb)'::regprocedure;
  definicao := pg_get_functiondef(assinatura);
  -- Alguns ambientes têm a mesma condição em uma única linha.
  definicao := regexp_replace(definicao,
    'select 1 from public[.]adquirentes_cartoes a\s+join public[.]contas_financeiras c on c[.]id = a[.]conta_financeira_id\s+where a[.]id = p_adquirente and a[.]ativo and c[.]ativo',
    'select 1 from public.adquirentes_para_venda() a where a.id = p_adquirente');
  if position(anterior in definicao) = 0 or position('public.adquirentes_para_venda()' in definicao) = 0 then
    raise exception 'A função registrar_venda está diferente da versão esperada.';
  end if;
  execute replace(definicao, anterior, 'private.tem_permissao(''vendas'')');
end;
$$;

-- Login externo cria um perfil inativo e básico. O administrador da aplicação
-- pode provisionar e ativar o acesso depois que a autenticação for criada.
create or replace function public.criar_perfil_usuario()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.usuarios(id, nome, email, nivel_acesso, status)
    values (new.id, coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1)),
      new.email, 'basico', 'inativo');
  return new;
end;
$$;

create table private.historico_acessos (
  id bigint generated always as identity primary key,
  usuario_id uuid not null,
  alterado_por uuid,
  perfil_anterior text not null,
  perfil_novo text not null,
  status_anterior text not null,
  status_novo text not null,
  alterado_em timestamptz not null default now()
);
alter table private.historico_acessos enable row level security;
revoke all on private.historico_acessos from public, anon, authenticated;

create function private.proteger_e_auditar_acessos()
returns trigger language plpgsql security definer set search_path = '' as $$
declare remove_admin boolean;
begin
  if tg_op = 'UPDATE' then
    if new.nivel_acesso = old.nivel_acesso and new.status = old.status then return new; end if;
    if old.id = auth.uid() then raise exception 'Peça a outro administrador para alterar seu acesso.'; end if;
    remove_admin := new.nivel_acesso::text <> 'administrador' or new.status <> 'ativo';
  else
    remove_admin := true;
  end if;
  if old.nivel_acesso::text = 'administrador' and old.status = 'ativo' and remove_admin then
    perform pg_advisory_xact_lock(20261208, 1);
    if not exists (select from public.usuarios where id <> old.id and nivel_acesso::text = 'administrador' and status = 'ativo') then
      raise exception 'O AquaERP precisa manter pelo menos um administrador ativo.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  insert into private.historico_acessos (usuario_id, alterado_por, perfil_anterior, perfil_novo, status_anterior, status_novo)
  values (old.id, auth.uid(), old.nivel_acesso::text, new.nivel_acesso::text, old.status::text, new.status::text);
  return new;
end;
$$;
revoke all on function private.proteger_e_auditar_acessos() from public, anon, authenticated;
create trigger proteger_alteracoes_de_acesso before update of nivel_acesso, status or delete on public.usuarios
  for each row execute function private.proteger_e_auditar_acessos();
