# XICOTTI Fiscal 1.0 · Complemento 5.2.1

**Parecer para Albert e proprietário · homologação local · 26/12/2026**

Metas de consulta atingidas na carga especificada. Revisão solicitada para critérios de embalagem, custos parciais, desempenho fora da amostra e custódia de XSD. Não houve publicação, merge, acesso à produção, uso de certificado A1, serviços fiscais ou início da Fase 5.3. Continuam desabilitados a apuração definitiva e os lançamentos operacionais.

## Verificação de retomada

O [PR #16](https://github.com/ClaytonsFox/aqua-erp/pull/16) estava aberto, sem merge, com base a5a615e e ponta 853feb8a2b8d6c552c9c6021d8020395b1975a6a. O [relatório 5.2](../conciliacao/README.md) registra 152 testes aprovados. A branch local feat/fiscal-fase-5-2 coincidia com a ponta remota. Árvore limpa, sem stash ou início identificável da 5.2.1. O objeto Git de 20270228_xml_compras.sql era cf2413c7599852d3b3d77c507c4dd620fb7674a9 tanto em disco normalizado quanto no commit e foi reconferido ao final. A implementação nova está na branch local feat/fiscal-fase-5-2-1. O PR #10 continua em worktree separado.

## Medição de desempenho

| Cenário | Primeira leitura | Mediana | P95 |
|---|---:|---:|---:|
| Referência detalhada do PR #16 | 12.548 ms | 11.796 ms | Não medido |
| Controle 5.2.1 sem captura | 205 ms | 128 ms | 133 ms |
| Versão detalhada 5.2.1 | 2.486 ms | **1.289,5 ms** | **2.405 ms** |
| Limite solicitado | — | 2.000 ms | 3.000 ms |

Uma venda por identificador, mil vendas, uma linha em cada venda, dois lotes por linha, uma unidade própria e outra adquirida. R$ 40.000,00 conciliados. O ensaio confere as quantidades, a vigência da captura e a navegação até o lote. Redução observada de 89,1% na mediana em relação à referência, com amostras de tamanhos diferentes. A primeira execução é informada separadamente. Mediana das 20 seguintes pela média das posições 10 e 11. P95 pelo posto 19 em ordem crescente. Controle e referência com apenas três repetições. [Tempos e EXPLAIN ANALYZE com buffers](desempenho.txt) · [Painel](mil.png).

O teste usa o componente React real no Chrome, transporte interceptado em loopback e consultas reais em PostgreSQL descartável. Conta do clique até dois quadros após a resposta. Não mede autenticação, rede hospedada, criação da captura, primeira consulta após alteração de fonte nem escrita concorrente. A medição de plano mostrou 1.157 ms para a assinatura e 2.315 ms para a RPC inteira numa execução. Os tempos não são aditivos.

### Mecanismo e limites

A migração 20270302 mantém o cálculo 4.3.2. Ao gravar, compara assinaturas antes e depois, preservando uma prova privada imutável somente quando coincidem. A consulta compara a data e os resumos SHA-256 das linhas nas tabelas físicas selecionadas durante a migração. A leitura por venda usa uma expansão única dos resultados JSON. As fontes do ERP não recebem gatilhos ou gravações. O contador de versões, as próprias capturas e o arquivo de XML sem efeitos operacionais não integram a assinatura.

Uma prova ausente ou diferente leva à conferência integral anterior. Ela pode voltar a custar vários segundos. A assinatura varre tabelas inteiras e qualquer mudança, inclusive fora da janela, pode exigir essa conferência. Não há renovação silenciosa de provas. Capturas antigas permanecem disponíveis. Reavaliar a lista de fontes e invalidar provas ao mudar regras, funções, tabelas ou critérios temporais. Medir novamente quando outras massas e empresas forem incorporadas.

## Custos e unidades

A migração 20270303 preserva as parcelas explícitas de frete, seguro, outros e desconto, inclusive zeros. A memória identifica a fonte de cada parcela. Somente o saldo positivo é distribuído entre os itens sem valor pelo bruto e maiores restos, com desempate textual do item. Ausências permanecem nulas e o custo demonstrativo agrega os componentes conhecidos. A revisão é obrigatória quando a informação parcial exige rateio, quando falta total com parcelas ou quando há divergência. Excesso ou ausência de peso impede apresentar o rateio como conciliado.

| Frete | XML dos dois itens | Distribuição |
|---|---|---|
| R$ 1,01 | R$ 1,00 e ausente | R$ 1,00 e R$ 0,01, pendente |
| R$ 1,01 | Ambos ausentes, brutos iguais | R$ 0,51 e R$ 0,50 |
| R$ 1,01 | R$ 0,91 e R$ 0,10 | Valores preservados |
| R$ 0,10 | R$ 0,20 e ausente | Bloqueio |

Embalagens, sacos e unidades comerciais fracionadas exigem revisão. Gramas para kg requerem fator 0,001. Respeitam-se três casas decimais e o limite do estoque, indivisibilidade da unidade e equivalência entre quantidade e preço tributáveis. O caso de 2,5 caixas foi preservado como teste negativo. Duas caixas de quatro unidades resultam em oito. O critério é conservador e depende de validação operacional. A versão 5.2.1 exige nova conferência das decisões anteriores, mantendo os registros históricos.

[Compra de ração](racao.png) · [Hipótese sem crédito efetivo](credito.png) · [Pendências no celular](parcial.png) · [Quarentena](quarentena.png)

## Segurança e integração

Bloqueios transacionais por emissor e por chaves ordenadas substituem a fila global de decisões. Dois pareceres pelo mesmo token produzem apenas uma decisão válida. Uma transação de outro emissor pôde avançar enquanto a primeira aguardava. A auditoria registra empresa, hash, item, decisão anterior, versão, evidências, justificativa, autor e instante. A escrita direta e a remoção de histórico permanecem vedadas. A integração das migrações 5.1 a 5.2.1 foi testada junto com o painel. Importar e conferir XML preservou os indicadores. Alterar a descrição de um produto em transação fictícia revertida invalidou a prova, bloqueou a margem e preservou a captura original.

## Segregação futura por empresa

1. Manter uma empresa por base até a migração. A conciliação atual falha de modo fechado quando o escopo não corresponde à empresa única prevista.
2. Criar vínculo auditável entre identidade autenticada, empresa e função. Resolver o escopo no servidor e recusar empresa sem participação ativa. Aplicar RLS e validar também todas as funções com privilégios elevados.
3. Adicionar empresa às chaves estrangeiras, reservas de chave fiscal, deduplicação de arquivos, vínculos de fornecedor, travas, filas, índices, capturas, provas e eventos. Segregar arquivos, backups, retenção e exportações. Não expor a existência de documento de outra empresa.
4. Migrar em cópia descartável, com contagens e hashes por empresa. Segregar os registros ambíguos para revisão. Testar dois administradores com documentos homônimos e tentativas de acesso cruzado em leitura, escrita e concorrência. Sem consolidação nesta fase.

## XSD offline

O modo -PacoteNFe de scripts/validar-xsd52.ps1 exige metadados de fonte, revisão, responsável, impressão SHA-256 do ZIP e entradas NFe e nfeProc 4.00 e leiaute. O manifesto fixado e os hashes de cada XSD são conferidos. O limite agregado é 32 MiB. Proíbem-se DTD, redirecionamentos e dependências externas ou fora do manifesto. O verificador aceita somente o perfil de homologação. O resultado não declara autenticidade nem aptidão real.

Ainda falta a entrega controlada do pacote oficial. O responsável deve conferir o ZIP original por canal independente, registrar seu hash, revisar as dependências, fixar o hash do manifesto fora da pasta e autorizar o conjunto antes do ensaio com as duas raízes. A presença do campo shaZip não verifica o arquivo ZIP. Nenhum esquema oficial foi baixado ou certificado.

## Evidências e reprodução

[Resultados completos](resultados.txt). PostgreSQL descartável com 156 aprovações, sem falhas ou omissões. A repetição visual e gerencial passou em 22 verificações. A repetição integrada passou em 7. Oito verificações de esquema sintético passaram. As repetições não são somadas à regressão. Build Next isolado e ESLint do escopo passaram.

- Usar Node, PostgreSQL do laboratório local, FISCAL_PG_LOCAL=1 e a senha efêmera do cluster em FISCAL_LAB_PASSWORD. Rodar node --test --test-concurrency=1 scripts/*.test.mjs.
- Disponibilizar Chrome, Playwright e CSS do build local. Rodar node scripts/lotes44.mjs sem AMOSTRA. Para as capturas de conciliação, ativar VISUAL52=1 e executar node --test scripts/conciliacao52.test.mjs.
- Executar scripts/testar-xsd52.ps1 com PowerShell 7. Nenhum dado de produção ou segredo é necessário no repositório.

Aguardar revisão do Albert e aprovação do proprietário antes da Fase 5.3.
