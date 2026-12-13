begin;
set local lock_timeout='5s';
do $$begin
 if to_regclass('private.trilha_empresa') is null or not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 then raise exception 'Requer a homologação da fase 9'; end if;
end$$;

create table private.copias_empresa(
 id uuid primary key default gen_random_uuid(),empresa_id uuid not null references public.empresas,
 criada timestamptz not null default clock_timestamp(),autor uuid,diaria boolean not null,
 conteudo text not null,resumo text not null,bytes bigint not null,linhas bigint not null,
 verificada timestamptz
);
create index copias_por_empresa on private.copias_empresa(empresa_id,criada desc);
create table private.rotina_copias(
 empresa_id uuid primary key references public.empresas, tentativa timestamptz not null, sucesso boolean not null
);
alter table private.copias_empresa enable row level security;
alter table private.rotina_copias enable row level security;
revoke all on private.copias_empresa,private.rotina_copias from public,anon,authenticated,aqua_operacao;

create function private.tabelas_copia() returns text[] language sql immutable set search_path='' as $$
 select array[
  'public.pre_vendas',
  'public.extratos_linhas',
  'public.financeiro',
  'public.vendas',
  'public.expedicao_fila',
  'private.cancelamentos_venda',
  'private.compras_revenda',
  'private.conciliacao_repasse_cartao',
  'private.dre_venda_itens',
  'private.expedicao_servicos',
  'private.historico_acessos',
  'private.pagamentos_cartao_confirmados',
  'private.pre_venda_participantes',
  'public.adquirentes_cartoes',
  'public.auditoria_financeira',
  'public.campanhas_vendas_app',
  'public.categorias_financeiras',
  'public.centros_custo',
  'public.classificacao_produto_dre',
  'public.classificacoes_dre',
  'public.clientes_fornecedores',
  'public.comissoes_vendas_app',
  'public.compras_codigos',
  'public.conciliacoes_desfeitas',
  'public.contas_financeiras',
  'public.crm_chamados',
  'public.crm_contatos',
  'public.crm_etapas',
  'public.crm_eventos_pedido',
  'public.crm_funis',
  'public.crm_interacoes',
  'public.crm_leads',
  'public.crm_oportunidades',
  'public.crm_pos_venda_ciclos',
  'public.crm_proposta_itens',
  'public.crm_propostas',
  'public.crm_propriedades',
  'public.crm_tanques',
  'public.crm_tarefas',
  'public.empresa',
  'public.extratos_importados',
  'public.financeiro_baixas',
  'public.formas_pagamento',
  'public.itens_venda',
  'public.lotes_operacionais_estoque',
  'public.movimentacoes_estoque',
  'public.perdas_operacionais',
  'public.plano_contas_gerencial',
  'public.pre_venda_itens',
  'public.produto_faixas_preco',
  'public.produtos',
  'public.transferencias_financeiras',
  'public.user_dashboard_preferences',
  'public.empresa_usuarios',
  'public.configuracoes_empresa',
  'private.sequencias_empresa',
  'private.perfis_locais',
  'private.equipe_local',
  'private.trilha_empresa'
 ]::text[]
$$;

-- Uma instrução estável compartilha o mesmo retrato para todas as tabelas.
create function private.retrato_empresa(e uuid) returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare t text; dados jsonb:='{}'; linhas jsonb; colunas jsonb;
begin
 foreach t in array private.tabelas_copia() loop
  execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]'') from %s r where empresa_id=$1',t::regclass)
  into linhas using e;
  select jsonb_object_agg(attname,format_type(atttypid,atttypmod)) into colunas from pg_attribute
   where attrelid=t::regclass and attnum>0 and not attisdropped;
  dados:=dados||jsonb_build_object(t,jsonb_build_object('colunas',colunas,'linhas',linhas));
 end loop;
 return jsonb_build_object('versao',1,'empresa',e,'codigo',(select codigo from public.empresas where id=e),
  'instante',statement_timestamp(),'tabelas',dados);
end$$;

