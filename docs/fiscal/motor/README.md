# XICOTTI Fiscal 1.0 · Fase 3.1

Homologação local de 22/12/2026 para revisão de Albert. Base `feat/fiscal-fase-2-4` em `08cc385`. Somente dados fictícios. Nenhuma apuração oficial, emissão, publicação ou alteração na produção.

## Escopo e reprodução

1. Em laboratório descartável, aplicar as migrações até [20270220](../../../supabase/migrations/20270220_motor_simulado.sql) sobre a 2.4. A migração não cadastra alíquotas nem modelos. O teste [motor.test.mjs](../../../scripts/motor.test.mjs) monta os exemplos com a base sintética da Piracema.
2. Em Empresa → Fiscal, conferir a versão da regra aprovada e registrar uma referência fictícia de parecer. A RPC agora exige a sequência auditada e o identificador do parecer anterior, inclusive nulo. Clientes anteriores precisam ser atualizados. Pareceres legados ficam no histórico e exigem nova revisão para liberar a simulação.
3. Em Abrir simulador, escolher a operação, marcar os tributos esperados e definir base, método e arredondamento de cada um. Salvar com justificativa. Cada alteração cria uma versão. Os parâmetros percentuais vêm das versões da matriz.
4. Na matriz, registrar uma captura para cada tributo no mesmo contexto. Atualizar o motor, selecionar o item ou lote e informar valores fictícios. Consultar a memória preservada no histórico. O valor de entrada é simulado inclusive nas vendas documentadas.
5. Para repetir a suíte, executar `node --test --test-concurrency=1 scripts/*.test.mjs` com PGlite ou com `FISCAL_PG_LOCAL=1` e credencial descartável do laboratório local configurada conforme o adaptador fiscal-postgres. Não usar dados ou credenciais reais.

## Critérios e limites

O núcleo privado usa NUMERIC do PostgreSQL e recebe decimais em texto. A base B é o valor da fração ou quantidade × unitário. A fórmula direta é B × A/100. Redução multiplica a base por (1 − R/100) e diferimento multiplica o resultado por (1 − D/100). O método combinado faz ambos nessa ordem. Cada fração é arredondada a duas casas antes da soma, com empate para cima, empate para o par ou truncamento. O modelo aceita valores não negativos.

O total é por item ou hipótese integral, nunca por nota inteira. A cobertura refere-se ao conjunto configurado para a operação. A contabilidade precisa validar esse conjunto e os critérios antes de qualquer uso futuro. Fração isolada não gera total do item. Captura ausente ou desatualizada, documento pendente, regra ausente ou ambígua, parecer pendente, alíquota ausente, método incompatível ou base incompleta impedem a totalização. Zero explícito com parecer válido participa da soma.

O histórico guarda modelo, usuário, instante, entradas, referências das capturas, revisões, pareceres, fórmulas e resultados. A consulta histórica preserva a situação da época. Para avaliar mudanças é necessário renovar as capturas e simular novamente. O painel carrega o histórico integral. Avaliar paginação e volume antes de ampliar o uso.

## Memória demonstrativa

Valores arbitrários em duas frações de uma unidade de lambari. Cada base vale 100. HML31A usa o valor da fração e HML31B usa o valor unitário multiplicado pela quantidade.

| Tributo | Própria | Revenda | Critério | Subtotal |
|---|---|---|---|---|
| HML31A | 100 × 1,005% → 1,01 | 100 × 2,555% → 2,56 | Meio acima | 3,57 |
| HML31B | 100 × 0% → 0,00 | 100 × 1,005% → 1,00 | Meio par | 1,00 |

**Total simulado de 4,57**, com dois de dois tributos cobertos. Na tilápia, o zero confirmado mantém a cobertura. No pacu, o parâmetro ausente mantém o total nulo.

## Verificação

- [Resultados da suíte completa](resultados.txt) com 88/88 em PostgreSQL e 83/83 em PGlite. Os cenários de concorrência entre sessões usam PostgreSQL nativo. Instalação vazia e atualização sobre operações fictícias anteriores foram exercitadas.
- Duas capturas simultâneas da mesma série em READ COMMITTED geraram versões consecutivas vinculadas. Em REPEATABLE READ a escrita obsoleta retornou 40001. Reiniciar a transação após atualizar a leitura. A fila por série é transacional. Parecer com revisão ou predecessor superado foi recusado.
- Operador impedido de consultar, configurar e simular. Histórico protegido contra exclusão. Comparação antes e depois das rotinas fiscais sem diferença em produtos, custos, preços, movimentos, itens, vendas, títulos, relatório de mix e margens e DRE. Excluído apenas o instante de emissão do relatório de mix.
- TypeScript, ESLint no escopo fiscal e build Next local passaram. Chrome com Auth, PostgREST e PostgreSQL locais validou as três simulações e a recuperação da memória mista. Teste visual com modelo pré-configurado. As combinações de métodos e a concorrência foram verificadas no banco.
- Aguardar revisão técnica e autorização do proprietário. Sem início da 3.2.

![Venda mista](mista.png)

![Venda simples](simples.png)

![Bloqueios](pendencias.png)
