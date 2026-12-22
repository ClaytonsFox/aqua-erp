# XICOTTI Fiscal 1.0 · Fase 4.1 · Estrutura e composição de custos

**Homologação de 22/12/2026 para Albert e proprietário.** Base `feat/fiscal-fase-3-3` em `7af107a`. Dados fictícios em ambiente local. Sem merge, deploy, produção, emissão, apuração ou crédito efetivado.

## Leitura executiva

No exemplo de lambari juvenil, a produção própria estimada custou R$ 12,30923077 por unidade aproveitável com perdas absorvidas. A compra registrada custou R$ 10,00 por unidade. Separar a parcela das perdas reduziu o valor próprio atribuído para R$ 10,00461538 por unidade e isolou R$ 14,98. A diferença mostra a sensibilidade ao critério. Nenhum dos dois cenários altera o custo médio de R$ 10,00 registrado no ERP. Não se deve decidir entre produzir e comprar com base nos números deste exercício fictício.

## Diagnóstico do ERP e controles de duplicidade

| Registro | Comportamento observado | Tratamento gerencial |
|---|---|---|
| [Compra e rateio](../../../supabase/migrations/20270112_compras_boletos_rateio.sql) | O valor de aquisição soma mercadorias, seguro, despesas e frete e deduz desconto. O ERP rateia o acumulado na ordem da nota e registra custo_total_compra por movimento. Se o frete tem transportadora separada, fica fora do total da nota e dentro da aquisição. | Usar o custo incorporado uma vez. Reconciliar nota e movimentos. Abrir os componentes por valor bruto e maiores restos, exibindo diferença para o valor efetivamente incorporado. Não somar boleto ou frete novamente. |
| [Média e estoque](../../../supabase/migrations/20270114_custo_preciso_margem_historica.sql) | Entradas usam o custo incorporado ou a quantidade e o custo informado. O estoque mantém valor e média com 12 casas. Saídas usam a média. Devoluções podem recuperar o valor histórico retirado. | Custo médio e movimento aparecem como referências. Não somar o movimento próprio às estimativas nem recalcular CMV, margem ou saldo. Divergência entre valor do movimento e aquisição fica pendente, inclusive em cenários de saldo negativo. |
| [Perdas e lotes operacionais](../../../supabase/migrations/20261212_perdas_mortalidades.sql) | O lote operacional pode ter custo de referência. O evento de perda registra custo e quantidade, gera saída e mantém prejuízo arredondado. A [DRE](../../../supabase/migrations/20270103_dre_aviso_vendas_estornadas.sql) considera o prejuízo. | Seguir a alocação comercial da saída. Contar cada fração do evento uma vez. Não acrescentar o prejuízo ao custo. Uma perda sem alocação integral bloqueia o comparativo. |
| [Procedência comercial](../../../supabase/migrations/20270214_procedencia_comercial.sql) | O lote comercial traz quantidade, movimento e vínculos de origem. Um registro de produção pode apontar para lote operacional. Essas duas chaves não são intercambiáveis. | Separar produção comprovada e aquisição documentada. Preservar prova e revisão. Saldos sem origem comprovada, ajustes diretos e retornos não resolvidos exigem revisão. |
| [Simulação comercial](../../../supabase/migrations/20270222_operacoes_simuladas.sql) | A memória contém tributos e possíveis créditos por item e lote. | Consultar a versão de compra mais recente e revalidada na captura. Associar pelo movimento e lote. Exibir à parte. Sem memória válida, indicar pendência tributária sem deduzir zero ou crédito. |

## Operação e governança

1. Como administrador, em Empresa → Fiscal, abrir **Custos por procedência** e escolher o produto. O comparativo considera os lotes de entrada do produto, inclusive lotes já consumidos. Não representa estoque disponível na data.
2. Selecionar a fase biológica e documentar a fonte. A chave é o produto, com valor explícito e versionado para alevino, juvenil, adulto, não aplicável ou pendente. A seleção não deriva do texto do nome nem altera categoria, DRE, classificação fiscal ou origem. Cadastros legados permanecem sem classificação até a primeira decisão. Se o mesmo cadastro agrupar fases simultâneas, marcar pendente e revisar a separação antes de consolidar.
3. Selecionar absorção ou segregação. A quantidade aproveitável corresponde à entrada menos a quantidade perdida alocada, excluindo estornos. Vendas não são perdas. Mortalidade usa o evento correspondente. Desperdício pode aparecer como outros com causa explícita ou como quebra de insumo. Não há segunda digitação da quantidade perdida.
4. Informar fatores documentados por uma medida cadastrada. Milheiro equivale a mil unidades, unidade a uma, kg a um kg e saco a uma embalagem. Demais relações exigem fator positivo informado. Para litro, não há densidade presumida. A conversão não informada aparece como traço. O custo por centena ou milheiro deriva do custo por unidade física antes do arredondamento final a oito casas.
5. Para lotes próprios, informar os oito totais estimados do conjunto e identificar cada parcela com uma referência distinta. O rateio é configurável por componente, em partes iguais ou por quantidade inicial. Centavos remanescentes seguem os maiores restos com desempate pela chave do lote. Campo ausente bloqueia o resumo. Zero precisa ser explícito. Referências repetidas na mesma composição são recusadas.
6. Registrar justificativa e gerar a versão. O [registro privado](../../../supabase/migrations/20270223_custos_gerenciais.sql) mantém autor, instante, predecessor, parâmetros, provas, valores e critérios. Uma gravação com predecessor superado é rejeitada. O histórico conserva a situação na captura. Gere nova versão para incorporar mudanças posteriores.

