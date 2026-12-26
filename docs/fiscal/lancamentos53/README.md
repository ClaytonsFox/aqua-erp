# XICOTTI Fiscal 1.0 · Fase 5.3

## Parecer para revisão do Albert

Escopo de homologação da Piracema sobre faa0831. A compra integral para revenda foi exercitada do XML fictício ao recebimento e às duplicatas. O fluxo continua impróprio para operação real. O Ti.Fire deve permanecer como emissor até os critérios de saída da Fase 7. PR #10 separado. A arquitetura multiempresa permanece em [5.2.1](../complemento521/README.md), adiada para depois da versão 1.0.

[Prévia](previa.png) · [Confirmação](recibo.png) · [Painel](mil.png) · [Regressão](resultados.txt) · [Tempos e planos](desempenho.txt)

## Fronteira do laboratório

O SQL em [laboratorio53.sql](../../../scripts/laboratorio53.sql) fica fora de supabase/migrations. O instalador e a RPC exigem base fiscal_teste_ com identificador aleatório, servidor loopback na porta 55438 e marca do template descartável. Somente participantes sintéticos predefinidos e produtos explicitamente liberados na fixture. A tela aparece em localhost ou 127.0.0.1 após aprovação sem simulação de crédito. A autoridade é do servidor. Operador sem autorização, service_role e acesso direto às tabelas privadas não recebem concessões nesta fase.

O executor [receber53.test.mjs](../../../scripts/receber53.test.mjs) cria e descarta a base. A instalação do aplicativo por si só não habilita lançamentos. Sem certificado, consulta fiscal, emissão, escrituração, apuração, pagamento, migração de produção ou publicação do aplicativo.

## Roteiro e rastreabilidade

1. Importar e conciliar em 5.1/5.2.1. Aprovar a versão vigente. Confirmar a destinação, o recebimento integral em unidade de estoque, o identificador de cada lote físico e a data.
2. Conferir as duplicatas do XML, documentar a conferência e declarar ausência de pagamento e eventos posteriores. Não há consulta externa de eventos. Exige modelo 55 de homologação, finalidade normal explícita e protocolo sintético compatível. Isso não comprova autenticidade.
3. **Conferir impactos** grava somente a memória privada da prévia. Revisar saldos, médias, custos de aquisição, obrigações e vencimentos. A fonte mantém omissões. Para o contrato numérico do ERP, componentes acessórios ausentes não acrescentam valores à composição conciliada. Créditos fiscais ficam nulos.
4. **Confirmar compra fictícia** revalida os dados no servidor. Prévia pessoal válida por 15 minutos. Qualquer diferença no plano ou revisão exige nova conferência. Há bloqueio por chave, hash, número normalizado por fornecedor, movimento referenciado e possível compra manual de total e data coincidentes. Duas notas XML com números diferentes podem ter mesmo total e data. Documentos sem identificação confiável ainda exigem conferência humana. Títulos avulsos sem vínculo de compra não comprovam recebimento.
5. A RPC chama registrar_compra_boletos uma vez. O ERP numera, cria obrigações em aberto, faz a entrada, atualiza a média e cria lotes comerciais de terceiros. O comprovante relaciona chave, hash, revisão, autor, instante, compra, títulos, movimentos e lotes. O produto vincula o lote físico ao interno. Conferência final de saldos, média, preço, custos e dívida. Divergência gera exceção transacional.
6. A integração gerencial usa a categoria compra-estoque-revenda e a conta configurada quando disponível. A memória para revisão contábil concilia estoque e fornecedores. Não há lançamento em livro oficial. A entrada não reescreve custos de vendas anteriores. O histórico fiscal original permanece no repositório de XML do laboratório.

## Memórias e limites

| Ensaio | Resultado esperado e verificado |
|---|---|
| Ração para revenda | 2,500 kg × R$ 10,00 + R$ 1,00 de frete = R$ 26,00. Média R$ 10,40/kg na amostra. Duplicatas R$ 10,00 e R$ 16,00 |
| Duas linhas | Ração e filé, R$ 50,00 + R$ 2,00 de frete, dois lotes de R$ 26,00 e uma obrigação de R$ 52,00 |
| Alevinos, filés e peixe congelado | Entradas fictícias de revenda com lotes e títulos |
| Aerador, bomba, equipamento e insumo | Bloqueados inclusive ao tentar forçar revenda. Imobilizado e consumo produtivo precisam de rotinas e classificação próprias |
| Parcial, devolução, cancelamento, divergência física | Bloqueio anterior à entrada. Sem estorno posterior automático ou processamento de evento fiscal |
| Duas sessões e repetição | Uma compra. Reenvio recusado. Documento manual NF 000551 impede duplicação. Teste também na ordem inversa |
| Falha induzida no recibo final | Produtos, contagens de títulos, movimentos, vendas e DRE comparados antes e depois. Nova tentativa válida |
| Evidência gerencial | Alteração de cadastro invalida a assinatura, suprime a contribuição, nova captura recupera a validade e mantém a memória anterior |

