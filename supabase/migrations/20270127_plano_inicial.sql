begin;
set local lock_timeout='5s';
do $$begin
 if to_regprocedure('private.iniciar_categoria_revenda()') is null or not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 then raise exception 'Requer a homologação com categoria inicial'; end if;
end$$;

-- Na criação pelo painel SaaS ainda não há sessão operacional na nova empresa.
create function private.validar_conta_da_empresa() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.conta_gerencial is not null and not exists (
   select from public.plano_contas_gerencial where empresa_id=new.empresa_id and codigo=new.conta_gerencial and analitica
 ) then raise exception 'Selecione uma conta analítica.'; end if;
 return new;
end$$;
revoke all on function private.validar_conta_da_empresa() from public,anon,authenticated,aqua_operacao;
create or replace trigger validar_conta_gerencial before insert or update of conta_gerencial,empresa_id
 on public.classificacoes_dre for each row execute function private.validar_conta_da_empresa();
create or replace trigger validar_conta_gerencial before insert or update of conta_gerencial,empresa_id
 on public.categorias_financeiras for each row execute function private.validar_conta_da_empresa();

-- Modelo original de 20261230 e 20270101. Preservar planos já implantados.
create function private.plano_inicial(e uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.plano_contas_gerencial where empresa_id=e) then return; end if;
 insert into public.plano_contas_gerencial(empresa_id,codigo,pai_codigo,nome,sinal,analitica)
 select e,codigo,pai,nome,sinal,analitica from (values
  ('1',null,'Receita Operacional Bruta',1,false),
  ('1.01','1','Receita de Revenda de Alevinos',1,true),
  ('1.02','1','Receita de Revenda de Rações e Suplementos',1,true),
  ('1.03','1','Receita de Revenda de Equipamentos e Acessórios',1,true),
  ('2',null,'Deduções da Receita Bruta',-1,false),
  ('2.01','2','Impostos sobre Vendas (DAS - Simples Nacional)',-1,true),
  ('2.02','2','Devoluções e Cancelamentos de Vendas',-1,true),
  ('2.03','2','Bonificações e Descontos Incondicionais',-1,true),
  ('3',null,'Custo da Mercadoria Vendida (CMV)',-1,false),
  ('3.01','3','CMV - Alevinos',-1,true),
  ('3.02','3','CMV - Rações e Suplementos',-1,true),
  ('3.03','3','CMV - Equipamentos e Acessórios',-1,true),
  ('3.04','3','Quebras e Mortalidade Operacional de Estoque',-1,true),
  ('4',null,'Despesas Operacionais',-1,false),
  ('4.01','4','Despesas com Vendas',-1,false),
  ('4.01.01','4.01','Comissões de Vendedores e Representantes',-1,true),
  ('4.01.02','4.01','Logística de Entrega',-1,true),
  ('4.01.03','4.01','Oxigênio e Embalagens de Transporte',-1,true),
  ('4.01.04','4.01','Marketing, Feiras Agropecuárias e Tráfego Pago',-1,true),
  ('4.02','4','Despesas Administrativas e Operacionais',-1,false),
  ('4.02.01','4.02','Pró-Labore e Salários Administrativos / Pátio',-1,true),
  ('4.02.02','4.02','Aluguel de Galpão/Área, Condomínio e IPTU/ITR',-1,true),
  ('4.02.03','4.02','Energia Elétrica, Água e Internet',-1,true),
  ('4.02.04','4.02','Softwares, Sistemas (ERP) e Licenças (GTA/Ambientais)',-1,true),
  ('4.02.05','4.02','Contabilidade, Jurídico e Consultoria Técnica',-1,true),
  ('4.02.06','4.02','Material de Escritório, Limpeza e Manutenção Predial',-1,true),
  ('5',null,'Resultado Financeiro',0,false),
  ('5.01','5','Receitas Financeiras',1,false),
  ('5.01.01','5.01','Rendimentos de Aplicações e Juros Recebidos',1,true),
  ('5.01.02','5.01','Descontos Obtidos de Fornecedores',1,true),
  ('5.02','5','Despesas Financeiras',-1,false),
  ('5.02.01','5.02','Tarifas Bancárias, Boletos e PIX',-1,true),
  ('5.02.02','5.02','Taxas de Maquininha (Cartão e Antecipação)',-1,true),
  ('5.02.03','5.02','Juros e Multas Pagos por Atraso',-1,true),
  ('6',null,'Resultado Extra Operacional',0,false),
  ('6.01','6','Receitas Extra Operacionais',1,false),
  ('6.01.01','6.01','Venda de Veículos, Tanques ou Equipamentos Usados',1,true),
  ('6.01.02','6.01','Indenizações e Reembolsos Eventuais',1,true),
  ('6.02','6','Despesas Extra Operacionais',-1,false),
  ('6.02.01','6.02','Mortalidade Extraordinária / Sinistros',-1,true),
  ('6.02.02','6.02','Baixa de Ativos / Equipamentos Danificados',-1,true),
  ('6.02.03','6.02','Multas Ambientais, de Trânsito ou Fiscais',-1,true),
  ('1.04', '1', 'Receita de Revenda de Pescados', 1, true),
  ('3.05', '3', 'CMV — Pescados', -1, true)
 ) m(codigo,pai,nome,sinal,analitica);
 insert into public.centros_custo(empresa_id,codigo,nome)
 select e,codigo,nome from (values
  ('CC-01','Unidade de Negócio: Alevinos'),
  ('CC-02','Unidade de Negócio: Rações e Suplementos'),
  ('CC-03','Unidade de Negócio: Equipamentos e Acessórios'),
  ('CC-04','Comercial e Atendimento Técnico'),
  ('CC-05','Logística e Entregas'),
  ('CC-06','Administrativo e Estrutura da Loja'),
  ('CC-07','Unidade de Negócio: Pescados')
 ) m(codigo,nome) on conflict do nothing;
 insert into public.classificacao_produto_dre(empresa_id,categoria,receita,cmv,centro_id)
 select e,m.categoria::public.categoria_produto,m.receita,m.cmv,c.id
 from (values ('alevinos','1.01','3.01','CC-01'),('racao','1.02','3.02','CC-02'),
  ('equipamentos','1.03','3.03','CC-03'),('bazar','1.03','3.03','CC-03'),('peixaria','1.04','3.05','CC-07')) m(categoria,receita,cmv,centro)
 join public.centros_custo c on c.empresa_id=e and c.codigo=m.centro and c.ativo
 on conflict do nothing;
 insert into public.classificacoes_dre(empresa_id,codigo,nome,grupo,conta_gerencial)
 select e,'plano-'||codigo,nome,case left(codigo,1) when '2' then 'impostos' else 'administrativo' end,codigo
 from public.plano_contas_gerencial where empresa_id=e and analitica and sinal=-1
 on conflict do nothing;
end$$;
create function private.preparar_plano_empresa() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.plano_inicial(new.empresa_id);
 return new;
end$$;
revoke all on function private.plano_inicial(uuid),private.preparar_plano_empresa() from public,anon,authenticated,aqua_operacao;
create trigger preparar_plano_empresa after insert on public.configuracoes_empresa for each row execute function private.preparar_plano_empresa();
do $$declare e uuid;
begin
 for e in select id from public.empresas loop perform private.plano_inicial(e); end loop;
end$$;
commit;
select count(distinct empresa_id) as empresas_com_plano,count(*) as contas_gerenciais from public.plano_contas_gerencial;
