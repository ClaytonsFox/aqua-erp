# XICOTTI Fiscal 1.0 · Fase 2.3 · Matriz de regras tributárias

21/12/2026 · Base `feat/fiscal-fase-2-2` em `b344107` · entrega `feat/fiscal-fase-2-3`

**Parecer técnico favorável para revisão em homologação.** A matriz identifica referências documentais por tributo e por fração de lote. A aprovação de uma referência não certifica o enquadramento fiscal. Nenhuma regra, alíquota ou benefício real acompanha a migração. O laboratório usou apenas empresas, produtos, códigos e documentos fictícios.

[Venda mista e conflito](mista.png) · [Abertura pendente](pendente.png) · [Ausência em tela estreita](ausente.png) · [Revisão de regra](revisao.png) · [Resultados das suítes](resultados.txt)

## Roteiro de revisão de Albert

1. Com administrador ativo, abra **Minha empresa → Configuração fiscal → Matriz tributária**. Use um perfil validado, com estabelecimento, UF, regime principal, modalidade IBS/CBS e fonte. Cadastre o tributo e confira a classificação vigente do produto, grupo, origem fiscal, NCM, justificativa e fonte.
2. Em novo registro, selecione o perfil e o tributo. Escolha um escopo por versão. Um grupo principal alcança seus subgrupos. Um subgrupo restringe a seleção a esse nível. Uma classificação individual limita a regra àquela versão do produto. Não existe prioridade automática entre esses escopos.
3. Informe procedência, operação, finalidade, perfil do destinatário, UFs e, quando pertinentes, municípios de sete dígitos. Informe chaves explícitas de condição e cenário de benefício. Documente também cenários de ausência de benefício. A matriz não deduz um benefício a partir da UF.
4. Registre vigência, fundamento e fonte. CFOP, CSOSN, CST do tributo, cBenef, cClassTrib, percentuais e outros tratamentos são opcionais. Campos sem parâmetro permanecem nulos. Salve como pendente, confira o histórico e aprove em ação separada sem mudar os dados. Para alterar regra aprovada, encerre a vigência aberta e crie outra versão.
5. Consulte a data desejada e selecione o tributo. Em **Hipótese por lote**, escolha um lote existente e uma finalidade simulada. Em **Saída registrada por item**, selecione a saída. A consulta usa as quantidades alocadas e finalidades documentadas de cada fração. O operador da simulação não pode sobrescrever essas finalidades pelo formulário.
6. Compare os resultados. Um único candidato aprovado é aplicável no cenário consultado. Nenhum candidato significa regra ausente. Dois ou mais candidatos geram conflito e exibem todas as referências. Falta de prova ou de contexto gera pendência antes da escolha de regra. Havendo vários estados, o resumo prioriza pendência, conflito e ausência, nessa ordem. Cada fração mantém seu próprio diagnóstico.

## Critérios e limites

- Perfil e classificação são verificados na data simulada, com limites inclusivos. A UF do perfil deve corresponder à origem na venda e ao destino na compra. Se uma restrição municipal puder mudar o resultado e faltar o município, a consulta pede o dado, inclusive quando houver regra ampla.
- A modalidade IBS/CBS é a da versão do perfil da Fase 1. A finalidade comercial não é a origem fiscal da NF-e. Operações e finalidades usam opções padronizadas. Para “outra”, a condição documental delimita o cenário. Textos legados não são convertidos automaticamente em finalidades da matriz. Registre novamente a finalidade e sua fonte em Procedência comercial quando necessário.
- A procedência é conferida nas evidências do lote. O simulador não usa a declaração de finalidade como prova. Aberturas e ajustes sem atestação estruturada de origem única permanecem pendentes, inclusive atestações antigas baseadas em texto. Reconfirmar somente mediante documento integral de uma única procedência. Não há fracionamento automático de abertura mista. Devoluções sem identificação suficiente continuam pendentes.
- A venda mista só é avaliada como saída completa se a soma das quantidades cobrir todo o item. O estorno impede simular aquela saída como ativa. Na hipótese por lote não há validação de disponibilidade comercial ou promessa de venda. A data simulada escolhe vigências, não reconstrói o estoque histórico. O sistema usa a última evidência comercial vigente.
- A tela **Regras** anterior permanece como consulta separada. As referências antigas não viram candidatas implicitamente, pois não contêm todas as dimensões da matriz. Cabe à administração revisar a transposição e à contabilidade confirmar os enquadramentos e fontes. O perfil do destinatário e as chaves legais são entradas da simulação, sem inferência automática pelo cadastro.
- As opções de resultado não emitem documento, apuram tributo ou geram lançamento. A consulta é somente leitura e retorna `calculo_habilitado=false`. Os testes usam valores sentinela e UFs fictícias. Formatos não substituem validação em tabelas oficiais. A mesma pessoa com perfil administrador pode preparar e aprovar em etapas distintas.

