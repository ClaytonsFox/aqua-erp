# XICOTTI Fiscal 1.0 · Fase 3.3

**Parecer solicitado ao Albert.** Homologação local com dados sintéticos em 22/12/2026. Branch `feat/fiscal-fase-3-3`, base `29794e2` do PR #8. Nenhuma alteração em produção, emissão, apuração ou apropriação de crédito.

## Como conferir no laboratório

1. Administrador ativo abre Empresa → Fiscal → Abrir bases. O formulário permite escolher contexto, vigência, tributos esperados, método, arredondamento, recuperação, condição, benefício e sinais de cada componente. Os tributos disponíveis vêm das capturas da matriz e do modelo selecionado. O editor JSON é opcional. Salvar uma nova versão exige justificativa.
2. Conferir a versão e registrar a referência do parecer recebido. A simulação exige validação tanto do modelo quanto das regras de cada fração.
3. Em Compras ou Vendas, selecionar Abrir simulador comercial e escolher uma operação registrada. Conferir o perfil, território e destinatário do modelo. Para compra, escolher também a finalidade simulada. A venda usa a finalidade registrada por lote.
4. Selecionar rateio por valor bruto, quantidade ou partes iguais. Usar quantidade apenas com unidades comparáveis. Simular e conferir o total comercial, mercadorias, linhas, tratamentos, bloqueios e coberturas. Nunca subtrair automaticamente os créditos do valor simulado.
5. Reabrir uma versão para revalidar os dados. O painel sinaliza a versão superada e oculta as somas fiscais correntes. O registro original fica disponível para auditoria, inclusive com os valores da época. É preciso simular novamente após alterações.

## Arquitetura e limites

A [migração](../../../supabase/migrations/20270222_operacoes_simuladas.sql) lê os valores comerciais no PostgreSQL, sob uma mesma visão transacional. As únicas gravações do simulador são o contador de versões e a memória fiscal. A aplicação envia identificadores, critério, finalidade de compra e versão anterior. Não aceita preços ou quantidades digitados na simulação. As chamadas de cálculo manual da 3.1 e 3.2 perderam permissão de execução para os clientes. Os respectivos arquivos permanecem consultáveis.

A compra usa quantidade e custo unitário da nota da entrada, com vínculo a compra, fornecedor, documento, produto e lote. A data de referência é a entrada. Frete externo fica separado do valor da nota. Na venda, preço e desconto são os individuais e o frete é compartilhado. A soma dos itens deve fechar com a operação. Seguro e despesas inexistentes em venda permanecem desconhecidos. Qualquer componente exigido e não fornecido bloqueia o cálculo. Uma divergência de arredondamento entre o subtotal comercial e os itens também bloqueia a soma para conferência.

O rateio distribui apenas valores compartilhados entre itens. A segunda divisão distribui a cota do próprio item entre suas frações por quantidade. Em ambos os níveis são preservados centavos pelo método dos maiores restos, com desempate pela chave estável. O cálculo usa NUMERIC e os métodos versionados da 3.2. A memória inclui documento comercial, pesos, componentes, alocações, evidências, perfil, regras, pareceres, parâmetros, autor, data e versão.

A cobertura é medida por item × tributo, exigindo todas as frações válidas. A versão é serializada por tipo e operação. Duas gravações concorrentes com a mesma referência anterior não podem confirmar a mesma revisão. O acesso é administrativo na página e nas funções do banco. Os operadores não têm acesso direto à tabela privada.

**Pontos para revisão.** Perfil, enquadramento do destinatário, UF, finalidade de compra e critério de rateio são hipóteses explicitamente selecionadas. O ERP não comprova sozinho esses parâmetros legais. O exemplo de compra usa uma finalidade comum aos itens. Uma devolução vinculada bloqueia a operação sem calcular automaticamente um valor líquido devolvido. Devoluções avulsas sem vínculo não permitem deduzir a venda original. O histórico é revalidado ao abrir, sem monitoramento em tempo real. A lista de operações não tem paginação nesta fase. Os testes de desempenho são locais e de baixo volume.

## Memória demonstrativa

Todos os parâmetros são exercícios arbitrários. HML31A inclui o frete, reduz a base em 20%, aplica 10%, difere metade do bruto e simula crédito de 25% sobre o resultado arredondado. HML31B exclui frete e aplica 1% direto, tratado como não recuperável. Os montantes não representam imposto devido.

### Venda de alevino e congelado

Mercadorias de 60,00 menos descontos de 4,00 e mais frete de 5,01 fecham em **61,01**. O frete segue pesos de 20 e 40. Cada desconto permanece no item original.

