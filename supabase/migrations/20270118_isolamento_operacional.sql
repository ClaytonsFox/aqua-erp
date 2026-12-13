begin;
set local lock_timeout='5s';
set local search_path=public,pg_catalog;
do $$begin
 if not exists(select from empresas where cadastro_original=1 and nome='AquaERP - HOMOLOGACAO')
 or (select count(*) from empresas)<>2 or exists(select from vendas)
 or exists(select from produtos) or exists(select from financeiro)
 then raise exception 'Requer homologação da fase 3 sem movimentos'; end if;
end$$;

-- Somente o provisionamento interno define a empresa operacional nesta etapa.
create table private.contexto_operacional(
 usuario_id uuid primary key, empresa_id uuid not null,
 foreign key(empresa_id,usuario_id) references public.empresa_usuarios(empresa_id,usuario_id) on delete cascade
);
alter table private.contexto_operacional enable row level security;
revoke all on private.contexto_operacional from public,anon,authenticated;
insert into private.contexto_operacional
 select v.usuario_id,v.empresa_id from empresa_usuarios v join empresas e on e.id=v.empresa_id
 where e.cadastro_original=1 and v.ativo;

create function private.empresa_atual() returns uuid language sql stable security definer set search_path='' as $$
 select c.empresa_id from private.contexto_operacional c join public.usuarios u on u.id=c.usuario_id
 where c.usuario_id=auth.uid() and private.perfil_empresa(c.empresa_id)=u.nivel_acesso
$$;
create function private.membro_atual(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.empresa_usuarios where usuario_id=p_id and empresa_id=private.empresa_atual())
$$;
revoke all on function private.empresa_atual(),private.membro_atual(uuid) from public,anon;
create role aqua_operacao nologin noinherit nobypassrls;
grant aqua_operacao to current_user;
grant usage on schema auth,private,public to aqua_operacao;
grant execute on function auth.uid() to aqua_operacao;
grant execute on function private.empresa_atual(),private.membro_atual(uuid) to authenticated,aqua_operacao;
grant execute on function private.numerar_documento(uuid,text) to aqua_operacao;
grant select on usuarios to aqua_operacao;
alter table usuarios enable row level security;
create policy ler_equipe on usuarios for select to aqua_operacao using(true);
create policy escopo_equipe on usuarios as restrictive for select
 using(id=auth.uid() or private.membro_atual(id));
-- Impede alterações globais de perfis pelo painel das empresas.
create policy proteger_perfil_global on usuarios as restrictive for update to authenticated using(false);
revoke execute on function public.excluir_usuario_sem_vinculos(uuid,uuid) from public,anon,authenticated;

revoke execute on function public.atender_pre_venda_cartao(uuid,uuid,integer,text,uuid,integer),
 public.atender_pre_venda_financeiro(uuid,uuid,integer,text,text,uuid) from public,anon,authenticated;

create temporary table alvos_fase4(t regclass primary key) on commit drop;
insert into alvos_fase4 select unnest(array[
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
 'public.user_dashboard_preferences'
]::regclass[]);
do $$
declare r record; origem uuid;
begin
 select id into strict origem from empresas where cadastro_original=1;
 for r in select t from alvos_fase4 loop
   execute format('alter table %s add column empresa_id uuid not null default %L references public.empresas(id)',r.t,origem);
   execute format('alter table %s alter column empresa_id set default private.empresa_atual(), enable row level security',r.t);
   execute format('create index on %s(empresa_id)',r.t);
   execute format('grant select,insert,update,delete on %s to aqua_operacao',r.t);
   execute format('create policy operacao_interna on %s to aqua_operacao using(true) with check(true)',r.t);
   execute format('create policy escopo_empresa on %s as restrictive using(empresa_id=(select private.empresa_atual())) with check(empresa_id=(select private.empresa_atual()))',r.t);
 end loop;
end$$;

-- O id local 1 identifica o emitente dentro de cada empresa.
alter table empresas drop constraint empresas_cadastro_original_fkey;
alter table empresa drop constraint empresa_pkey, add primary key(empresa_id,id);
alter table empresas add foreign key(id,cadastro_original) references empresa(empresa_id,id);
create or replace function private.sincronizar_nome_empresa() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.empresas set nome=coalesce(nullif(btrim(new.nome_fantasia),''),new.razao_social)
 where id=new.empresa_id;
 return new;
end$$;
insert into empresa(empresa_id,razao_social) select id,nome from empresas where cadastro_original is null;