## Evidências técnicas

| Ensaio | Resultado |
| --- | --- |
| PostgreSQL 17.12 local | 44/44, zero falhas e zero ignorados. Inclui os três ensaios com sessões independentes da Fase 2.1. |
| PGlite | 41/41, zero falhas e zero ignorados. |
| Produção e revenda | Saída de duas unidades, uma própria e outra de terceiros. Cada fração encontrou tratamento distinto. Uma regra adicional do grupo principal gerou conflito só na fração própria. |
| Rações e vigência | Duas rações com subgrupos distintos receberam tratamentos A e B. A regra A foi válida de 01/01 a 28/02/2027 e a seguinte entrou em vigor em 01/03. Antes do intervalo, regra ausente. |
| Geografia e tratamento | Operação interna e interestadual com regra por classificação. Município faltante gerou pendência e município divergente não correspondeu. Percentual fictício permaneceu documental, sem cálculo. |
| Pendências | Regime e modalidade não confirmados, produto sem validação, finalidade livre, abertura com finalidade registrada sem prova de origem, devolução parcial, cancelamento e benefício não informado. |
| Segurança e trilha | Operador e administrador inativo sem consulta ou edição. Anônimo sem execução. Rejeitados aprovação direta, ausência de fonte, percentual superior a 100 e alteração protegida. Autor e estados conferidos na auditoria. |
| Regressão | Comparação de produtos, custo, valor de estoque, movimentos, itens, títulos, margem e DRE antes e depois das operações exclusivamente documentais, sem diferenças. Compras, vendas, perdas, cancelamentos, cartões e concorrência passaram nas suítes anteriores repetidas. |
| Interface | Chrome em 1380 × 970 e 390 × 844 simulado com Auth e PostgREST locais. Criação, aprovação, saída mista, ausência e abertura pendente conferidas. |
| Qualidade | TypeScript sem emissão, ESLint do escopo, build Next.js local isolado e verificação do diff. |

[SQL aditivo](../../../supabase/migrations/20270218_matriz_documental.sql) · [Suíte da matriz](../../../scripts/matriz.test.mjs) · [Simulador](../../../src/app/empresa/fiscal/matriz.tsx)

Para reproduzir, seguir a [preparação do laboratório descartável](../final/README.md) e executar `node --test --test-concurrency=1 scripts/*.test.mjs`. Para PostgreSQL, usar FISCAL_PG_LOCAL=1 e senha temporária do laboratório apenas no processo. Sem essas variáveis a execução usa PGlite. As suítes aplicam os arquivos SQL do disco em sequência. O ambiente visual usou uma cópia local fictícia de homologação da Fase 2.2.

## Decisão pendente

Revisar a cobertura dos perfis de destinatário, a modalidade de recolhimento por estabelecimento, os municípios pertinentes, as chaves de condição e os benefícios. Definir o responsável pela transposição das referências antigas. Mantida a premissa de empresa única da branch. Sem merge, deploy ou acesso à produção. Aguardar Albert e aprovação expressa do proprietário.
