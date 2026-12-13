begin;
set local lock_timeout='5s';
do $$begin
 if to_regclass('private.historico_configuracoes') is null or not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 then raise exception 'Requer a homologação da fase 7'; end if;
end$$;

create table private.perfis_locais(
 empresa_id uuid references public.empresas(id), id uuid default gen_random_uuid(),
 nome text not null check(length(trim(nome)) between 2 and 60),
 base public.nivel_acesso not null check(base in ('comercial','estoque','financeiro','operador')),
 permissoes text[] not null check(permissoes <@ '{parceiros,crm,vendas,expedicao,produtos,estoque,compras,perdas,titulos,baixas,transferencias,conciliacao,cadastro_financeiro,confirmar,cancelar,excluir}'::text[]),
 primary key(empresa_id,id)
);
create unique index nome_perfil_local on private.perfis_locais(empresa_id,lower(nome));
create table private.equipe_local(
 empresa_id uuid,usuario_id uuid,perfil_id uuid not null,
 primary key(empresa_id,usuario_id),
 foreign key(empresa_id,usuario_id) references public.empresa_usuarios on delete cascade,
 foreign key(empresa_id,perfil_id) references private.perfis_locais
);
create table private.eventos_perfis(
 empresa_id uuid not null,autor uuid not null,instante timestamptz default clock_timestamp(),
 acao text not null,dados jsonb not null
);
alter table private.perfis_locais enable row level security;
alter table private.equipe_local enable row level security;
alter table private.eventos_perfis enable row level security;
revoke all on private.perfis_locais,private.equipe_local,private.eventos_perfis from public,anon,authenticated,aqua_operacao;

create function public.perfis_da_empresa() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e uuid:=private.empresa_atual(); dados jsonb;
begin
 if private.perfil_empresa(e) is distinct from 'administrador' then raise exception 'Acesso restrito'; end if;
 select jsonb_build_object('empresa',e,
  'perfis',coalesce((select jsonb_agg(to_jsonb(p) order by p.nome) from private.perfis_locais p where p.empresa_id=e),'[]'),
  'equipe',coalesce((select jsonb_agg(jsonb_build_object('id',v.usuario_id,'base',v.perfil,'perfil',l.perfil_id,'ativo',v.ativo) order by v.usuario_id)
    from public.empresa_usuarios v left join private.equipe_local l using(empresa_id,usuario_id) where v.empresa_id=e),'[]')) into dados;
 return dados || jsonb_build_object('versao',md5(dados::text));
end$$;

