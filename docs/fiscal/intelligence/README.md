# XICOTTI Intelligence · Fase fiscal 4.4

Branch feat/fiscal-fase-4-4, derivada de 9861004. Homologação exclusivamente local. PR #10 fora da cadeia. Para revisão do Albert e aprovação do proprietário. Sem integração em main ou implantação.

## Acesso

Entre com administrador ativo em Empresa → Fiscal → XICOTTI Intelligence. O proprietário acessa pelo perfil administrador existente. Não se concede acesso por cargo digitado. A página verifica o perfil e a função SQL exige identidade autenticada e private.eh_administrador(). A RPC é STABLE e não escreve nos módulos. A consulta exige exatamente uma linha em empresa, retorna seu identificador e não aceita empresa externa. A gestão de múltiplas empresas exigirá escopo por empresa nas tabelas e políticas de acesso antes de ativar outras unidades.

![Painel no computador](parcial.png)

## Indicadores e critérios

| Indicador | Fonte | Interpretação |
|---|---|---|
| Vendas e evolução | vendas, cancelamentos_venda | Somatório nominal de pedidos confirmados pela data da venda, sem cancelados ou devolvidos integralmente. Não é apuração fiscal. A série exibe dias com venda. |
| Fluxo líquido | financeiro_baixas, financeiro | Baixas efetivas de recebimentos menos pagamentos. Estornos têm sinal inverso pela data do estorno. Não representa saldo bancário. |
| Contas e vencidos | financeiro | Saldo original menos pago dos títulos abertos, parciais ou vencidos com vencimento no intervalo. Recebíveis positivos anteriores a hoje geram alerta. O saldo é atual, inclusive ao consultar vencimentos anteriores. |
| Custos, resultado e cobertura | private.margens, captura 4.3.2 | Última versão do intervalo exato. A comparação de evidências da captura e da DRE bloqueia estimativas desatualizadas. Cobertura por quantidade e valor. O CMV considera a parte conciliada e permanece sem filtro dimensional. |
| Contribuição, margem, ranking | Linhas por fração da mesma versão | Agregação dos centavos congelados. Percentual pela razão de somas, sem média de percentuais. Até dez grupos em ordem de contribuição. Valores negativos em destaque. Sem extrapolar parcelas pendentes. |
| Comparação documental | comparacoes da Fase 4.3 | Na fonte Contribuição, cada fração referencia o percentual do item vinculado e informa se o cenário é retrospectivo. Sem vínculo não há comparação. |
| Estoque | produtos ativos | Quantidade de cadastros e saldo atual por unidade no detalhe. Alerta para saldo menor ou igual ao mínimo cadastrado. |
| Produção | producao_comercial, lotes_comerciais, movimentacoes_estoque | Registros de produção própria com entrada datada no intervalo. O detalhe conserva unidades, sem somar unidades heterogêneas. |
| Perdas | perdas_operacionais | Eventos pela competência com prejuízo no detalhe. Não se deduz novamente o valor da margem. |
| Fiscal | fiscal_classificacoes | Produtos ativos sem classificação validada vigente hoje. Não certifica obrigações ou tributos. |

O período anterior tem igual duração e termina na véspera. Se faltar versão para uma das janelas, o painel mantém o indicador indisponível. Os filtros dimensionais são alternativos e atuam na contribuição, resultado estimado e respectivas frações. A cobertura se refere ao período inteiro. Travessão significa ausência de informação. A área Fontes pagina até 12 registros por vez e mostra o identificador de origem.

## Evidências fictícias

- [Cobertura parcial](parcial.png) em 22/12. Cinco de doze vendas conciliadas, R$ 140,00 de R$ 361,01. Contribuição simulada R$ 29,45 e resultado estimado R$ 21,45. [Sete pendências](pendentes.png).
- [Cobertura completa no tablet](completa.png) em 23/12. Uma venda de R$ 20,00 com classificação e procedência. A cobertura completa mantém o caráter simulado.
- [Caixa no celular](caixa.png) e [operações](eventos.png) em 20/12. Duas baixas de R$ 15,00 e R$ 10,00 e um estorno de R$ 15,00 totalizam R$ 10,00 líquidos. Uma venda confirmada, um cancelamento e uma devolução integral.
- [Ensaio de carga](volume.png) em novembro. Mil vendas distintas de R$ 20,00, geradas no ERP descartável em 30 datas, total de R$ 20.000,00. Autenticação real de laboratório, Chrome, Next, PostgREST e PostgreSQL na máquina local. A medição inclui clique, consulta da janela e anterior, processamento e dois quadros do navegador. Não inclui login. Foram 218, 179 e 163 ms na execução final, com mediana de 179 ms. Paginação até a segunda página verificada. Este intervalo não tem captura 4.3.2. Não se deve generalizar a latência para mil operações com versão e lotes, pois a verificação de atualidade reconstrói a evidência do intervalo no servidor.

## Validação

A regressão passou com 133 testes no PostgreSQL e 125 no PGlite. Após o último ajuste das mensagens de pendência e validação da lista de fontes, a suíte compartilhada foi repetida nos dois bancos, com 6 e 5 testes aprovados. Build Next local, TypeScript e ESLint do módulo aprovados.

Executar node --test --test-concurrency=1 scripts/*.test.mjs no PGlite e repetir com FISCAL_PG_LOCAL=1 e a senha do cluster de testes em FISCAL_LAB_PASSWORD. A suíte compartilhada rentabilidade.test.mjs aplica a nova migração após 20270226. Confere precisão, filtros, cobertura, comparações, restrição de operador, obsolescência e integridade dos controles comerciais, preços, custos, financeiro, estoque e DRE.

Para repetir as telas, scripts/intelligence-visual.cjs requer a amostra acima já carregada, Chrome, Playwright, FISCAL_SENHA_FICTICIA e os serviços locais nas portas 3513 e 35553. As contas fictícias e segredos ficam fora do Git. [Resultados](resultados.txt).

A migração 20270227 contém apenas uma função consultiva e privilégios de execução. Em reversão de laboratório, retirar o link e a rota e remover exclusivamente a função pública intelligence(date,date,text,text,int,text). Os resultados imutáveis da Fase 4.3 permanecem preservados.

## Ensaio complementar com mil vendas por lote

Preparado, ainda sem medição com a massa completa. Em cópia descartável local com dados exclusivamente fictícios, usar janela exclusiva e gerar 1.000 pedidos confirmados distintos com itens, saídas, alocações, finalidade, simulações vigentes e custos históricos disponíveis. Incluir lotes mistos e preservar a versão 4.3.2 depois da última alteração. Conferir os mil identificadores e a conciliação das quantidades por item. No Chrome do laboratório executar scripts/intelligence-visual.cjs com INTELLIGENCE_LOTES=1, INICIO_LOTES e FIM_LOTES em AAAA-MM-DD. O teste recusa a massa sem cobertura integral e exige detalhe por lote. Registrar separadamente a primeira medição e a mediana das três seguintes, do clique à renderização. Comparar com o intervalo sem versão sob a mesma carga local. Não usar a medição de novembro como resultado deste cenário.

A comparação apresenta datas, situação e cobertura em quantidade e valor para as duas janelas. Indisponibilidade do período anterior não invalida os registros atuais.