Restrições adicionais incluem um lote por produto por nota, até 12 duplicatas, sem grupo de pagamento, rastros XML externos ou frete faturado separadamente. Unitário de nota que não fecha em centavos e diferença entre rateio do ERP e rateio conciliado bloqueiam a operação. O teste de cancelamento cobre a declaração do operador. Ainda falta tratar eventos posteriores e conciliar reversões antes da operação real. Bloqueios amplos de tabelas e isolamento READ COMMITTED são escolhas conservadoras do laboratório. Rever granularidade, contenção e tratamento de repetição antes de qualquer liberação.

## Desempenho e reprodução

Regressão final de 171 testes em 60,034 s, todos aprovados, sem falha ou omissão. O teste visual faz parte dessa contagem. As oito verificações de esquema sintético são separadas. TypeScript e ESLint do escopo passaram durante a implementação.

No ensaio da fase, Chrome local com transporte interceptado e PostgreSQL real, 1.000 vendas distintas e 2.000 alocações, primeira leitura detalhada de 1.238 ms. Nas 20 seguintes, mediana de 980,5 ms e P95 de 1.571 ms. Referência 5.2.1 de 1.289,5 e 2.405 ms. Metas de 2.000 e 3.000 ms atendidas nesta amostra. Controle sem captura com mediana de 103 ms. Não inferir ganho causal nem SLA hospedado. A medição é da consulta com prova vigente, exclui criação, autenticação, rede externa e tempo de lançamento. Foi realizada antes dos ajustes finais de elegibilidade e auditoria da compra, sem mudanças no motor do painel.

Usar o cluster marcado do laboratório, template vazio, FISCAL_PG_LOCAL=1, FISCAL_LAB_PASSWORD local, VISUAL53=1, Chrome, Playwright e CSS de build local. Na raiz, executar node --test --test-concurrency=1 scripts/*.test.mjs e node scripts/lotes44.mjs sem AMOSTRA. O teste visual usa o componente React e a RPC SQL via adaptador local. Não cobre login ou transporte PostgREST. Oito verificações sintéticas de scripts/testar-xsd52.ps1 passaram. XSD oficial, autenticidade e verificação de eventos continuam obrigatórios para uso real.

## Cronograma revisado da Piracema

Estimativa de esforço sequencial com uma frente técnica e decisões do proprietário e da contabilidade em cada marco. Contagem a partir da revisão, sem data de corte contratada. A projeção substitui as 14 semanas indicadas no PR #17.

| Fase | Semanas de trabalho | Entregas e dependências |
|---|---|---|
| 5.3 · fechamento | 1–2 | Revisão das ressalvas, definição de destinos e exceções, amostras sintéticas, plano de reversão e aceite do proprietário |
| 6 · API e emissão | 3–8 | Seleção e aprovação do provedor, acesso ao ambiente de testes, documentação de autenticação, esquemas oficiais, cadastros, séries e credenciamento aplicável. Homologar NF-e e NFC-e, rejeições, indisponibilidade, repetição idempotente, consulta, eventos e guarda de XML e protocolos |
| 7 · validação e implantação assistida | 9–12 | Parecer contábil, classificação, conciliação por operação, ensaios de contingência e restauração, treinamento, aceite, janela autorizada e monitoramento |

Estimativa central de 12 semanas de trabalho. Reservar mais 2–6 semanas de calendário se houver espera por provedor, credenciamento, pacotes oficiais, validações ou correções. Reestimar se os fluxos bloqueados forem necessários à substituição. Nenhuma contratação ou atividade da Fase 6 foi iniciada.

### Critérios propostos para substituir o Ti.Fire

- Inventariar os cenários efetivamente usados pela Piracema. Cobrir todos os obrigatórios ou manter a substituição suspensa. Validar com a contabilidade os cadastros, regras, lançamentos e relatórios.
- Comprovar XSD oficial, autenticidade, protocolos e eventos. Validar emissão dos dois modelos em homologação, rejeição, reenvio sem duplicação e recuperação após falha.
- Recomenda-se ensaio paralelo por cinco dias úteis em ambiente isolado com documentos sintéticos, sem dupla emissão real. Exigir zero divergência inexplicada de valores, chaves, estoque e títulos e nenhum incidente crítico aberto.
- Validar exportação e consulta do acervo antigo, cópia e restauração, treinamento e suporte. Definir última numeração por série, responsável pela troca e plano de retomada sem reemitir documentos já autorizados.
- Exigir parecer do Albert e aprovação expressa do proprietário para a janela real. Em falha de autorização, perda de rastreabilidade ou divergência financeira, suspender fila, reconciliar protocolos e só então retomar o emissor anterior sob controle de numeração.