## Memória demonstrativa

### Produção própria e revenda

| Componente em R$ | Total | Lote A · 5 unidades | Lote B · 3 unidades |
|---|---:|---:|---:|
| Ração | 32,01 | 20,01 | 12,00 |
| Mão de obra | 16,00 | 10,00 | 6,00 |
| Energia | 8,00 | 5,00 | 3,00 |
| Medicamentos | 4,00 | 2,50 | 1,50 |
| Insumos | 4,00 | 2,50 | 1,50 |
| Manutenção | 4,00 | 2,50 | 1,50 |
| Depreciação | 6,00 | 3,75 | 2,25 |
| Indiretas em partes iguais | 6,00 | 3,00 | 3,00 |
| **Total estimado** | **80,01** | **49,26** | **30,75** |

O lote A perde 1 por mortalidade e o B perde 0,5 por desperdício. A fração é proposital para testar precisão, sem representar uma contagem física real de peixes. Os demais componentes seguem pesos 5 e 3. O lote adquirido tem 5 unidades, custo de R$ 50,00 e nenhuma perda.

| Critério | Própria atribuída | Segregado | Revenda | Conjunto atribuído | Por unidade aproveitável do conjunto |
|---|---:|---:|---:|---:|---:|
| Absorver | 80,01 | 0,00 | 50,00 | 130,01 | 11,30521739 |
| Segregar | 65,03 | 14,98 | 50,00 | 115,03 | 10,00260870 |

Na segregação, a parcela perdida é arredondada a centavos por lote. A gera 49,26 × 1 ÷ 5 = 9,85 e B gera 30,75 × 0,5 ÷ 3 = 5,13. Os R$ 115,03 atribuídos e os R$ 14,98 segregados conciliam com os R$ 130,01 iniciais. Não se faz média simples de custos unitários. Divide-se o valor atribuído pela quantidade aproveitável de 11,5.

No lote A com absorção, R$ 49,26 ÷ 4 = R$ 12,315 por unidade. Com fatores fictícios de 0,125 kg e 0,01 embalagem por unidade, resulta em R$ 98,52 por kg, R$ 1.231,50 por centena ou embalagem e R$ 12.315,00 por milheiro.

### Aquisição com tributação simulada

Na compra de ração, o item de R$ 20,00 recebe R$ 1,25 de frete, R$ 0,50 de seguro, R$ 0,25 de despesas e R$ 0,75 de desconto. O custo incorporado de R$ 21,25 é preservado. O exemplo fiscal da 3.3 usa pesos por quantidade, enquanto o ERP usa valor bruto para aquisição. O crédito potencial de R$ 0,22 é apenas informativo. Outro lote da mesma ração custa R$ 50,00. A soma histórica dos dois lotes fica em R$ 71,25, sem compensação.

## Evidências de homologação e ressalvas

- [Resultados completos](resultados.txt) com 118/118 no PostgreSQL local e 111/111 no PGlite. As duas execuções cobrem casos em comum. [Testes da fase](../../../scripts/custos.test.mjs) e [dados sintéticos](../../../scripts/custos-ficticios.mjs). Reproduzir com `node --test --test-concurrency=1 scripts/*.test.mjs` em banco descartável. Para o modo nativo usar FISCAL_PG_LOCAL=1 e a credencial local do adaptador de testes.
- Cada suíte histórica exercita o respectivo ponto de migração. A 4.1 é aplicada sobre o cenário comercial da 3.3 e compara antes e depois produtos, movimentos, itens, vendas, perdas, margens, títulos e DRE. Nenhuma diferença encontrada, excluído o instante de emissão do relatório de mix. O teste extra de perda sem alocação e rendimento nulo usa transação fictícia revertida.
- Operador recusado na consulta e na gravação. Exclusão de versão, referências duplicadas, predecessor antigo e conversões inválidas recusados. Testes cobrem também classificação explícita, empate entre resíduos de centavos, crédito separado e histórico preservado.
- TypeScript, ESLint fiscal e build local aprovados. Chrome com Auth e PostgREST reais no laboratório confirmou duas versões do produto misto, reabertura da primeira, compra com simulação e pendência de procedência.
- O comparativo usa todos os lotes de entrada do produto e fatores comuns por versão. Não faz fechamento por período nem concilia estimativas com folha, medidores ou imobilizado. Despesas próprias são estimativas informadas. Referências únicas reduzem duplicidade, mas não detectam uma mesma despesa descrita sob nomes diferentes. A escolha de critério, classificação biológica, abrangência dos lotes e fatores requer revisão do responsável. Não há contabilização de perdas, apropriação de créditos ou cálculo definitivo.
- [PR #10 de pré-renderização](https://github.com/ClaytonsFox/aqua-erp/pull/10) separado, com a mesma base. O erro de relógio da sessão ainda pode aparecer em rotas pré-carregadas nesta branch de custos. Na branch corretiva não reapareceu no percurso testado. Expedição redirecionou para Estoque, e Financeiro e Contabilidade indicaram indisponibilidade de dados. Essas funcionalidades não foram homologadas pelo teste de pré-renderização.
- Aguardar revisão de Albert e autorização do proprietário. Sem início da Fase 4.2.

![Composição informada](configuracao.png)

![Comparação com absorção](misto.png)

![Comparação com segregação](segregado.png)

![Aquisição e créditos informativos](compra.png)

![Procedência pendente](pendente.png)
