begin;

insert into public.plano_contas_gerencial(codigo, pai_codigo, nome, sinal, analitica)
values
  ('1.04', '1', 'Receita de Revenda de Pescados', 1, true),
  ('3.05', '3', 'CMV — Pescados', -1, true);

alter table public.classificacao_produto_dre
  drop constraint classificacao_produto_dre_receita_check,
  drop constraint classificacao_produto_dre_cmv_check,
  add check (receita in ('1.01','1.02','1.03','1.04')),
  add check (cmv in ('3.01','3.02','3.03','3.05'));

alter table public.produtos
  drop constraint produtos_dre_receita_check,
  drop constraint produtos_dre_cmv_check,
  add check (dre_receita in ('1.01','1.02','1.03','1.04')),
  add check (dre_cmv in ('3.01','3.02','3.03','3.05'));

insert into public.centros_custo(codigo, nome)
values ('CC-07', 'Unidade de Negócio: Pescados');

insert into public.classificacao_produto_dre(categoria, receita, cmv, centro_id)
select 'peixaria', '1.04', '3.05', id
from public.centros_custo where codigo = 'CC-07';

insert into public.classificacoes_dre(codigo, nome, grupo, conta_gerencial)
select 'plano-' || codigo, nome, 'administrativo', codigo
from public.plano_contas_gerencial where codigo = '3.05';

commit;
