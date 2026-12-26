# XICOTTI Fiscal 1.0 · Complemento 5.3.1

**Revisão do Albert — homologação local da Piracema.** Base do PR #18 em 5c339cd. Branch feat/fiscal-fase-5-3-1. Somente PostgreSQL descartável com participantes e XML fictícios. A Fase 6 aguarda revisão e autorização. PR #10 isolado, sem alterações nos PRs anteriores.

[Milheiro em dois lotes](milheiro.png) · [Prévia](previa.png) · [Recibo](recibo.png) · [Regressão](resultados.txt) · [Painel](mil.png) · [Medições e planos](desempenho.txt)

## Resultado e precisão

185 testes aprovados em 71,248 s, sem falhas ou omissões. A suíte inclui 29 verificações do grupo de compras 5.3 e complementos, com duas verificações no Chrome. TypeScript e ESLint passaram. Oito verificações sintéticas de esquema passaram separadamente.

| Mesma NF fictícia 700 em séries diferentes | Conversão | Total | Custo por unidade |
|---|---:|---:|---:|
| Série 1, 1.000 unidades | 1.000 × 1 | R$ 175,00 | R$ 0,175 |
| Série 2, 10 centenas | 10 × 100 | R$ 175,00 | R$ 0,175 |
| Série 3, 1 milheiro | 1 × 1.000 | R$ 175,00 | R$ 0,175 |

Saldo acumulado verificado após as três entradas de 3.000 unidades no total, avaliadas em R$ 525,00. O teste verifica no PostgreSQL a representação 0.175000000000 da média e dos unitários. O valor da linha em centavos é a referência para o estoque e o título. A coluna de custo unitário da nota passa a numeric(26,12) somente no laboratório. Estoque e média mantêm a precisão e os gatilhos existentes. O teste compara os movimentos anteriores após novas entradas.

- **Duas linhas do mesmo produto.** R$ 25,00 + R$ 4,00 de frete + R$ 1,00 de seguro + R$ 1,00 de despesas − R$ 0,50 de desconto = R$ 30,50. A segunda recebe R$ 25,00 − R$ 2,50 = R$ 22,50. Obrigação de R$ 53,00. Os componentes e fontes permanecem na memória de cada item. Não somar novamente os componentes da linha a cada lote.
- **Uma linha com vários lotes.** O servidor distribui o custo de aquisição já conciliado em 5.2.1 pela quantidade física, usando maiores restos e desempate pelo código normalizado do lote. Em 333 e 667 unidades, R$ 58,28 e R$ 116,72. O unitário de aquisição do lote pode variar pela fração de centavo. O total e a média de R$ 0,175 fecham. A tela também confirma 400 e 600 unidades. Código repetido na mesma nota para o mesmo produto, saldo anterior negativo, lote sem valor positivo ou quantidade divergente bloqueiam o fluxo.

## Operação e proteção documental

O [SQL de laboratório](../../../scripts/laboratorio53.sql) fica fora das migrações. A integração grava a compra, os títulos e as entradas diretamente nas estruturas do ERP em uma transação, preservando numeração, custo e procedência por gatilhos. O formulário manual continua com registrar_compra_boletos e suas limitações de precisão e rateio. Usar apenas para operações que ele representa integralmente. Rever a manutenção desses dois caminhos antes de liberação.

A chave completa fica no documento e a identidade normalizada combina emitente, modelo, série e número. Mudança de chave para a mesma identidade é bloqueada. A reserva no servidor também intercepta compras manuais no laboratório. O formato 55/001/000725 corresponde à série 1 e número 725. A referência 55/2/725 permite a outra série. NF 000551 sem série reserva todas as séries desse número. Referências não reconhecidas exigem revisão. Cadastros antigos sem identificação segura podem produzir bloqueios conservadores. Títulos avulsos e documentos externos fora do ERP ainda requerem conferência humana.

A prova de concorrência usa duas sessões disputando a mesma prévia. A confirmação revalida autor, prazo, conciliação, recebimento e plano. O controle de títulos confere índice, quantidade, fornecedor, categoria, valor original, bruto e líquido e vencimento de cada parcela. Trocar R$ 10,00 e R$ 16,00 mantendo o total e deslocar vencimentos um dia produziram exceções em testes distintos. Também foi provocada falha após lançamento de estoque e títulos para verificar reversão.

## Decisões de homologação

| Situação | Tratamento testado | Condição para avançar |
|---|---|---|
| Revenda integral com duplicatas | Prévia e lançamento após conferência, sem baixa | Conciliação vigente, aprovação administrativa, lotes e vencimentos válidos |
| Parcial | Bloquear entrada e dívida. Aguardar conferência integral | Para fracionar no tempo, definir saldo a receber, documento de cada entrega e regra de exigibilidade |
| Cancelamento ou devolução | Bloquear o recebimento declarado. Sem estorno posterior automático | Exigir evento comprovado, vínculo aos lotes, baixa ou estorno financeiro e aprovação |
| Aeradores, bombas e equipamentos | Bloquear inclusive se o operador forçar revenda fora do catálogo | Classificação patrimonial ou de consumo documentada pela contabilidade |
| Insumos produtivos | Bloquear revenda indevida | Definir destino de consumo, lote produtivo e custeio |
| Grupo de pagamento no XML | Bloqueio com códigos fictícios 01, 03, 17 e 90. Sem criação automática de dívida ou baixa | Conferir liquidação, comprovante, forma e vínculo com financeiro antes de liberar |
| Manual já registrado | Interromper a integração e preservar o lançamento existente | Revisar vínculo e documento original, sem segunda entrada |

As operações bloqueadas tiveram testes de rejeição. A fase não implementa processamento parcial, reversão posterior, escrituração, imobilizado, consumo ou liquidação de meios alternativos. O laboratório mantém a lista positiva de produtos e os bloqueios amplos da 5.3. A identificação de eventos posteriores continua dependente de verificação externa futura.

## Desempenho e reprodução

1.000 vendas e 2.000 alocações por lote, cobertura de R$ 40.000,00. Primeira consulta detalhada de 1.720 ms, seguida de 20 medições com mediana de **786,5 ms** e P95 de **1.200 ms**. Metas de 2.000 e 3.000 ms atendidas. Referência 5.3 de 980,5 e 1.571 ms. A diferença entre amostras não demonstra ganho causal. A consulta com prova vigente usa Chrome e PostgreSQL locais, transporte interceptado, sem rede hospedada, autenticação real, geração da captura ou medição do tempo de compra. Ensaio anterior aos últimos reforços de validação dos movimentos e títulos. O motor do painel permanece inalterado.

Usar o executor postgresFiscal e o template local marcado conforme [roteiro anterior](../lancamentos53/README.md). Definir FISCAL_PG_LOCAL=1, VISUAL53=1 e senha efêmera local, com Chrome, Playwright e CSS local disponíveis. Executar node --test --test-concurrency=1 scripts/*.test.mjs e node scripts/lotes44.mjs sem AMOSTRA. Casos específicos em [casos531.mjs](../../../scripts/casos531.mjs). A execução visual monta o componente do ERP com adaptador local para as RPCs. Não cobre transporte PostgREST ou login de ponta a ponta.

**Bloqueios para uso real** — XSD oficial controlado, autenticidade, consulta de eventos, validação contábil, revisão de permissões e contenção, homologação das exceções necessárias e autorização do proprietário. Sem ativação de cálculos definitivos, uso de certificado, multiempresa, merge, deploy ou acesso à produção.
