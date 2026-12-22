# XICOTTI Fiscal 1.0 · Fase 4.3

Homologação fictícia a partir de c4602bf. Revisão solicitada ao Albert. Nenhum cálculo oficial, merge, deploy ou acesso à produção.

## Como conferir

Em Empresa → Fiscal → Rentabilidade gerencial, consulte até 366 dias e abra uma venda. Preencha a classificação gerencial, a origem documental e os totais exclusivos da venda. Verifique as parcelas incorporadas antes de confirmar. Campos em branco bloqueiam a estimativa. Preserve a versão e reabra pelo número. Nova consulta lê os registros de novo. As versões anteriores são somente leitura.

O ranking usa exclusivamente estimativas conciliadas com vendas registradas. Na amostra, 5 de 12 vendas têm cobertura. A ordenação em reais ou por percentual usa a razão entre somas, sem média simples das porcentagens. Receita registrada, baixas financeiras líquidas de estornos por data de caixa e resultados estimados têm escopos diferentes. O painel de baixas cobre somente recebimentos vinculados com baixa individualizada.

![Ranking parcial](ranking.png)

## Memória reproduzível

Lambari juvenil, venda 2. R$ 40,00 brutos, sem desconto, CMV histórico de R$ 20,00. Duas frações de mesma quantidade recebem R$ 10,00 de CMV cada. O fixo direto de produção de R$ 1,00 pertence à fração própria. Restam R$ 19,00 variáveis. Sem taxa, deduzem-se R$ 1,01 de comissão, R$ 0,50 comerciais, R$ 1,00 de entrega e R$ 2,00 simulados. Contribuição de R$ 16,49 (41,23%). Após o fixo de produção e R$ 1,00 de fixos indiretos, resultado de R$ 14,49. A margem planejada de 25,4144% fica separada. O vínculo fictício demonstra a comparação e não comprova planejamento anterior à venda.

![Venda mista e vínculo](lotes.png)

Congelado de revenda, venda 8. Receita de R$ 20,00, CMV variável de R$ 10,00, comissão de R$ 1,01, comercial de R$ 0,50, entrega de R$ 25,00 e simulação de R$ 1,00. Contribuição negativa de R$ 17,51. Após R$ 1,00 fixo, prejuízo estimado de R$ 18,51.

## Fontes e controles

- A migração 20270225 lê vendas e itens, a visão histórica da DRE, pré-vendas, comissões, baixas, perdas e alocações de estoque com referências à compra ou produção. O frete cobrado já integra o bruto. A taxa histórica entra uma vez. A comissão apurada ou paga prevalece. Comissão em apuração não aceita substituição.
- O motor 4.3.1 distribui gastos comuns pela receita líquida dos itens e depois pela quantidade dos lotes. CMV por fração é rateio do histórico do item. Centavos inteiros, maiores restos, ordem estável de UUID e arredondamento percentual de meio para longe de zero. A simulação vigente da Fase 3.3 fornece tributos por fração que devem fechar com a operação.
- Cancelamento e devolução integral excluem a venda original. O período é o da venda, sem criar lançamento reverso em período posterior. Retorno parcial identificado sem conciliação bloqueia a venda. Perdas e mortalidade aparecem separadamente para evitar dedução repetida. Gastos adicionais, classificação do fixo incorporado, entrega efetiva e dimensões suplementares dependem de conferência humana. Não há deduplicação automática de documentos externos.
- Comparação opcional em versão salva, para item único, mediante referência documental declarada, produto, lotes, unidade, volume, canal e vigência compatíveis. O sistema não autentica o documento externo. As projeções não integram o ranking.
- RPCs restritas ao administrador. A captura preserva entradas, critérios, identificadores, plano, autor e versão do motor. A memória é reproduzida pelo código desta versão. Preservar a implementação 4.3.1 ao evoluir o motor. Uma base divergente exige nova consulta. Somente a estrutura privada de versões e seu contador recebem gravações gerenciais.

## Testes e limites

[Resultados das suítes](resultados.txt). Node 26, node --test --test-concurrency=1 scripts/*.test.mjs em PGlite e com FISCAL_PG_LOCAL=1 no cluster descartável protegido de fiscal-postgres.mjs. O teste de rentabilidade compara produtos, movimentos, itens, vendas, financeiro, comissões, faixas, mix e DRE antes e depois. Testa também bloqueio do operador, imutabilidade, concorrência em duas sessões PostgreSQL e rejeição de vínculo sem documento. TypeScript e ESLint verificados.

Capturas no Chrome do componente React isolado com memória do PostgreSQL descartável. Não houve validação ponta a ponta do login e navegação pela aplicação nesta fase. Recomenda-se validar o fluxo completo e o desempenho em períodos grandes antes de promover o módulo. Testes de RLS do PR #10 permanecem na branch separada fix/fiscal-prerender.
