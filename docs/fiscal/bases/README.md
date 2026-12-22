# XICOTTI Fiscal 1.0 · Fase 3.2

Homologação isolada de 22/12/2026 para revisão do Albert. Branch `feat/fiscal-fase-3-2` a partir de `d6fbfbd` da 3.1. Nenhuma regra deste exercício descreve um enquadramento real. O motor não gera lançamentos, documentos ou apuração.

## O que mudou

A [migração](../../../supabase/migrations/20270221_composicao.sql) acrescenta três históricos privados imutáveis para modelos, referências de parecer e memórias. Não substitui as funções de simulação nem reescreve os dados da 3.1. Acesso pelas quatro RPCs de administração. O administrador registra uma referência recebida. Isso não constitui assinatura do contador.

Cada versão define perfil, operação, destinatário, UF, municípios quando presentes, janela inclusiva, tributos esperados, método, arredondamento, condição, benefício, recuperação e componentes. A procedência e a finalidade seguem a evidência da fração. A condição e o benefício podem variar por tributo. A captura mais recente de cada série precisa corresponder ao contexto e às evidências atuais.

A aprovação vale para o identificador imutável do modelo. Alterar a lista de tributos ou os métodos exige nova versão e revisão. A versão mais recente da mesma janela substitui a anterior, inclusive quando ainda aguarda parecer. Janelas diferentes sobrepostas bloqueiam a soma. É possível registrar parecer desfavorável no modelo concorrente para retirar essa janela da disputa. O histórico mantém todas as decisões.

## Roteiro administrativo

1. Em Empresa → Fiscal, preparar consultas fictícias na matriz para cada tributo e item. Usar a mesma data e contexto. Compras usam hipóteses por lote. Para vendas documentadas incluir todos os itens da mesma venda.
2. Abrir bases e selecionar uma captura no editor avançado. Definir vigência, justificativa e a lista JSON de tributos. O editor mostra os identificadores disponíveis. Para substituir a mesma janela, selecionar o modelo anterior e marcar a opção de substituição.
3. Para cada tributo informar explicitamente os sinais de mercadoria, desconto, frete, seguro, despesas e eventuais chaves adicionais. Usar `+`, `-` ou `excluir`. Todas as chaves devem constar em todos os tributos. Não há parâmetros fiscais predefinidos.
4. Conferir a versão completa e registrar a referência fictícia do parecer. O modelo e cada regra aplicada precisam de parecer favorável para liberar a soma.
5. Informar pesos positivos nos itens selecionados e valores em reais com até duas casas, inclusive zeros explícitos. Simular composição. Abrir a conciliação para conferir valores por item, lote, regra, captura, parecer e fórmula. Consultar o histórico sem recalcular a versão antiga.

## Critérios matemáticos

Cada componente é convertido em centavos e rateado pelos pesos relativos informados. Dentro do item os pesos são as quantidades alocadas a cada lote. Uma hipótese isolada de lote recebe integralmente a cota do item. Em cada nível aplicam-se divisão inteira e distribuição dos centavos restantes pelos maiores resíduos, com desempate pela chave estável da saída ou lote em ordem C. O rateio ocorre antes da escolha dos sinais por tributo.

A base original é a soma algébrica dos componentes selecionados. A base ajustada desconta a redução. O bruto aplica a alíquota à base ajustada. O diferimento incide sobre o bruto. O resultado após os tratamentos usa o arredondamento da versão por fração. Um crédito potencial expressamente parametrizado é um percentual desse resultado já arredondado, com o mesmo critério monetário. Não é abatido da soma nem gera direito a crédito. Não recuperável mantém crédito nulo. Recuperação pendente ou potencial sem parâmetro bloqueia ambas as somas.

## Exemplo fictício reproduzível

[Dados de teste](../../../scripts/bases-ficticias.mjs) com mercadoria de 200,00, desconto de 10,00, frete de 10,01, seguro de 3,00, despesas e embalagem de 0,00. O seguro é excluído nos dois tributos. Apenas HML31A inclui frete. As duas frações têm o mesmo peso.

| Tributo e fração | Original | Redução | Ajustada | Bruto | Diferido | Simulado | Crédito |
|---|---:|---:|---:|---:|---:|---:|---:|
| A com frete de 5,01 | 100,01 | 20,002 | 80,008 | 8,0008 | 4,0004 | 4,00 | 1,00 |
| A com frete de 5,00 | 100,00 | 20,00 | 80,00 | 8,00 | 4,00 | 4,00 | 1,00 |
| B por fração, duas vezes | 95,00 | 0,00 | 95,00 | 0,95 | 0,00 | 0,95 | — |

Na hipótese A foram configurados redução de 20%, alíquota de 10%, diferimento de 50% e crédito potencial de 25%. B usa método direto com 1%, sem parâmetro de crédito. Os zeros de tratamento em B representam diferenças matemáticas do método direto. Os parâmetros ausentes permanecem nulos.

**Soma simulada de 9,90 e créditos simulados de 2,00** em campos separados. Sem compensação. Com pesos de 1 e 2, o frete de 10,01 é conciliado em 3,34 e 6,67.

## Evidências e ressalvas

- [Suíte completa](resultados.txt) com 97/97 no PostgreSQL local e 91/91 no PGlite, sem testes ignorados. Executar `node --test --test-concurrency=1 scripts/*.test.mjs` em laboratório descartável. O modo nativo usa FISCAL_PG_LOCAL=1 e a senha local do adaptador fiscal-postgres. A suíte inclui os testes anteriores. Os números representam duas execuções com cenários em comum.
- [Testes da composição](../../../scripts/bases.test.mjs) cobrem permissões, vencimento, sobreposição, dados incompletos, recuperação pendente, versões, negativa de exclusão, captura superada, pesos distintos e centavos. Duas sessões PostgreSQL disputaram o mesmo parecer anterior. A segunda aguardou a primeira e recebeu recusa por versão superada.
- A comparação antes e depois das rotinas fiscais preservou produtos, preços e custos, estoque, itens, vendas, títulos, mix e margens e DRE. Apenas o instante de emissão do relatório de mix foi excluído. Os dados operacionais fictícios foram preparados antes da comparação.
- Build local Next, TypeScript e ESLint no escopo fiscal passaram. Chrome com Auth, PostgREST e PostgreSQL locais confirmou bloqueio, parecer favorável, venda mista, compra hipotética de ração e mercadoria de terceiros, venda interestadual, criação de v2 e consulta da memória v1. As capturas mostram a v1. A v2 fictícia ficou pendente de revisão no laboratório.
- Limites para revisão do Albert e da contabilidade incluem validar os pesos informados, a base escolhida para o crédito e a cobertura de cada contexto. A cobertura mede as combinações de item e tributo do modelo. O operador não edita modelos. O editor JSON exige familiaridade técnica e o histórico ainda é carregado integralmente. Avaliar formulário guiado e paginação antes de uso ampliado.
- Sem merge, deploy, acesso à produção, crédito efetivado ou cálculo definitivo. Aguardar Albert e proprietário antes da 3.3.

![Bloqueio antes do parecer](bloqueio.png)

![Lambari com duas procedências](mista.png)

![Compra hipotética com dois itens](compra.png)

![Venda interestadual fictícia](interestadual.png)