create function private.criar_copia(e uuid,automatico boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare doc jsonb; arq text; cid uuid; n bigint;
begin
 if not pg_try_advisory_xact_lock(hashtextextended(e::text,10)) then raise exception 'Cópia em andamento'; end if;
 if automatico then
  select id into cid from private.copias_empresa where empresa_id=e and diaria and
   (criada at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date;
  if found then return cid; end if;
 elsif exists(select from private.copias_empresa where empresa_id=e and not diaria and criada>now()-interval '5 minutes') then
  raise exception 'Aguarde cinco minutos entre cópias manuais';
 end if;
 doc:=private.retrato_empresa(e);
 select sum(jsonb_array_length(value->'linhas')) into n from jsonb_each(doc->'tabelas');
 arq:=doc::text;
 insert into private.copias_empresa(empresa_id,diaria,autor,conteudo,resumo,bytes,linhas)
 values(e,automatico,case when not automatico then auth.uid() end,arq,encode(sha256(convert_to(arq,'UTF8')),'hex'),octet_length(arq),n)
 returning id into cid;
 insert into private.trilha_empresa(empresa_id,autor,modulo,tabela,acao,registro,mudancas)
 values(e,case when not automatico then auth.uid() end,'Backups','copias_empresa','INSERT',cid::text,jsonb_build_object('registros',jsonb_build_array(null,n)));
 -- Preservar as 14 diárias e 5 manuais mais recentes, somente após nova gravação.
 delete from private.copias_empresa where id in (select id from private.copias_empresa where empresa_id=e and diaria=automatico
 order by criada desc offset (case when automatico then 14 else 5 end));
 return cid;
end$$;

create function private.rotina_diaria() returns void language plpgsql security definer set search_path='' as $$
declare e uuid; ok boolean;
begin
 for e in select id from public.empresas where ativa order by id loop
  begin
   perform private.criar_copia(e,true);
   ok:=true;
  exception when others then ok:=false; end;
  insert into private.rotina_copias values(e,clock_timestamp(),ok)
   on conflict(empresa_id) do update set tentativa=excluded.tentativa,sucesso=excluded.sucesso;
 end loop;
end$$;

-- Reconstitui cada relação sem executar os gatilhos de negócio ou escrever nos originais.
create function private.ensaiar_copia(e uuid,cid uuid) returns bigint language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare c private.copias_empresa; doc jsonb; t text; linhas jsonb; n bigint:=0; q bigint; destino text; colunas jsonb;
begin
 select * into strict c from private.copias_empresa where empresa_id=e and id=cid for update;
 if encode(sha256(convert_to(c.conteudo,'UTF8')),'hex')<>c.resumo then raise exception 'Integridade inválida'; end if;
 doc:=c.conteudo::jsonb;
 if doc->>'empresa' is distinct from e::text or doc->>'versao' is distinct from '1' then raise exception 'Cópia incompatível'; end if;
 foreach t in array private.tabelas_copia() loop
  linhas:=doc->'tabelas'->t->'linhas';
  select jsonb_object_agg(attname,format_type(atttypid,atttypmod)) into colunas from pg_attribute
   where attrelid=t::regclass and attnum>0 and not attisdropped;
  if doc->'tabelas'->t->'colunas' is distinct from colunas or jsonb_typeof(linhas) is distinct from 'array'
   or exists(select from jsonb_array_elements(linhas) r where r->>'empresa_id' is distinct from e::text)
  then raise exception 'Estrutura ou empresa incompatível'; end if;
  destino:='ensaio_'||replace(gen_random_uuid()::text,'-','');
  execute format('create temporary table %I (like %s including constraints including indexes) on commit drop',destino,t::regclass);
  execute format('insert into pg_temp.%I select * from jsonb_populate_recordset(null::%s,$1)',destino,t::regclass) using linhas;
  get diagnostics q=row_count;
  if q<>jsonb_array_length(linhas) then raise exception 'Contagem incorreta'; end if;
  n:=n+q;
 end loop;
 if c.linhas<>n then raise exception 'Total incorreto'; end if;
 update private.copias_empresa set verificada=clock_timestamp() where id=cid;
 return n;
end$$;

create function public.continuidade_empresa(p_acao text default 'listar',p_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e uuid:=private.empresa_atual(); resultado jsonb; agendada boolean:=false;
begin
 if private.perfil_empresa(e) is distinct from 'administrador' then raise exception 'Acesso restrito à administração'; end if;
 if p_acao='criar' then perform private.criar_copia(e,false);
 elsif p_acao in ('testar','baixar') then
  if not exists(select from private.copias_empresa where empresa_id=e and id=p_id) then raise exception 'Cópia indisponível'; end if;
  if p_acao='testar' then perform private.ensaiar_copia(e,p_id);
  else
   select jsonb_build_object('conteudo',conteudo,'resumo',resumo) into strict resultado
    from private.copias_empresa where empresa_id=e and id=p_id;
  end if;
  insert into private.trilha_empresa(empresa_id,autor,modulo,tabela,acao,registro,mudancas)
   values(e,auth.uid(),'Backups','copias_empresa',p_acao,p_id::text,'{}');
  if resultado is not null then return resultado; end if;
 elsif p_acao is distinct from 'listar' then raise exception 'Operação inválida'; end if;
 if to_regclass('cron.job') is not null then
  execute 'select exists(select from cron.job where jobname=''aqua-hml-diaria'' and active)' into agendada;
 end if;
 return jsonb_build_object('empresa',e,'codigo',(select codigo from public.empresas where id=e),'agendada',agendada,
  'rotina',(select to_jsonb(r) from private.rotina_copias r where empresa_id=e),
  'copias',coalesce((select jsonb_agg(x order by criada desc) from (
   select id,criada,diaria,bytes,linhas,verificada,resumo from private.copias_empresa where empresa_id=e) x),'[]'));
end$$;
revoke all on function private.tabelas_copia(),private.retrato_empresa(uuid),private.criar_copia(uuid,boolean),private.rotina_diaria(),private.ensaiar_copia(uuid,uuid) from public,anon,authenticated,aqua_operacao;
revoke all on function public.continuidade_empresa(text,uuid) from public,anon,aqua_operacao;
grant execute on function public.continuidade_empresa(text,uuid) to authenticated;

do $$begin
 if exists(select from pg_available_extensions where name='pg_cron') then
  create extension if not exists pg_cron;
  perform cron.schedule('aqua-hml-diaria','0 6 * * *','select private.rotina_diaria()');
 end if;
end$$;
select private.rotina_diaria();
do $$begin
 if exists(select from private.rotina_copias where not sucesso) then raise exception 'Falha na primeira cópia'; end if;
end$$;
notify pgrst,'reload schema';
commit;
select count(*) as empresas_com_copia,to_regclass('cron.job') is not null as cron_disponivel from private.rotina_copias where sucesso;