| Produto | Qtd. × preço | Desconto | Frete | Base A | Ajustada A | Bruto A | Diferido A | Simulado A | Crédito A | Base B | Simulado B |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Tilápia própria | 1 × 20 | 1,00 | 1,67 | 20,67 | 16,536 | 1,6536 | 0,8268 | 0,83 | 0,21 | 19,00 | 0,19 |
| Congelado adquirido | 2 × 20 | 3,00 | 3,34 | 40,34 | 32,272 | 3,2272 | 1,6136 | 1,61 | 0,40 | 37,00 | 0,37 |

Soma simulada **3,00**, dos quais **0,56** não recuperáveis. Crédito potencial separado de **0,61**.

### Compra de ração e mercadoria para revenda

Mercadorias de 80,00, desconto geral de 3,00, frete de 5,01, seguro de 2,00 e despesas de 1,00 fecham em **85,01**. Rateio de componentes compartilhados por quantidades 2 e 3.

| Item | Mercadorias | Desconto | Frete | Seguro | Despesas | Base A | Simulado A | Crédito A | Base B | Simulado B |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Ração | 20,00 | 1,20 | 2,00 | 0,80 | 0,40 | 22,00 | 0,88 | 0,22 | 20,00 | 0,20 |
| Revenda | 60,00 | 1,80 | 3,01 | 1,20 | 0,60 | 63,01 | 2,52 | 0,63 | 60,00 | 0,60 |

Soma simulada **4,20**, dos quais **0,80** não recuperáveis. Crédito potencial separado de **0,85**.

### Demais operações

- Lambari juvenil com dois lotes, um próprio e outro de terceiros. Mercadorias de 40,00, soma simulada de 2,00, crédito potencial de 0,40 e parcela não recuperável de 0,40.
- Filé interestadual de 20,00. Soma simulada de 1,00, crédito potencial de 0,20 e parcela não recuperável de 0,20.
- Saldo sem comprovação, venda cancelada, devolução integral, compra com divergência de um real, regra ausente, componente desconhecido, conflito de modelos e parecer pendente resultaram em bloqueios. A alteração proposital da compra ficou em transação fictícia revertida.

## Verificação

[Resultados das duas execuções](resultados.txt) · [Testes da integração](../../../scripts/comercial.test.mjs) · [Cenários comerciais](../../../scripts/comercial-ficticio.mjs)

Executar `node --test --test-concurrency=1 scripts/*.test.mjs` em laboratório. PGlite é o padrão. O adaptador nativo usa FISCAL_PG_LOCAL=1 com a credencial local de testes. Cada suíte anterior mantém seu ponto de migração para verificar o comportamento histórico. A suíte comercial aplica a migração 3.3 sobre o banco sintético da 3.2 e verifica a recusa das chamadas manuais anteriores.

- PostgreSQL local com 108/108 e PGlite com 101/101, sem casos ignorados. As duas execuções têm testes em comum. No PostgreSQL, duas sessões disputaram a mesma versão. A segunda aguardou e foi recusada. A memória inicial permaneceu idêntica.
- Dez revalidações de uma venda de dois itens levaram 242 ms no PostgreSQL e 263 ms no PGlite. Medição do teste local, sem compromisso de latência em outros ambientes.
- A comparação antes e depois das simulações preservou produtos, estoque, itens, preços, custos, vendas, financeiro, relatório de mix e margens e DRE. Só o instante de emissão do relatório de mix foi excluído. Cancelamentos e devoluções fictícios foram exercitados depois dessa comparação.
- Os cenários usam produtos sintéticos identificados por nome e lote. O catálogo local não possui o valor de enumeração Juvenil. O exemplo de juvenil usa peixe vivo de engorda com a identificação no cadastro. A última execução automatizada usa também as categorias alevinos e peixaria. As capturas do Chrome foram feitas com os mesmos exemplos identificados por nome, antes desse refinamento dos dados de teste.
- Chrome, Auth, PostgREST e PostgreSQL locais. Foram conferidos o formulário sem JSON, venda com dois itens, venda mista, operação interestadual, bloqueio de procedência, compra e histórico superado. A versão 3 do modelo interno foi criada no formulário e ficou pendente para demonstrar o bloqueio da versão anterior. As memórias aprovadas das capturas usam o modelo v2.
- TypeScript, ESLint no escopo alterado e build Next local passaram. A pré-renderização de Compras e Vendas foi corrigida e retestada. O servidor registrou erros de pré-renderização com Date.now() em rotas externas à integração, entre elas Financeiro, Estoque, Cadastros, Contabilidade e Relatórios de Vendas. Recomenda-se tratar essas rotas separadamente.
- Sem autorização para merge ou deploy. Aguardar revisão do Albert e aprovação expressa do proprietário antes da Fase 4.

## Evidências do laboratório

![Formulário sem JSON](configuracao.png)

![Venda com dois itens](dupla.png)

![Compra com dois itens](pedido.png)

![Venda mista por lote](mista.png)

![Filé interestadual](fora.png)

![Bloqueio documental](pendente.png)

![Histórico superado](historico.png)
