# XICOTTI Fiscal 1.0 · Fase 2.2 · Classificação e agrupamento fiscal

21/12/2026 · branch `feat/fiscal-fase-2-2` · base `feat/fiscal-fase-2-1` em `010fb92`.

**Parecer para Albert e o proprietário.** O ambiente isolado passou nos testes descritos abaixo. A entrega permanece em revisão. Nenhum merge, deploy, consulta a banco de produção ou cálculo tributário definitivo. Os registros, documentos e códigos usados nos testes são fictícios e não constituem orientação de enquadramento.

## Evidência da etapa anterior

[PR #3](https://github.com/ClaytonsFox/aqua-erp/pull/3) · [Relatório de procedência](../procedencia/README.md)

Duas saídas distintas disputaram simultaneamente um lote de duas unidades. O controle negativo em 4e3f499 reproduziu dupla alocação em REPEATABLE READ. Com a migração 20270216 apenas uma sessão confirmou a retificação. A outra obteve conflito de serialização ou saldo insuficiente, conforme o isolamento. O teste usa pg_blocking_pids para verificar a espera efetiva da segunda sessão. A saída perdedora preservou sua alocação. O teste de alteração direta permitida pelo banco passou de zero a cinco e depois três unidades em produto descartável. O espelho documental não criou movimento físico. Não se reconstruíram diferenças antigas.

## Roteiro de revisão

1. Entre como administrador ativo. Em Minha empresa → Configuração fiscal → Produtos, selecione a data de referência. Confira [o painel](painel.png), os indicadores, a busca e o filtro por grupo. O diagnóstico separa falta de cadastro, intervalo sem vigência, sobreposição, dados incompletos, revisão e validação. Um produto pode ter outras versões fora da data consultada.
2. Em Configurar grupos e subgrupos, crie um grupo e um subgrupo. Cada grupo aceita um nível de descendência. Nome editável com auditoria, hierarquia estável. A categoria comercial do estoque permanece independente.
3. Selecione os produtos, confira a lista inclusive após filtrar e abra [Preparar rascunhos em lote](lote.png). Informe destino e vigência. O processamento é atômico. Produto inexistente, repetido ou período já ocupado impede a operação inteira. NCM, origem e CEST podem ficar em branco. O GTIN é individual.
4. Use Conferir versão para revisar cada produto. Registre os identificadores pertinentes, a fonte e a justificativa, salve a pendência e reabra. Apenas então escolha Validado, sem modificar campos no mesmo envio. [Resultado da validação](validacao.png) · [Largura simulada de 390 px](estreita.png). O ensaio de navegador criou dois rascunhos e validou um deles. O teste usa marcadores numéricos fictícios para verificar formato.
5. Em Procedência comercial por lote, selecione o produto. Em uma venda mista, informe a finalidade e a fonte de cada fração separadamente. [Exemplo de duas frações](finalidade.png). O histórico preserva autor, instante, alocação, finalidade, evidência e procedência. Nova revisão do lote, realocação ou estorno invalida a referência anterior para uso corrente. Uma finalidade não comprova a procedência nem valida o cadastro do produto.
6. Em Regras, revise os campos opcionais CFOP, CSOSN, CST, cBenef e cClassTrib no contexto da operação, destinatário, UF, condição, perfil e vigência. Nenhum deles é sugerido pelo grupo ou aplicado a uma transação.

## Implementação e controles

- A [migração 20270217](../../../supabase/migrations/20270217_grupos_fiscais.sql) acrescenta grupos e estende as versões de classificação e regras existentes. O vínculo de grupo é temporal via classificação. A trilha fiscal registra mudanças com a identidade da sessão. Versões históricas validadas são preservadas. Sem grupo ou justificativa, aparecem incompletas para a revisão atual. Uma nova versão exige respeitar a vigência protegida.
- As tabelas usam permissões da aplicação e políticas por linha. O cadastro em lote ganhou bloqueio transacional por produto sem exigir permissão de alteração de estoque. O navegador detectou a exigência indevida de UPDATE no ensaio inicial. O novo teste retira esse privilégio e confirma a criação dos rascunhos.
- Não há classificação integral automática de abertura. Para declarar origem única em abertura ou aumento direto, o administrador precisa atestar a comprovação integral, fornecer referência e justificar. A atestação integra o histórico. **Se houver mistura, manter pendente.** A aplicação não verifica documentos externos nem desmembra automaticamente saldos históricos. Não é permitido usar o grupo fiscal para inferir procedência. Retornos insuficientemente identificados ficam pendentes, inclusive no fluxo de revisão.
- Sem movimento operacional pelas novas funções. No ensaio, a preparação e a validação preservaram os controles de venda, estoque, títulos, margem e DRE. A finalidade foi conferida também com comparação de produtos, custos, compras, lotes operacionais, itens e movimentos. As rotinas do ERP foram exercitadas somente em cópias descartáveis com dados fictícios.

## Homologação

| Ambiente ou teste | Resultado |
| --- | --- |
| PostgreSQL local | 37/37, sem falhas ou testes ignorados. Inclui três testes com sessões independentes. |
| PGlite | 34/34, sem falhas ou testes ignorados. |
| Permissões e histórico | Operador e administrador inativo bloqueados, anônimo sem leitura de grupos. Renomeação, preparação, validação e histórico de regra conferidos. |
| Integridade | Lote atômico, duplicidade, subgrupo de terceiro nível, formatos inválidos, edição durante aprovação, vigência, histórico protegido e conflitos de saldo. |
| Regressão | Compras, rateio e custos, estoque, vendas, cancelamentos, repasses de cartão, contas a pagar e receber, margem, DRE e procedência. |
| Navegador | Chrome com Auth e PostgREST reais locais. Cadastro de grupo e subgrupo, criação em lote, revisão individual, validação e finalidade de uma fração. Tela estreita simulada. |
| Qualidade | Build Next.js local em cópia isolada, TypeScript sem emissão, ESLint do escopo e verificação de espaços no diff. |

[Saída resumida das suítes](resultados.txt) · [Testes fiscais](../../../scripts/fiscal.test.mjs) · [Testes de procedência](../../../scripts/procedencia.test.mjs)

Reprodução restrita ao [laboratório descartável da Fase 1](../final/README.md). Executar `node --test scripts/*.test.mjs` com FISCAL_PG_LOCAL=1 e senha efêmera do laboratório no processo. Para PGlite, remover essas variáveis e executar `node --test --test-concurrency=1 scripts/*.test.mjs`. As migrações são lidas do disco em sequência. A suíte final cobre a versão corrigida do índice de nomes acentuados. A cópia visual preexistente recebeu a correção do bloqueio de lote em separado.

## Decisões pendentes

Albert deve revisar o fluxo de abertura, os conflitos de vigência e as permissões. O proprietário e a contabilidade devem definir os grupos reais, responsáveis, fontes e critérios de comprovação. A validação é administrativa e pode ser realizada pelo mesmo administrador em ação separada. Não há consulta a tabelas oficiais ou certificação do código, dígito verificador, benefício ou enquadramento. O escopo da finalidade é a alocação de saída, não um motor de regras ou cálculo. Manter o modelo de empresa única em homologação até nova decisão. Em caso de falha, recriar a cópia descartável. Não remover trilhas de uma instalação em uso.
