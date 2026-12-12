begin;

create table public.plano_contas_gerencial (
  codigo text primary key,
  pai_codigo text references public.plano_contas_gerencial(codigo),
  nome text not null check (btrim(nome) <> ''),
  sinal smallint not null check (sinal in (-1, 0, 1)),
  analitica boolean not null,
  check (not analitica or sinal <> 0),
  check (codigo ~ '^[1-6](\.[0-9]{2})*$'),
  check (pai_codigo is not distinct from nullif(regexp_replace(codigo, '\.?[^.]+$', ''), ''))
);
create index plano_contas_gerencial_pai on public.plano_contas_gerencial(pai_codigo);
alter table public.plano_contas_gerencial enable row level security;
revoke all on public.plano_contas_gerencial from anon, authenticated;
grant select on public.plano_contas_gerencial to authenticated;
grant update(nome) on public.plano_contas_gerencial to authenticated;
create policy plano_contas_leitura on public.plano_contas_gerencial for select to authenticated
  using ((select private.tem_permissao('financeiro')));
create policy plano_contas_edicao on public.plano_contas_gerencial for update to authenticated
  using ((select private.tem_permissao('administracao')))
  with check ((select private.tem_permissao('administracao')));

insert into public.plano_contas_gerencial(codigo,pai_codigo,nome,sinal,analitica) values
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
  ('6.02.03','6.02','Multas Ambientais, de Trânsito ou Fiscais',-1,true);

insert into public.centros_custo(codigo,nome) values
  ('CC-01','Unidade de Negócio: Alevinos'),
  ('CC-02','Unidade de Negócio: Rações e Suplementos'),
  ('CC-03','Unidade de Negócio: Equipamentos e Acessórios'),
  ('CC-04','Comercial e Atendimento Técnico'),
  ('CC-05','Logística e Entregas'),
  ('CC-06','Administrativo e Estrutura da Loja')
on conflict do nothing;

alter table public.classificacoes_dre
  add column conta_gerencial text references public.plano_contas_gerencial(codigo);
alter table public.categorias_financeiras
  add column conta_gerencial text references public.plano_contas_gerencial(codigo),
  add column compra_estoque boolean not null default false,
  add check (not compra_estoque or conta_gerencial is null);

create function private.validar_conta_gerencial() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.conta_gerencial is not null and not exists (
    select from public.plano_contas_gerencial where codigo=new.conta_gerencial and analitica
  ) then raise exception 'Selecione uma conta analítica.'; end if;
  return new;
end;
$$;
create trigger validar_conta_gerencial before insert or update of conta_gerencial
on public.classificacoes_dre for each row execute function private.validar_conta_gerencial();
create trigger validar_conta_gerencial before insert or update of conta_gerencial
on public.categorias_financeiras for each row execute function private.validar_conta_gerencial();

insert into public.classificacoes_dre(codigo,nome,grupo,conta_gerencial)
select 'plano-'||codigo,nome,case left(codigo,1) when '2' then 'impostos' else 'administrativo' end,codigo
from public.plano_contas_gerencial where analitica and sinal=-1
on conflict do nothing;
update public.categorias_financeiras set conta_gerencial=case nome
  when 'Água Sanepar' then '4.02.03' when 'Internet' then '4.02.03'
  when 'Energia Copel' then '4.02.03' when 'Contabilidade' then '4.02.05'
  when 'Tarifa bancária' then '5.02.01' end
where nome in ('Água Sanepar','Internet','Energia Copel','Contabilidade','Tarifa bancária');

create table public.classificacao_produto_dre (
  categoria public.categoria_produto primary key,
  receita text not null references public.plano_contas_gerencial(codigo) check (receita in ('1.01','1.02','1.03')),
  cmv text not null references public.plano_contas_gerencial(codigo) check (cmv in ('3.01','3.02','3.03')),
  centro_id uuid not null references public.centros_custo(id)
);
insert into public.classificacao_produto_dre
select mapa.categoria::public.categoria_produto, mapa.receita, mapa.cmv, centro.id
from (values ('alevinos','1.01','3.01','CC-01'),('racao','1.02','3.02','CC-02'),
  ('equipamentos','1.03','3.03','CC-03'),('bazar','1.03','3.03','CC-03')) mapa(categoria,receita,cmv,centro)
join public.centros_custo centro on centro.codigo=mapa.centro;
alter table public.classificacao_produto_dre enable row level security;
revoke all on public.classificacao_produto_dre from anon,authenticated;
grant select,insert,update on public.classificacao_produto_dre to authenticated;
create policy class_produto_leitura on public.classificacao_produto_dre for select to authenticated
  using ((select private.tem_permissao('financeiro')));
create policy class_produto_insert on public.classificacao_produto_dre for insert to authenticated
  with check ((select private.tem_permissao('administracao')));
create policy class_produto_update on public.classificacao_produto_dre for update to authenticated
  using ((select private.tem_permissao('administracao'))) with check ((select private.tem_permissao('administracao')));

create table private.dre_venda_itens (
  item_id uuid primary key,
  venda_id uuid not null references public.vendas(id),
  competencia date not null,
  cancelada_em date,
  receita text references public.plano_contas_gerencial(codigo),
  cmv text references public.plano_contas_gerencial(codigo),
  centro_id uuid references public.centros_custo(id),
  bruto numeric not null,
  desconto numeric not null,
  custo numeric not null,
  taxa numeric not null,
  custo_ausente boolean not null
);
create index dre_venda_itens_competencia on private.dre_venda_itens(competencia);
create index dre_venda_itens_cancelada on private.dre_venda_itens(cancelada_em) where cancelada_em is not null;
create index dre_venda_itens_venda on private.dre_venda_itens(venda_id);

