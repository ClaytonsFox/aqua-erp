# XICOTTI Fiscal 1.0 · Fase 2.1 · Procedência comercial

21/12/2026 · base `feat/fiscal-fase-1` em `ec6191a` · revisão de Albert e aprovação do proprietário pendentes.

## Complementos após o parecer de Albert

[Captura da revisão](revisao.png) · [Tela estreita](revisao-estreita.png) · [Resultados atualizados](resultados.txt) · [Migração complementar](../../../supabase/migrations/20270215_revisoes_procedencia.sql)

A segunda migração é aplicada após a de 20270214. O teste de navegador usou uma cópia local com dados fictícios já cadastrados na primeira versão da Fase 2.1. A suíte também criou bases descartáveis do zero. Não houve escrita no ambiente da Fase 1, em produção ou em tabelas operacionais pelas RPCs de revisão.

### Procedimento de conferência

1. Abra o produto e use **Regularizar documentação**. Em saldo inicial, selecione produção própria com registro, ou terceiros com fornecedor e documento. Em compra sem nota identificada, informe o documento posterior. O vínculo com o fornecedor da compra não pode ser trocado. O documento fica na rastreabilidade, sem alterar a compra. A prova é conferida pelo administrador, sem consulta a emissor.
2. Use **Retificar procedência** para corrigir a classificação comercial ou devolver o lote à pendência. A correção vale para o lote inteiro e aparece nas saídas associadas. O campo de origem da NF-e permanece independente. Aberturas com origens misturadas precisam de evidência por fração antes de qualquer classificação integral.
3. Em **Retificar alocação**, ajuste as quantidades e limpe campos de lotes removidos. É obrigatório justificar cada revisão. A soma deve coincidir com a parcela coberta. A validação considera o maior consumo simultâneo desde a saída, inclusive intervalos anteriores a estornos. Uma edição antiga, sem saldo ou sobre saída estornada é recusada. A projeção anterior é restaurada em caso de falha.
4. Expanda **Revisão** no lote ou saída para comparar antes e depois, responsável, instante e justificativa. Os eventos estão em tabela privada, sem escrita pelo aplicativo. Operador e administrador inativo não revisam.
5. A rotina de devolução do ERP nesta base é integral. Uma entrada com vínculo de venda ou item sem correspondência integral, ou identificada no motivo ou observação por “devolu”, “retorno de venda” ou “estorno de venda”, fica pendente, sem liberar a saída original. Na entrada manual escreva “Devolução parcial” e informe a referência. Sem vínculo nem descrição reconhecível não é possível distinguir o retorno de uma entrada comum. Não há rateio automático ou baixa financeira adicional. O aviso não substitui a conferência do retorno.

### Evidência de regressão dos complementos

| Controle | Resultado |
| --- | --- |
| Execução local | PostgreSQL 31/31, PGlite 30/30. A concorrência com duas sessões é exclusiva do PostgreSQL. TypeScript e ESLint do escopo passaram. Chrome em 1380 × 970 e 390 × 844 simulados. |
| Integridade | Antes e depois das revisões e conciliações testadas, comparação de produtos com estoque e custos, movimentos, itens, compras, títulos, lotes operacionais, mix com margem e DRE sem diferenças. As movimentações físicas legítimas do ERP continuam produzindo seu efeito normal. |
| Ajuste e perdas | O tipo ajuste não muda quantidade na base atual e não cria lote adicional. Entrada e saída manuais, quebra e mortalidade sem lote operacional foram exercitadas. A conciliação não baixou estoque novamente. |
| Exclusões e saldo negativo | Exclusão física de produto e movimento referenciados recusada pelas restrições do banco. Produto sem saldo e sem uso pôde ser excluído. Venda de duas unidades com uma disponível manteve uma pendente. |
| Casos de revisão | Compra pendente com documento posterior, abertura própria corrigida para terceiros, versão desatualizada, autor sem acesso, justificativa vazia, troca de lotes, reversão de erro e pico de ocupação com devolução integral. Entrada manual de 0,5 identificada como devolução parcial preservou as alocações anteriores. |

