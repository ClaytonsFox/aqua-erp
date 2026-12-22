# XICOTTI Fiscal 1.0 · Fase 4.2 · Formação de preços

Homologação de 22/12/2026 com operações fictícias. Branch `feat/fiscal-fase-4-2` baseada em `dbfd3fe` da 4.1. Revisão de Albert e aprovação do proprietário pendentes. Nenhuma publicação, apuração, emissão ou alteração no banco de produção.

## Como simular

1. Como administrador ativo, em Empresa → Fiscal, abrir Custos por procedência. Conferir a classificação biológica e as conversões e gerar uma composição 4.1 com evidências atuais.
2. Em Formação de preços, abrir a precificação e selecionar o produto. Escolher varejo ou atacado, unidade de venda, custo e vigência. Identificar a fonte e a data da referência. Selecionar lotes ou delimitar o período de entrada explicitamente.
3. Preencher comissões, despesas **adicionais de venda** e percentual tributário fictício. Campo vazio gera pendência. Usar zero somente se confirmado. Informar a referência de validação. Conferir a ausência de duplicidades e a natureza dos gastos.
4. Selecionar o método, cadastrar intervalos inclusivos disjuntos e definir volume, meta e desconto em cada faixa. O cálculo vale para o volume digitado. Outro volume pode mudar a parcela de gastos por unidade.
5. Simular, conferir os pisos, as margens após desconto e os alertas. Abrir duas versões para comparação. A memória numérica mantém entradas, lotes, pesos implícitos nos saldos, origem, versão do custo, fontes, autor e data. Consultar versões revalida as evidências. Refaça a composição se o custo tiver sido superado.

## Controles

- [Migração de precificação](../../../supabase/migrations/20270224_precificacao_simulada.sql) com funções administrativas. A gravação usa a sequência transacional por produto, exige o predecessor e preserva versões imutáveis. Somente o histórico gerencial e seu contador recebem escritas. Nenhuma rotina de aplicação à tabela comercial foi criada.
- Histórico por lote ou período usa a média ponderada dos custos atribuídos por quantidade útil da 4.1, com peso no saldo disponível de cada lote selecionado. O período usa a data da entrada, não a data de criação do cenário. Não há seleção automática de todo o histórico.
- Produção estimada exige lotes próprios. A média operacional é a do produto, independentemente dos lotes escolhidos para disponibilidade. Reposição e projeção exigem valor por medida cadastrada e fonte declarada. Todas as opções exigem composição vigente na revisão, seleção disponível e validação explícita.
- A quantidade disponível desconta alocações ativas. A devolução integral vinculada libera a saída original uma vez. Saldos divergentes, saídas não alocadas, origem pendente, retornos sem conciliação, ajustes diretos e entradas identificadas como transferência ou remanejamento não liberam uma recomendação completa. A transferência de teste manteve 8 unidades físicas, das quais 7 nos lotes originais e 1 na entrada pendente. A nova entrada só aparece como pendente até nova comprovação.
- Frete de aquisição, perdas, produção e demais componentes da 4.1 permanecem no custo. A logística adicional positiva exige indicação de entrega ao cliente. Fixas adicionais positivas exigem indicação de despesa comercial. A confirmação de ausência de duplicidade é obrigatória. A descrição de uma despesa com outra finalidade ou referência continua dependendo de conferência humana.
- A vigência usa a data do banco em UTC e inclui os extremos. O módulo reavalia a memória de composição e a disponibilidade no momento da simulação e da comparação. A validade documental externa é declarada pelo administrador. Não há consulta a cotações externas ou aprovação automática da contabilidade.
- A parcela tributária é um percentual simulado sobre receita, informado com validação e fonte. Não é uma apuração pela matriz, não deduz créditos potenciais e não pressupõe regime ou alíquota. Uma hipótese sem validação permanece bloqueada.

## Fórmulas gerenciais

Q é o volume na medida de venda. V soma custo do volume, comissão fixa por pedido, comissão por milheiro proporcional às unidades físicas, despesas comerciais por pedido e logística de entrega. F representa fixas comerciais **alocadas ao pedido**. T é a soma das frações de comissão percentual, despesas comerciais percentuais e tributação simulada. M é a meta em fração.

| Indicador por medida | Fórmula antes do arredondamento |
|---|---|
| Markup sobre custo com recuperação das taxas | (V + F) × (1 + M) ÷ ((1 − T) × Q) |
| Margem sobre receita | (V + F) ÷ ((1 − T − M) × Q) |
| Margem de contribuição | V ÷ ((1 − T − M) × Q) |
| Piso de contribuição zero | V ÷ ((1 − T) × Q) |
| Equilíbrio com fixas alocadas | (V + F) ÷ ((1 − T) × Q) |