-- Conserva os nomes e ações das FKs, inclusive as chaves compostas do CRM.
create temporary table pares_fase4 on commit drop as
 select conrelid::regclass filho,confrelid::regclass pai,conname,pg_get_constraintdef(oid) def,
 (select string_agg(quote_ident(attname),',' order by pos) from unnest(confkey) with ordinality k(num,pos)
 join pg_attribute on attrelid=confrelid and attnum=num) cols
 from pg_constraint where contype='f' and conrelid in(select t from alvos_fase4)
 and confrelid in(select t from alvos_fase4);
do $$declare r record;
begin
 for r in select distinct pai,cols from pares_fase4 loop
   execute format('create unique index on %s (empresa_id,%s)',r.pai,r.cols);
 end loop;
 for r in select * from pares_fase4 loop
   execute format('alter table %s drop constraint %I, add constraint %I %s',r.filho,r.conname,r.conname,
    replace(replace(r.def,'FOREIGN KEY (','FOREIGN KEY (empresa_id,'),') REFERENCES '||r.pai||'(',') REFERENCES '||r.pai||'(empresa_id,'));
 end loop;
end$$;

-- Atribuições e autoria devem pertencer à equipe da empresa.
do $$declare r record;
begin
 for r in select conrelid::regclass t,a.attname from pg_constraint c
 join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
 where c.contype='f' and c.confrelid in('public.usuarios'::regclass,'auth.users'::regclass)
 and c.conrelid in(select t from alvos_fase4) loop
  execute format('alter table %s add foreign key (empresa_id,%I) references public.empresa_usuarios(empresa_id,usuario_id)',r.t,r.attname);
 end loop;
end$$;

-- Nomes, códigos e documentos podem ser reutilizados em empresas diferentes.
do $$declare r record;
begin
 for r in select conrelid::regclass t,conname,pg_get_constraintdef(oid) def from pg_constraint
 where conrelid in(select t from alvos_fase4) and
 ((contype='u' and pg_get_constraintdef(oid) in ('UNIQUE (user_id)','UNIQUE (codigo)','UNIQUE (numero)','UNIQUE (nome)'))
 or (contype='p' and conrelid in ('public.plano_contas_gerencial'::regclass,'public.classificacao_produto_dre'::regclass,
 'private.pre_venda_participantes'::regclass,'private.expedicao_servicos'::regclass))) loop
   execute format('alter table %s drop constraint %I, add constraint %I %s',r.t,r.conname,r.conname,replace(r.def,'(','(empresa_id,'));
 end loop;
 for r in select indexrelid::regclass idx,pg_get_indexdef(indexrelid) def from pg_index
 where indrelid in(select t from alvos_fase4) and indexrelid::regclass::text in
 ('categorias_financeiras_nome','centros_custo_nome','classificacoes_dre_nome','clientes_fornecedores_cpf_cnpj_unico',
 'formas_pagamento_nome','pre_venda_chave_envio') loop
   execute format('drop index %s',r.idx);
   execute replace(r.def,' USING btree (',' USING btree (empresa_id,');
 end loop;
end$$;

create or replace function private.numerar_compra() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.compras_codigos(compra_id,numero)
 values(new.id,private.numerar_documento(private.empresa_atual(),'compra'));
 return new;
end$$;
create or replace function private.gerar_codigo_interno_produto() returns trigger language plpgsql security definer set search_path='' as $$
declare n text;
begin
 if nullif(btrim(new.codigo),'') is not null then return new; end if;
 loop
   n:=private.numerar_documento(private.empresa_atual(),'produto')::text;
   new.codigo:='PRD-'||lpad(n,greatest(6,length(n)),'0');
   exit when not exists(select from public.produtos where codigo=new.codigo);
 end loop;
 return new;
end$$;
create function private.numero_operacao() returns trigger language plpgsql security definer set search_path='' as $$
begin
 new.numero:=private.numerar_documento(private.empresa_atual(),tg_argv[0]);
 return new;
end$$;
revoke all on function private.numero_operacao() from public,anon,authenticated;
alter table vendas alter column numero drop identity;
alter table pre_vendas alter column numero drop identity;
create trigger atribuir_numero before insert on vendas for each row execute function private.numero_operacao('venda');
create trigger atribuir_numero before insert on pre_vendas for each row execute function private.numero_operacao('pre_venda');

