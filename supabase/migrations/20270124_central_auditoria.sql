begin;
set local lock_timeout='5s';
do $$begin
 if to_regclass('private.eventos_perfis') is null or not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 then raise exception 'Requer a homologação da fase 8'; end if;
end$$;

create table private.trilha_empresa(
 id bigint generated always as identity primary key,
 empresa_id uuid not null, instante timestamptz not null default clock_timestamp(),
 autor uuid, nome text, modulo text not null, tabela text not null, acao text not null,
 registro text, referencia text, mudancas jsonb not null, legado boolean not null default false
);
create index trilha_periodo on private.trilha_empresa(empresa_id,instante desc,id desc);
create index trilha_autor on private.trilha_empresa(empresa_id,autor,instante desc);
alter table private.trilha_empresa enable row level security;
revoke all on private.trilha_empresa from public,anon,authenticated,aqua_operacao;

-- Só valores operacionais conhecidos. Para os demais campos, guardar apenas o nome.
create function private.diferencas_trilha(t text,a jsonb,b jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select coalesce(jsonb_object_agg(k,case when
  k=any('{status,ativo,tipo,quantidade,preco_unitario,total_item,total,subtotal,desconto,preco_venda,custo_medio,custo_unitario,valor_estoque,estoque_atual,estoque_minimo,saldo,data_venda,validade_orcamento,frete_valor,parcelas,permitir_estoque_negativo,valor,valor_original,valor_pago,valor_bruto,valor_liquido,valor_taxa,numero_parcela,principal,juros,multa,valor_efetivo,data_baixa,data_estorno,vencimento,pagamento,conciliado,competencia,data_movimentacao,valor_movimento,custo_total_compra,produto_id,compra_id,venda_id,cliente_id,financeiro_id,perfil,perfil_id,base,permissoes,validade_orcamento_dias,alerta_vencimento_dias,desconto_maximo,bloquear_inadimplente,autorizar_negativo,alertar_estoque,formato_venda,formato_baixa,cor}'::text[])
  or (k='nome' and t in ('produtos','perfis_locais'))
 then jsonb_build_array(a->k,b->k) else 'null'::jsonb end),'{}')
 from jsonb_object_keys(coalesce(a,'{}')||coalesce(b,'{}')) k
 where k not in ('empresa_id','id','criado_em','atualizado_em','atualizada_em','criado_por','revisao')
 and (a->k) is distinct from (b->k) and coalesce(nullif(b->k,'null'),nullif(a->k,'null')) is not null
$$;

create function private.gravar_trilha() returns trigger language plpgsql security definer set search_path='' as $$
declare a jsonb:=to_jsonb(old); b jsonb:=to_jsonb(new); r jsonb:=coalesce(b,a);
 u uuid:=auth.uid(); e uuid:=(r->>'empresa_id')::uuid; m text:=tg_argv[0]; d jsonb; ref text;
begin
 d:=private.diferencas_trilha(tg_table_name,a,b);
 if tg_op='UPDATE' and d='{}' then return null; end if;
 if tg_table_name='movimentacoes_estoque' and r->>'compra_id' is not null then m:='Compras'; end if;
 ref:=case when tg_table_name in ('vendas','pre_vendas') then '#'||(r->>'numero')
  when tg_table_name in ('compras_codigos','produtos') then r->>'codigo'
  when tg_table_name='perfis_locais' then r->>'nome'
  when tg_table_name in ('empresa_usuarios','equipe_local') then (select nome from public.contas_usuario where id=(r->>'usuario_id')::uuid)
  when tg_table_name='itens_venda' then (select '#'||numero from public.vendas where empresa_id=e and id=(r->>'venda_id')::uuid)
  else null end;
 insert into private.trilha_empresa(empresa_id,autor,nome,modulo,tabela,acao,registro,referencia,mudancas)
 values(e,u,(select nome from public.contas_usuario where id=u),m,tg_table_name,tg_op,
 coalesce(r->>'id',r->>'usuario_id',r->>'compra_id',r->>'produto_id',e::text),ref,d);
 return null;
end$$;
revoke all on function private.diferencas_trilha(text,jsonb,jsonb),private.gravar_trilha() from public,anon,authenticated,aqua_operacao;

do $$declare r record; t text;
begin
 for r in select * from (values
  ('Cadastros','clientes_fornecedores'),
  ('CRM','crm_chamados crm_contatos crm_etapas crm_eventos_pedido crm_funis crm_interacoes crm_leads crm_oportunidades crm_pos_venda_ciclos crm_proposta_itens crm_propostas crm_propriedades crm_tanques crm_tarefas'),
  ('Vendas','vendas itens_venda pre_vendas pre_venda_itens campanhas_vendas_app comissoes_vendas_app'),
  ('Expedição','expedicao_fila'),
  ('Estoque','produtos produto_faixas_preco movimentacoes_estoque lotes_operacionais_estoque perdas_operacionais'),
  ('Compras','compras_codigos'),
  ('Financeiro','financeiro financeiro_baixas transferencias_financeiras adquirentes_cartoes categorias_financeiras centros_custo classificacao_produto_dre classificacoes_dre contas_financeiras formas_pagamento plano_contas_gerencial'),
  ('Conciliação','extratos_importados extratos_linhas conciliacoes_desfeitas'),
  ('Configurações','empresa configuracoes_empresa'),
  ('Acessos','empresa_usuarios private.perfis_locais private.equipe_local')
 ) as m(modulo,tabelas) loop
  foreach t in array string_to_array(r.tabelas,' ') loop
   execute format('create trigger trilha_operacao after insert or update or delete on %s for each row execute function private.gravar_trilha(%L)',
    coalesce(to_regclass(case when t like 'private.%' then t else 'public.'||t end)::text,'inexistente'),r.modulo);
  end loop;
 end loop;
end$$;

insert into private.trilha_empresa(empresa_id,instante,autor,nome,modulo,tabela,acao,registro,mudancas,legado)
 select empresa_id,ocorrido_em,usuario_id,usuario_nome,'Financeiro',tabela,operacao,registro_id::text,
 private.diferencas_trilha(tabela,anterior,posterior),true from public.auditoria_financeira
 union all
 select empresa_id,instante,usuario_id,null,'Configurações','configuracoes_empresa','UPDATE',empresa_id::text,
 private.diferencas_trilha('configuracoes_empresa',anterior,atual)||case when mudou_logo then '{"logo":null}'::jsonb else '{}'::jsonb end,true from private.historico_configuracoes
 union all
 select empresa_id,instante,operador,null,'Acessos','empresa_usuarios','UPDATE',membro::text,
 jsonb_build_object('perfil',jsonb_build_array(anterior,novo)),true from private.alteracoes_perfil_empresa
 union all
 select empresa_id,instante,autor,null,'Acessos','perfis_locais',acao,coalesce(dados->>'membro',dados->>'id'),
 case when acao='atribuir' then jsonb_build_object('perfil_id',jsonb_build_array(null,dados->>'id')) else '{}'::jsonb end,true from private.eventos_perfis;

create function public.central_auditoria(p_inicio date default null,p_fim date default null,p_modulo text default null,
 p_autor text default null,p_acao text default null,p_cursor timestamptz default null,p_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e uuid:=private.empresa_atual();
begin
 if private.perfil_empresa(e) is distinct from 'administrador' then raise exception 'Acesso restrito à administração da empresa'; end if;
 if p_inicio>p_fim then raise exception 'Período inválido'; end if;
 return jsonb_build_object('empresa',e,
 'autores',coalesce((select jsonb_agg(x order by x.nome) from (
 select distinct on (t.autor) t.autor id,coalesce(t.nome,c.nome,'Usuário sem nome') nome from private.trilha_empresa t
 left join public.contas_usuario c on c.id=t.autor where t.empresa_id=e and t.autor is not null
 order by t.autor,t.instante desc,t.id desc) x),'[]'),
 'eventos',coalesce((select jsonb_agg(x order by x.instante desc,x.ordem desc) from (
 select t.id::text id,t.id ordem,t.instante,t.modulo,t.tabela,t.acao,t.registro,t.referencia,t.mudancas,t.legado,t.autor,
 coalesce(t.nome,c.nome,'Sem identificação') nome
 from private.trilha_empresa t left join public.contas_usuario c on c.id=t.autor
 where t.empresa_id=e and (p_modulo is null or t.modulo=p_modulo)
 and (p_autor is null or coalesce(t.autor::text,'sistema')=p_autor)
 and (p_acao is null or t.acao=p_acao)
 and (p_inicio is null or t.instante>=p_inicio::timestamp at time zone 'America/Sao_Paulo')
 and (p_fim is null or t.instante<(p_fim+1)::timestamp at time zone 'America/Sao_Paulo')
 and (p_cursor is null or (t.instante,t.id)<(p_cursor,p_id))
 order by t.instante desc,t.id desc limit 26) x),'[]'));
end$$;
revoke all on function public.central_auditoria(date,date,text,text,text,timestamptz,bigint) from public,anon,aqua_operacao;
grant execute on function public.central_auditoria(date,date,text,text,text,timestamptz,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
select count(*) as tabelas_auditadas from pg_trigger where tgname='trilha_operacao';