create function private.atualizar_custo_compra() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- O movimento anterior já atualizou e travou o saldo do produto.
  if new.tipo='entrada' and new.venda_id is null and new.custo_unitario > 0 then
    update public.produtos set custo_medio=case when estoque_atual<=new.quantidade then new.custo_unitario
      else ((estoque_atual-new.quantidade)*custo_medio+new.quantidade*new.custo_unitario)/estoque_atual end
    where id=new.produto_id;
  end if;
  return new;
end;
$$;
create trigger zz_custo_compra after insert on public.movimentacoes_estoque
for each row execute function private.atualizar_custo_compra();

create function private.registrar_dre_venda() returns trigger
language plpgsql security definer set search_path='' as $$
declare taxas numeric;
begin
  if new.status='pedido_confirmado' and old.status is distinct from new.status then
    select coalesce(sum(valor_taxa),0) into taxas from public.financeiro
      where venda_id=new.id and status<>'cancelado';
    insert into private.dre_venda_itens(item_id,venda_id,competencia,receita,cmv,centro_id,bruto,desconto,custo,taxa,custo_ausente)
    with itens as (
      select i.*, p.custo_medio, m.receita,m.cmv,m.centro_id,
        sum(i.total_item) over(order by i.id) acumulado, sum(i.total_item) over() total_itens,
        row_number() over(order by i.id) posicao
      from public.itens_venda i join public.produtos p on p.id=i.produto_id
      left join public.classificacao_produto_dre m on m.categoria=p.categoria
      where i.venda_id=new.id
    ), pesos as (
      select *, case when total_itens>0 then acumulado/total_itens else 1 end peso,
        case when total_itens>0 then (acumulado-total_item)/total_itens when posicao=1 then 0 else 1 end anterior
      from itens
    )
    select id,new.id,new.data_venda,receita,cmv,centro_id,
      total_item+coalesce(desconto,0)+round(new.frete_valor*peso,2)-round(new.frete_valor*anterior,2),
      coalesce(desconto,0),round(quantidade*custo_medio,2),
      round(taxas*peso,2)-round(taxas*anterior,2),custo_medio<=0
    from pesos;
  elsif new.status='cancelada' and old.status='pedido_confirmado' then
    update private.dre_venda_itens set cancelada_em=(now() at time zone 'America/Sao_Paulo')::date
      where venda_id=new.id and cancelada_em is null;
  end if;
  return new;
end;
$$;
create trigger zz_dre_venda after update of status on public.vendas
for each row execute function private.registrar_dre_venda();

create function public.dados_dre_gerencial(p_inicio date,p_fim date,p_centro uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
  if not (select private.tem_permissao('financeiro')) then raise exception 'Acesso restrito ao Financeiro.'; end if;
  if p_inicio is null or p_fim is null or p_inicio>p_fim then raise exception 'Período inválido.'; end if;
  with vendas as (
    select * from private.dre_venda_itens
    where (p_centro is null or centro_id=p_centro)
      and (competencia between p_inicio and p_fim or cancelada_em between p_inicio and p_fim)
  ), titulos as (
    select f.*, coalesce(d.conta_gerencial,c.conta_gerencial) conta
    from public.financeiro f
    left join public.classificacoes_dre d on d.id=f.classificacao_dre_id
    left join public.categorias_financeiras c on c.id=f.categoria_id or (f.categoria_id is null and c.codigo=f.categoria)
    where f.venda_id is null and f.status<>'cancelado' and f.competencia between p_inicio and p_fim
      and (p_centro is null or f.centro_custo_id=p_centro)
      and not coalesce(c.compra_estoque,false)
  ), fatos as (
    select receita codigo,bruto valor from vendas where competencia between p_inicio and p_fim
    union all select '2.03',-desconto from vendas where competencia between p_inicio and p_fim
    union all select cmv,-custo from vendas where competencia between p_inicio and p_fim
    union all select '5.02.02',-taxa from vendas where competencia between p_inicio and p_fim
    union all select '2.02',-(bruto-desconto) from vendas where cancelada_em between p_inicio and p_fim
    union all select cmv,custo from vendas where cancelada_em between p_inicio and p_fim
    union all select case when a.sinal=case when t.tipo='pagar' then -1 else 1 end then a.codigo end,
      case when t.tipo='pagar' then -t.valor_original else t.valor_original end
      from titulos t left join public.plano_contas_gerencial a on a.codigo=t.conta
    union all select '3.04',-l.prejuizo from public.perdas_operacionais l where p_centro is null
      and l.competencia between p_inicio and p_fim
  ), totais as (select codigo,sum(valor) valor from fatos group by codigo)
  select jsonb_build_object(
    'contas',(select jsonb_agg(jsonb_build_object('codigo',a.codigo,'pai_codigo',a.pai_codigo,'nome',a.nome,
      'analitica',a.analitica,'valor',coalesce(t.valor,0)) order by a.codigo)
      from public.plano_contas_gerencial a left join totais t on t.codigo=a.codigo),
    'pendente',coalesce((select valor from totais where codigo is null),0),
    'custos_ausentes',(select count(*) from vendas where custo_ausente),
    'itens_sem_classificacao',(select count(*) from vendas where receita is null),
    'titulos_sem_classificacao',(select count(*) from titulos t where not exists (
      select from public.plano_contas_gerencial a where a.codigo=t.conta
        and a.sinal=case when t.tipo='pagar' then -1 else 1 end))
  ) into resultado;
  return resultado;
end;
$$;
revoke all on function public.dados_dre_gerencial(date,date,uuid) from public,anon,authenticated;
grant execute on function public.dados_dre_gerencial(date,date,uuid) to authenticated;

commit;