Aguardar nova revisão de Albert e decisão do proprietário. A Fase 2.2 não foi iniciada.

## Parecer da primeira rodada

Homologação local favorável para revisão. O cadastro fiscal e a procedência comercial respondem a perguntas distintas. Um produto com um único cadastro pode ter unidades próprias, adquiridas e outras ainda sem comprovação. Nenhum código de origem da NF-e é lido ou preenchido pela conciliação. Não há cálculo tributário.

### Conferência pelo administrador

1. Em **Minha empresa → Configuração fiscal → Procedência comercial por lote**, escolha o produto. Confira o saldo inicial pendente, as entradas, as quantidades e os documentos.
2. Para uma entrada de produção própria, informe a referência comprovável do registro de produção e, se existente, o lote operacional do mesmo produto. Faça isso antes de alocar a entrada. A referência é declarada pelo administrador. A base revisada não tem cadastro independente de ordens de produção para validar a referência externamente.
3. Confira o fornecedor e o documento da compra. Sem documento, mantenha a pendência. Uma entrada vinculada a compra não pode ser reclassificada como própria.
4. Na primeira saída ainda sem conciliação, distribua a quantidade coberta entre os lotes efetivamente utilizados. Deixe em branco os demais. O histórico identifica o item, a movimentação, as quantidades e os autores. Não há escolha automática de procedência pela ordem de entrada.
5. No cancelamento integral pelo ERP, confira o retorno na mesma saída. A alocação original continua visível e o saldo documental é liberado para saídas posteriores ao retorno. Um estorno apenas financeiro não movimenta lotes.

[Entradas e conciliação](lotes.png) · [Venda mista](mista.png) · [Tela estreita](estreita.png) · [Resultados das suítes](resultados.txt)

## Modelo e limites

- A migração aditiva [20270214_procedencia_comercial.sql](../../../supabase/migrations/20270214_procedencia_comercial.sql) registra saldos positivos existentes como abertura pendente, sem rever vendas passadas. Novos produtos com saldo inicial recebem o mesmo tratamento. Não altera linhas operacionais, custos ou seu cálculo.
- Cada entrada gera um lote comercial identificado pelo movimento. A compra conserva ID, fornecedor e referência documental. Uma entrada sem compra, parceiro ou venda pode receber registro próprio. O vínculo operacional é opcional e não duplica a reserva física. O saldo de lotes operacionais permanece sob controle das rotinas existentes. A referência documental não equivale a validação da NF-e.
- A venda não depende da conciliação. O controle é posterior e administrativo. Outras saídas, inclusive perdas, entram na mesma ordem por produto para evitar consumir unidades já comprometidas. A ordem usada é a de registro dos movimentos. Não se atribuem lotes futuros nem devoluções futuras. Quantidade sem alocação não representa disponibilidade física para nova venda.
- A quantidade coberta fica limitada ao estoque positivo imediatamente anterior à saída. O excedente autorizado pelo ERP fica pendente, sem lote inventado. Cada confirmação exige a soma exata da parcela coberta, quantidades positivas com até três casas e saldo suficiente por lote. Uma alocação em lote pendente não valida sua procedência.
- Bloqueio por produto, confirmação única por saída e chave composta saída/lote. Qualquer erro desfaz o conjunto. A trilha privada guarda eventos, data, autor e referências. O saldo de abertura importado pelo banco pode ter autor de sistema. As três RPCs exigem administrador ativo e as tabelas privadas não dão escrita direta aos perfis do app.
- O cancelamento integral é identificado pela entrada de retorno da mesma venda, produto, item e quantidade. Sem saída rastreada anterior, o retorno fica sem procedência comprovada. Não há rateio automático para devolução parcial nem edição destrutiva de uma confirmação.
- A tela consulta o histórico por produto. Testes de volume e a conciliação automática de devoluções parciais permanecem fora deste ensaio. O modelo herda a empresa única da Fase 1. Não aplicar em instalação multiempresa sem isolamento e nova homologação.