Cálculo decimal em PostgreSQL NUMERIC. Sugerido e pisos são arredondados para cima a centavos. O preço promocional é o sugerido multiplicado por 1 menos o desconto, arredondado ao centavo mais próximo, com empate positivo para cima. O limite conservador de desconto é 100 × (sugerido − piso de contribuição) ÷ sugerido, truncado em duas casas. Esse limite não garante a cobertura das fixas nem a meta.

Receita R = promocional × Q. Contribuição = R × (1 − T) − V. Resultado = contribuição − F. As margens exibidas dividem contribuição ou resultado pela receita. O ponto de equilíbrio é do cenário com as fixas alocadas, não do negócio inteiro. As equivalências de preço em outras unidades mantêm o volume físico e usam até oito casas. Sem fator comprovado, aparece um traço. Uma conversão necessária ao pedido ou à comissão por milheiro bloqueia a faixa se faltar.

## Exemplo reproduzido no Chrome

Lambari juvenil misto, reposição fictícia documentada de R$ 10 por unidade, volume 2. Comissão de R$ 1 por pedido e 2% da receita, comissão por milheiro explicitamente zerada, despesa comercial de R$ 1 e 3%, entrega de R$ 2, fixas comerciais de R$ 2 e parâmetro fictício de 5%. Assim V = 24, F = 2 e T = 0,10. Todas as metas são 20%.

| Método | Sugerido por unidade | Sem contribuição | Com fixas |
|---|---:|---:|---:|
| Markup | 17,34 | 13,34 | 14,45 |
| Margem sobre receita | 18,58 | 13,34 | 14,45 |
| Margem de contribuição | 17,15 | 13,34 | 14,45 |

Na margem sobre receita, 26 ÷ 1,4 resulta em R$ 18,58 após arredondamento. Com receita de 37,16 e resultado de 7,444, a margem estimada é 20,0323%. O desconto até contribuição zero é 28,20%. Com o critério de contribuição e 40% de desconto o preço cai para R$ 10,29, abaixo do piso. O cenário mostra alerta e não grava promoção comercial.

## Testes, evidências e ressalvas

- [Suíte completa](resultados.txt) com 127/127 no PostgreSQL local e 120/120 no PGlite, sem falhas ou casos ignorados. Os dois ambientes executam casos em comum. Reproduzir com `node --test --test-concurrency=1 scripts/*.test.mjs`. Para o modo nativo usar FISCAL_PG_LOCAL=1 e a credencial de laboratório exigida pelo adaptador local. As suítes anteriores preservam seus pontos de migração.
- [Testes desta fase](../../../scripts/precos.test.mjs) e [referências fictícias](../../../scripts/precos-ficticios.mjs). Alevino, juvenil, adulto, filé, congelado e ração, produção própria, terceiros e mistura. Verificados período e lotes, margem, contribuição, markup, comissões, descontos, faixas conflitantes, conversões, meio centavo, devolução, transferência, permissão administrativa, imutabilidade e predecessor superado. Os movimentos de prova foram revertidos em transações locais. Comparações antes e depois preservaram produtos, custos, faixas de preços, estoque, perdas, comissões do aplicativo, vendas, financeiro, margens e DRE.
- Build Next, TypeScript e ESLint fiscal aprovados. Chrome local com Auth, PostgreSQL e PostgREST fictícios. No primeiro percurso o formulário permaneceu expandido depois da segunda gravação. O comportamento foi corrigido e a sequência completa foi repetida no novo build. As versões iniciais foram preservadas.
- O painel calcula o volume simulado em cada faixa. Não reserva saldo nem garante que a faixa inteira esteja disponível. A disponibilidade é conferida na simulação e na reabertura. Trocas físicas sem vínculo de origem exigem regularização. O filtro de transferência também considera as descrições de origem e observações do movimento, sem inferir que a entrada corresponde a produção própria. A validação de fontes é declaratória. Não há sincronização de documentos, aprovação fiscal oficial ou rateio global de despesas fixas.
- [Testes complementares do PR #10](https://github.com/ClaytonsFox/aqua-erp/blob/b37c360923323a46a28707307cc0f45b7a241372/TESTES-PR10.md) ficaram na branch separada. O problema de pré-renderização ainda pode ocorrer em rotas pré-carregadas na branch de preços. No teste do PR #10 os erros de leitura foram reproduzidos e corrigidos apenas na preparação temporária do banco de laboratório. Sem migração de privilégios. Acesso temporário removido e participação no piloto restaurada ao estado inicial. A prova cobre leitura e navegação, sem despacho, baixa ou mudança contábil.
- Aguardar revisão do Albert e aprovação do proprietário antes da 4.3.

## Capturas

![Configuração de duas faixas](formulario.png)

![Comparação de markup com margem](comparacao.png)

![Promoção e alerta de contribuição negativa](promocao.png)

![Bloqueio de cenário sem validação](bloqueio.png)