-- Funções de negócio executam sem propriedade das tabelas e sem BYPASSRLS.
grant create on schema public,private to aqua_operacao;
do $$declare r record;
begin
 for r in select p.oid::regprocedure f,p.prosecdef from pg_proc p join pg_namespace n on p.pronamespace=n.oid
 where n.nspname||'.'||p.proname=any(array[
 'private.acesso_piloto_pre_venda',
 'private.acesso_servico_expedicao',
 'private.aplicar_plano_repasse_cartao',
 'private.areas_efetivas',
 'private.baixar_titulo_financeiro',
 'private.conciliar_movimento',
 'private.converter_pre_venda_pagamento',
 'private.crm_agendar_ciclo',
 'private.crm_validar_etapa',
 'private.dia_util_bancario',
 'private.eh_administrador',
 'private.enfileirar_expedicao',
 'private.gerar_codigo_interno_produto',
 'private.gerar_repasses_aprovados',
 'private.inicializar_valor_estoque',
 'private.numerar_compra',
 'private.proteger_cancelamento',
 'private.proteger_classificacao_produto_dre',
 'private.proteger_e_auditar_acessos',
 'private.proteger_lote_pre_vendas',
 'private.proteger_saldo_lotes',
 'private.proteger_saldo_negativo_direto',
 'private.proteger_saldo_pre_vendas',
 'private.registrar_auditoria_financeira',
 'private.registrar_cartao_pre_venda',
 'private.registrar_dre_venda',
 'private.reservado_pre_venda',
 'private.somar_dias_uteis_bancarios',
 'private.tem_permissao',
 'private.titulo_compativel',
 'private.usuario_ativo',
 'private.validar_conta_gerencial',
 'private.validar_modalidade_cartao',
 'private.validar_preco_item_venda',
 'private.validar_produto_ativo_na_venda',
 'private.validar_revisao_venda',
 'private.vincular_categoria_financeira',
 'private.vincular_classificacao_financeira',
 'private.vincular_forma_baixa',
 'public.acesso_app_vendas',
 'public.adquirentes_para_venda',
 'public.aplicar_movimentacao_estoque',
 'public.atender_pre_venda_cartao',
 'public.atender_pre_venda_financeiro',
 'public.atualizar_transporte_pre_venda',
 'public.baixar_titulo_financeiro',
 'public.buscar_clientes_app',
 'public.cadastrar_cliente_app',
 'public.caixa_cartao',
 'public.cancelar_pre_venda',
 'public.cancelar_venda_integral',
 'public.comprovante_para_impressao',
 'public.conciliar_extrato',
 'public.conciliar_extrato_automatico',
 'public.conciliar_repasses_cartao',
 'public.conferir_impressao_expedicao',
 'public.configurar_dre_produto',
 'public.confirmar_envio_expedicao',
 'public.confirmar_pagamento_cartao',
 'public.consulta_financeira_app',
 'public.converter_pre_venda',
 'public.criar_titulo_parcelado',
 'public.crm_converter_proposta',
 'public.crm_registrar_evento',
 'public.crm_responsaveis',
 'public.crm_salvar_proposta',
 'public.dados_dre_gerencial',
 'public.dados_perdas_operacionais',
 'public.dados_relatorios_estoque',
 'public.dados_relatorios_financeiros',
 'public.dados_relatorios_vendas',
 'public.definir_atualizado_em',
 'public.definir_produto_app_vendas',
 'public.definir_saldo_lote_operacional',
 'public.desfazer_conciliacao',
 'public.desfazer_repasses_cartao',
 'public.detalhar_compra',
 'public.estornar_baixa_financeira',
 'public.estornar_transferencia_financeira',
 'public.expirar_pre_vendas',
 'public.filtros_relatorios_vendas',
 'public.historico_compras',
 'public.historico_gestao_usuarios',
 'public.importar_extrato',
 'public.lancar_movimento_extrato',
 'public.listar_repasses_cartao',
 'public.pagamentos_cartao_das_vendas',
 'public.painel_financeiro',
 'public.parcelar_titulo_financeiro',
 'public.preparar_revisao_venda',
 'public.processar_status_venda',
 'public.recalcular_totais_venda',
 'public.receber_cartao_integral',
 'public.recuperar_pedido_app',
 'public.registrar_compra_boletos',
 'public.registrar_lancamento_caixa',
 'public.registrar_perda_operacional',
 'public.registrar_transferencia_financeira',
 'public.registrar_venda',
 'public.registrar_venda_com_validade',
 'public.registrar_venda_erp',
 'public.revisar_venda_erp',
 'public.salvar_pedido_app',
 'public.salvar_pre_venda',
 'public.salvar_produto_com_faixas',
 'public.salvar_titulo_financeiro',
 'public.titulos_para_conciliar',
 'public.tomar_ordem_expedicao',
 'public.total_perdas_operacionais',
 'public.travar_pre_venda_caixa',
 'public.vendas_cartao_a_receber',
 'private.numero_operacao'
 ]) loop
   execute format('grant execute on function %s to aqua_operacao',r.f);
   if r.prosecdef then execute format('alter function %s owner to aqua_operacao',r.f); end if;
 end loop;
end$$;
revoke create on schema public,private from aqua_operacao;
notify pgrst,'reload schema';
commit;
select count(*) as tabelas_isoladas from pg_policies where policyname='escopo_empresa';
