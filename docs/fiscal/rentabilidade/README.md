# XICOTTI Fiscal 1.0 · Confiabilidade dos indicadores gerenciais

Complemento do PR #13 para revisão do Albert. Apenas homologação isolada com dados fictícios. A migração 20270226 depende da 20270225. Nenhuma modificação operacional, apuração oficial, integração do PR #10, promoção ou início da Fase 4.4.

## Resultado executivo

| Operações do período | Quantidade | Valor nominal | Participação em quantidade | Participação em valor |
|---|---:|---:|---:|---:|
| Elegíveis | 12 | R$ 361,01 | 100% | 100% |
| Conciliadas | 5 | R$ 140,00 | 41,67% | 38,78% |
| Pendentes | 7 | R$ 221,01 | 58,33% | 61,22% |
| Canceladas | 0 | R$ 0,00 | fora da base | fora da base |
| Devolvidas integralmente | 0 | R$ 0,00 | fora da base | fora da base |

A cobertura é parcial. As cinco vendas cobertas somam R$ 70,00 de CMV histórico e geram R$ 29,45 de contribuição simulada e R$ 21,45 de resultado estimado. Não há inferência sobre os R$ 221,01 restantes. A prévia local é exclusivamente simulada. A versão salva informa cobertura completa, parcial ou sem cobertura, sempre com tributos simulados. A classificação de cancelamento, devolução integral e retorno pendente foi exercitada separadamente no motor.

![Painel autenticado](cobertura.png)

## Homologação visual

No Chrome, com Next.js local, Auth, PostgREST e PostgreSQL de laboratório, a conta administrativa entrou em /login, concluiu o redirecionamento e navegou para /empresa/fiscal. O teste consultou 21 e 22/12/2026, preencheu cinco vendas, preservou a versão, confirmou cinco produtos, agrupou por procedência, ordenou por margem percentual e confirmou dois grupos. Depois recarregou a página, consultou novamente o período e reabriu a versão pelo número. A sequência numérica dos pedidos depende do banco fictício.

[Login sem credenciais](login.png) · [Ranking por procedência](origens.png) · [Recuperação do histórico](historico.png)

## Reprodução

Com Node 26, execute node --test --test-concurrency=1 scripts/*.test.mjs em PGlite e repita com FISCAL_PG_LOCAL=1 no laboratório PostgreSQL descartável protegido. Passaram 124 e 132 testes respectivamente, além de ESLint e build Next local. Para repetir a captura com Chrome e Playwright disponíveis, use node scripts/rentabilidade-visual.cjs com FISCAL_SENHA_FICTICIA apenas no laboratório. O roteiro está vinculado à amostra de 22/12/2026 com as vendas 3, 4, 5, 9 e 10, aplicação em 127.0.0.1 na porta 3512 e gateway local na 35552. Requer essa massa pré-carregada e cria versões gerenciais.

## Conferência técnica

1. O servidor reconstrói a base com a sessão administrativa, rejeita alterações concorrentes e calcula as parcelas com numeric e maiores restos. A suíte compara cada grupo e cada valor, em centavos, com a prévia BigInt. O banco grava as linhas por fração, totais, cobertura, contexto documental, DRE consultada e identificador do motor 4.3.2. A tela reagrupa os centavos preservados. Versões 4.3.1 sem resultado congelado mostram a limitação, sem recálculo retroativo.
2. Cada item possui vínculo próprio. Produto, quantidade, unidade, canal, lotes e vigência precisam coincidir. O administrador declara a prova documental. O plano só é anterior se preceder o registro da venda e sua data comercial no fuso de São Paulo. O ensaio confirma o rótulo retrospectivo e dois vínculos independentes na venda composta. A ausência de vínculo mantém a comparação indisponível. Documento incompatível impede salvar a comparação.
3. A cobertura nominal segue a data da venda. O cancelamento ou a devolução integral exclui a operação do ranking. A DRE preserva a competência original e reconhece a reversão em sua própria data. As taxas permanecem na competência. O painel separa as despesas variáveis das conciliadas e o CMV líquido da DRE. Os R$ 365,01 brutos menos R$ 4,00 de descontos fecham com R$ 361,01. As baixas seguem a data de caixa, com estornos negativos. A ausência de baixas vinculadas permanece identificada. Perdas seguem a DRE e não são abatidas novamente da contribuição.
4. O teste de carga executa mil cálculos com numeração sintética sobre um modelo de venda conciliada. Os tempos de cada banco estão no [log de testes](resultados.txt). É uma medida do motor isolado. Não mede a latência de navegador com mil vendas distintas. O cenário visual não contém baixa financeira, cancelamento ou devolução em valor positivo. A suíte financeira e os casos sintéticos são complementares.
5. O PR #10 segue aberto em fix/fiscal-prerender, separado desta branch. O commit d3d9edd valida contas e adquirentes com dados positivos, seis perfis sob RLS e duas negativas SQL por perfil. Os privilégios do ensaio são locais à transação revertida. Os sete testes passaram. A integração continua dependente de decisão do proprietário.

## Memórias de cálculo originais
Lambari juvenil, venda 2. R$ 40,00 brutos, sem desconto, CMV histórico de R$ 20,00. Duas frações de mesma quantidade recebem R$ 10,00 de CMV cada. O fixo direto de produção de R$ 1,00 pertence à fração própria. Restam R$ 19,00 variáveis. Sem taxa, deduzem-se R$ 1,01 de comissão, R$ 0,50 comerciais, R$ 1,00 de entrega e R$ 2,00 simulados. Contribuição de R$ 16,49 (41,23%). Após o fixo de produção e R$ 1,00 de fixos indiretos, resultado de R$ 14,49. A margem planejada de 25,4144% fica separada. O vínculo fictício demonstra a comparação e não comprova planejamento anterior à venda.

O plano anterior foi gerado depois da venda e é uma comparação retrospectiva.

Congelado de revenda, venda 8. Receita de R$ 20,00, CMV variável de R$ 10,00, comissão de R$ 1,01, comercial de R$ 0,50, entrega de R$ 25,00 e simulação de R$ 1,00. Contribuição negativa de R$ 17,51. Após R$ 1,00 fixo, prejuízo estimado de R$ 18,51.