create function public.gerir_perfil_local(p_versao text,p_acao text,p_dados jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare e uuid:=private.empresa_atual(); pid uuid:=(p_dados->>'id')::uuid; membro uuid;
 anterior public.nivel_acesso; papel public.nivel_acesso; regras text[];
begin
 if private.perfil_empresa(e) is distinct from 'administrador' then raise exception 'Acesso restrito'; end if;
 perform pg_advisory_xact_lock(hashtextextended(e::text,8));
 if p_versao is distinct from (public.perfis_da_empresa()->>'versao') then raise exception 'Atualize a página antes de salvar'; end if;
 if p_acao='salvar' then
  regras:=array(select distinct jsonb_array_elements_text(p_dados->'permissoes'));
  if pid is null then
   insert into private.perfis_locais(empresa_id,nome,base,permissoes) values(e,trim(p_dados->>'nome'),(p_dados->>'base')::public.nivel_acesso,regras) returning id into pid;
  else
   update private.perfis_locais set nome=trim(p_dados->>'nome'),permissoes=regras where empresa_id=e and id=pid;
   if not found then raise exception 'Perfil indisponível'; end if;
  end if;
 elsif p_acao='remover' then
  delete from private.perfis_locais where empresa_id=e and id=pid;
  if not found then raise exception 'Perfil indisponível'; end if;
 elsif p_acao='atribuir' then
  membro:=(p_dados->>'membro')::uuid;
  select perfil into strict anterior from public.empresa_usuarios where empresa_id=e and usuario_id=membro and ativo for update;
  if pid is null then papel:=(p_dados->>'base')::public.nivel_acesso;
  else select base into strict papel from private.perfis_locais where empresa_id=e and id=pid; end if;
  perform public.ajustar_perfil_empresa(membro,anterior,papel);
  delete from private.equipe_local where empresa_id=e and usuario_id=membro;
  if pid is not null then insert into private.equipe_local values(e,membro,pid); end if;
 else raise exception 'Operação inválida'; end if;
 insert into private.eventos_perfis(empresa_id,autor,acao,dados) values(e,auth.uid(),p_acao,p_dados||jsonb_build_object('id',pid));
end$$;
revoke execute on function public.ajustar_perfil_empresa(uuid,public.nivel_acesso,public.nivel_acesso) from public,anon,authenticated,aqua_operacao;
revoke all on function public.perfis_da_empresa(),public.gerir_perfil_local(text,text,jsonb) from public,anon,aqua_operacao;
grant execute on function public.perfis_da_empresa(),public.gerir_perfil_local(text,text,jsonb) to authenticated;

-- Os efeitos automáticos de gatilhos (saldo, títulos e totais) acompanham a operação original.
create function private.validar_operacao_local() returns trigger language plpgsql security definer set search_path='' as $$
declare regras text[]; op text:=tg_argv[0]; e uuid;
begin
 if tg_op='DELETE' then e:=old.empresa_id; else e:=new.empresa_id; end if;
 select p.permissoes into regras from private.equipe_local l join private.perfis_locais p
 on p.empresa_id=l.empresa_id and p.id=l.perfil_id
 join public.empresa_usuarios v on v.empresa_id=l.empresa_id and v.usuario_id=l.usuario_id
 where l.empresa_id=e and l.usuario_id=auth.uid() and v.perfil<>'administrador';
 if found then
  if tg_table_name='vendas' and tg_op<>'DELETE' then
   if tg_op='INSERT' or new.status is distinct from old.status then
    if new.status in ('pedido_confirmado','confirmada') and not ('confirmar'=any(regras)) then raise exception 'Perfil sem autorização para confirmar vendas'; end if;
    if new.status='cancelada' and not ('cancelar'=any(regras)) then raise exception 'Perfil sem autorização para cancelar vendas'; end if;
   end if;
  end if;
  if pg_trigger_depth()=1 then
   if tg_op='DELETE' and not ('excluir'=any(regras)) then raise exception 'Perfil sem autorização para excluir registros'; end if;
   if tg_table_name='financeiro' and tg_op<>'DELETE' then
    if (tg_op='INSERT' and new.valor_pago>0) or (tg_op='UPDATE' and new.valor_pago is distinct from old.valor_pago) then
     if not ('baixas'=any(regras)) then raise exception 'Perfil sem autorização para baixas'; end if;
    end if;
   end if;
   if not (op=any(regras)) then raise exception 'Perfil sem permissão para alterar %',op; end if;
  end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end$$;
revoke all on function private.validar_operacao_local() from public,anon,authenticated,aqua_operacao;
do $$declare r record; t text;
begin
 for r in select * from (values
  ('parceiros','clientes_fornecedores'),
  ('crm','crm_chamados crm_contatos crm_etapas crm_eventos_pedido crm_funis crm_interacoes crm_leads crm_oportunidades crm_pos_venda_ciclos crm_proposta_itens crm_propostas crm_propriedades crm_tanques crm_tarefas'),
  ('vendas','vendas itens_venda pre_vendas pre_venda_itens'),
  ('expedicao','expedicao_fila'),
  ('produtos','produtos produto_faixas_preco'),
  ('estoque','movimentacoes_estoque lotes_operacionais_estoque'),
  ('compras','compras_codigos'),
  ('perdas','perdas_operacionais'),
  ('titulos','financeiro'),
  ('baixas','financeiro_baixas'),
  ('transferencias','transferencias_financeiras'),
  ('conciliacao','extratos_importados extratos_linhas conciliacoes_desfeitas'),
  ('cadastro_financeiro','adquirentes_cartoes categorias_financeiras centros_custo classificacao_produto_dre classificacoes_dre contas_financeiras formas_pagamento plano_contas_gerencial')
 ) as m(op,tabelas) loop
  foreach t in array string_to_array(r.tabelas,' ') loop
   execute format('create trigger acesso_operacao before insert or update or delete on public.%I for each row execute function private.validar_operacao_local(%L)',t,r.op);
  end loop;
 end loop;
end$$;
notify pgrst,'reload schema';
commit;
select count(*) as tabelas_protegidas from pg_trigger where tgname='acesso_operacao';