## Evidências da primeira rodada e reprodução

Ambiente local isolado, somente dados fictícios. PostgreSQL 17.12 em loopback com base aleatória descartável por teste e repetição em PGlite. [Suíte específica](../../../scripts/procedencia.test.mjs) e [regressão da Fase 1](../../../scripts/fiscal.test.mjs). Para reproduzir, seguir a [preparação do laboratório](../final/README.md) e executar `node --test scripts/*.test.mjs` sem variáveis para PGlite ou com FISCAL_PG_LOCAL=1 e a senha descartável do laboratório no processo para PostgreSQL. O executor aplica a nova migração após a Fase 1.

| Verificação | Resultado |
| --- | --- |
| PostgreSQL | 26/26, inclusive duas transações concorrentes usando lotes diferentes para a mesma saída. Apenas uma confirmação persistiu. |
| PGlite | 25/25. O teste com duas sessões pertence apenas ao PostgreSQL nativo. |
| Venda mista | Abertura 3 pendente, compra 10 e produção 1. Saída 2 com uma de cada procedência comprovada. Restaram 3, 9 e 0 sem alocação. Custo médio, estoque e valor antes e depois da conciliação permaneceram iguais. |
| Estorno | Retorno integral preservou as duas alocações. Quantidades sem alocação voltaram a 3, 10 e 1. Bloqueado reuso retroativo e permitido reuso posterior. |
| Exceções | Rejeitados negativo, zero, excesso, precisão inválida, duplicidade, soma parcial e produto divergente. Com saldo 1 e venda autorizada de 2, só 1 pôde ser alocada. |
| Acesso | Operador, administrador inativo e anônimo sem consulta. Escrita de operador e inativo recusada. Exclusão direta da trilha negada ao administrador da aplicação. |
| Regressão | Compras, custos, vendas, estoque, cancelamento, repasses, títulos, margem, DRE e controles da Fase 1 passaram. |
| Interface | Chrome com Auth e PostgREST locais em cópia fictícia separada. Vínculo de produção e conciliação mista gravados pela tela. Largura de 390 px simulada sem estouro horizontal. Capturas anteriores ao reforço de unicidade concorrente, verificado depois nas duas suítes SQL. |
| Qualidade | Build Next.js, TypeScript sem emissão e ESLint dos arquivos de aplicação e scripts revisados passaram. |

## Decisão solicitada

Albert deve revisar os complementos, a evidência de produção e a ordem de estornos. O proprietário deve confirmar o responsável pelas pendências e o procedimento para correções. Não houve merge, deploy, contato com banco produtivo ou contratação. Manter a entrega isolada até aprovação. Em caso de falha no laboratório, descartar a cópia e recriá-la a partir da base homologada. Não apagar trilhas ou saldos de uma instalação em uso.

## Verificação adicional de concorrência e ajustes

Na versão 4e3f499, duas transações REPEATABLE READ com saídas distintas consumiram as mesmas duas unidades. O teste esperou o PostgreSQL confirmar o bloqueio da segunda sessão. A migração 20270216 serializa as confirmações com uma escrita em tabela privada por produto. Agora uma única retificação persiste. READ COMMITTED recusa o excesso e REPEATABLE READ exige reinício da transação após conflito. Atualizar a consulta e revisar a disponibilidade antes de tentar novamente. A saída perdedora mantém sua versão e justificativas. Os controles do ERP ficaram iguais.

O papel administrador de teste conseguiu atualizar diretamente o saldo no banco mesmo sem uma movimentação correspondente. Para ajustes futuros, o espelho documental registra o aumento como pendente e a redução como saída para conciliar. O ensaio de 0 para 5 e depois 3 deixou 3 sem alocação e não gerou movimentos físicos adicionais. Atualizações internas do gatilho de estoque não duplicam lançamentos. Não houve reconstrução de ajustes antigos. Suíte final desta rodada com 34/34 no PostgreSQL e 31/31 no PGlite.
