# XICOTTI Fiscal 1.0 · Fase 5.2

**Conciliação de documentos de compra | Homologação local | 22/12/2026**

Para revisão do Albert e aprovação do proprietário. A branch feat/fiscal-fase-5-2 parte de a5a615e, PR #15 (5.1), sobre o PR #14 (4.4). O PR #10 permanece isolado. Nenhum merge, deploy, acesso a produção, certificado A1 ou serviço fiscal. A Fase 5.3 não foi iniciada.

## Parecer executivo

É possível revisar a compra fictícia, registrar a associação e conferir o custo estimado sem lançar a nota. A liberação operacional continua bloqueada em todos os estados. Uma decisão administrativa não comprova autenticidade nem conformidade fiscal. Faltam o pacote oficial de esquemas, a validação de autenticidade e a revisão dos critérios fiscais pelo responsável.

| Verificação | Resultado e limite |
| --- | --- |
| Estrutura | Leitor mínimo 5.1, NF-e modelo 55 em ambiente 2. Custódia dos bytes, hash e eventos originais preservada. |
| XSD | Verificador offline preparado e ensaiado com esquema sintético. Pacote oficial ausente, situação pendente no ERP. |
| Consistência | Identidade, quantidade, preço e somas documentais. Exceções exigem análise. |
| Autenticidade | Não verificada. Não se usa o protocolo como prova de assinatura ou autorização. |
| Conciliação | Aprovação administrativa versionada por documento, sempre sem aptidão real. |

## Roteiro para revisão

1. Em laboratório descartável com as migrações da cadeia até 20270228, aplicar somente 20270301_conciliacao52.sql. Abrir Empresa > Fiscal > XML de compras como administrador ativo. Usar exclusivamente XML fictício.
2. Selecionar um arquivo da central. Comparar CPF ou CNPJ normalizado com a empresa e os parceiros. A conferência é sintática, sem consulta externa ou garantia de dígitos válidos. Ausência, duplicidade, razão social divergente, perfil incompatível ou inativo impedem associação. Não há cadastro automático.
3. Conferir itens conciliados e pendentes. Abrir sugestões, escolher explicitamente um código interno, informar o fator por unidade comercial e justificar. A descrição normalizada apenas sugere. Código, GTIN e NCM ajudam a buscar candidatos. A classificação interna vigente na emissão permanece independente. A tela não copia CFOP, origem, NCM ou tratamento da saída para a entrada.
4. Revisar a árvore de cada item, os totais, o pagamento e as duplicatas. A visão XML preserva grupos aninhados, campos vazios e desconhecidos. Para fidelidade de serialização, prevalecem os bytes originais da 5.1.
5. Opcionalmente simular uma taxa hipotética. Limpar a hipótese antes de decidir. Aprovar só com cobertura integral e sem divergências detectadas. Uma anotação justificada reabre a revisão. Retificar gera nova versão. Para uma chave com conteúdos diferentes, documentar o motivo, inclusive diferenças de protocolo ou espaços. Não existe botão para desbloquear a quarentena.

[Compra de ração](racao.png) · [Crédito hipotético](credito.png) · [Conciliação parcial no celular](parcial.png) · [Quarentena](quarentena.png)

## Memória de cálculo

| Ensaio sintético | Cálculo | Resultado |
| --- | --- | --- |
| Ração | 2 SC × 25 kg. 2 × R$ 12,50 + R$ 1,00 de frete | 50 kg, R$ 26,00 e R$ 0,5200000000/kg |
| Hipótese sem direito reconhecido | R$ 26,00 × 2% pelo motor decimal, método direto, arredondamento meio acima | R$ 0,52 hipotético. O custo continua R$ 26,00 |
| Alevinos para revenda | 2,5000 MIL × 1.000 | 2.500 unidades, R$ 26,00 / 2.500 = R$ 0,0104 |
| Filé congelado | 2,5000 kg × 1 | R$ 26,00 / 2,5 = R$ 10,40/kg |
| Equipamentos | 2,5000 CX × 4 no ensaio de precisão | 10 unidades, R$ 2,60/unidade. Confirmar se caixas fracionadas são admissíveis |
| Rateio parcial | Duas linhas de R$ 25,00. Frete total de 101 centavos | 51 + 50 centavos por maiores restos. Uma linha pendente e divergência no frete informado impedem aprovação |

A função private.ratear_base distribui frete, seguro, outros e desconto pelo valor bruto com desempate pela chave textual do item. O custo soma os adicionais e deduz o desconto. A divisão final usa dez casas decimais. Quantidades, valores originais e fator ficam em texto decimal, com operações numeric no PostgreSQL. O quadro é demonstrativo, inclusive quando existir divergência. O modelo proporcional pode diferir das parcelas específicas do emitente. A soma simplificada não presume como tributos compõem a nota.

SC admite 1, 5 ou 25 kg, com validação do peso quando codificado. KG, unidade, centena e milheiro seguem fatores dimensionais. Caixa e embalagem exigem fator explícito. Conferem-se qTrib, uTrib e vUnTrib quando fornecidos. Unidades ambíguas ou incompatíveis ficam pendentes. Confirmar manualmente a embalagem quando o XML não traz equivalência. A unidade interna respeita o catálogo atual.

## Persistência e segurança

- A tela em src/app/empresa/fiscal/xml/conciliacao.tsx é carregada pelo detalhe da central. O indicador de cobertura é por documento. O histórico de importação da lista e a decisão administrativa são distintos.
- A RPC public.conciliar52 valida o administrador no servidor. As decisões são inseridas apenas em private.revisoes52, com sequência, instante, autor, justificativa, documento, evidências e versão. Bloqueio de escrita direta, alteração e remoção. A chave do vínculo reúne documento do fornecedor, código e unidade comercial. Alterações de descrição, GTIN, classificação ou evidência exigem revisão.
- A validade é recalculada na leitura e antes da escrita, com token, bloqueio transacional e controle da chave 5.1. O conflito da fonte impede reaproveitar seu vínculo. O catálogo entra no resumo das evidências, portanto até mudanças em produtos sem relação podem exigir nova aprovação. A tela precisa ser atualizada para refletir alterações de outra sessão.
- A serialização das decisões é global no laboratório. Antes de escalar, medir contenção, custo de catálogo e quantidade de versões. O modelo herdado é de empresa única. Validar segregação por empresa antes de qualquer uso multiempresa.
- A estimativa reutiliza private.motor_decimal apenas com taxa de ensaio manual. Sem taxa, o crédito permanece nulo. Não há apuração, efeito em preço, custo operacional, estoque, financeiro ou DRE. A gravação de decisão sob hipótese é recusada pelo servidor. A função sempre retorna apto_real=false e definitivo=false.
- vICMS, vIPI, vPIS, vCOFINS, vIBS e vCBS são comparados por nome quando presentes nos dois níveis. Grupos homônimos ou tratamentos especiais exigem conferência da árvore. O total líquido de pagamentos considera troco. Duplicatas, antecipações, pagamentos mistos, datas e condições especiais requerem revisão manual. Não há geração de contas a pagar.

## XSD local e limites

O script scripts/validar-xsd52.ps1 recebe Pasta, ShaManifesto e Xml em disco local. A pasta deve conter manifesto.json em UTF-8 com versao, fonte e arquivos (mapa de nome XSD para SHA-256), nfe_v4.00.xsd ou procNFe_v4.00.xsd e as dependências na mesma pasta. O hash do manifesto deve ser conferido por canal independente. O resolvedor carrega os bytes em memória sem fallback de rede. A URI pacote.invalid é apenas um identificador interno. DTD proibida. Avisos e erros impedem sucesso.

O script não seleciona versões por conta própria e não autentica a proveniência do pacote. Executá-lo fora da central não altera o estado do documento. O proprietário e a contabilidade devem indicar a revisão oficial, fontes e critérios de vigência. Ainda é preciso ensaiar as dependências oficiais e vincular laudo, versão e hash à custódia. Não há validação oficial concluída.

## Ensaios e reprodução

Resultado final de 152 testes aprovados, sem falhas ou casos ignorados. A execução visual repetiu os 12 testes da Fase 5.2. A verificação XSD é separada. O Node emitiu avisos de reinterpretação de módulos TypeScript. O extrato da regressão conserva as linhas de testes e métricas.

- [Regressão](regressao.txt) com PostgreSQL nativo em 127.0.0.1, porta 55438, modelo identificado como descartável. Em PowerShell 7, configurar FISCAL_PG_LOCAL=1 e FISCAL_LAB_PASSWORD do cluster sintético. Executar `node --test --test-concurrency=1 scripts/*.test.mjs`. A rotina cria e descarta bases isoladas. Os ensaios herdados e o gerador de volume usam operações simuladas apenas nessas bases. A conferência 5.2 compara produtos, contagens operacionais e DRE antes e depois.
- [Evidências de navegador](visual.txt) com Chrome e Playwright disponível no NODE_PATH. Após build local, definir VISUAL52=1 e executar `node --test scripts/conciliacao52.test.mjs`. O componente real é montado isoladamente, com transporte interceptado para a RPC no PostgreSQL local. O teste não representa autenticação ponta a ponta no gateway hospedado.
- Concorrência com duas sessões sobre o mesmo token, operador, administrador inativo, anônimo, atualização cadastral, quarentena propagada, duplicatas, tributos, divergências financeiras, unidades e associação parcial. O índice legado rejeitou um CPF/CNPJ duplicado. A divergência de nome foi ensaiada separadamente.
- `./scripts/testar-xsd52.ps1` verificou cinco situações sintéticas. Pacote aceito, manifesto divergente, esquema adulterado, raiz incompatível e dependência ausente. Nenhum XSD oficial foi baixado.
- Compilação local Next 16.4.6 com URL de loopback e chave fictícia, 40 páginas estáticas geradas. ESLint no escopo alterado. Não houve publicação do aplicativo.

## Medição complementar do PR #14

Ensaio separado da regressão que repete mil cálculos. Executar `node scripts/lotes44.mjs` no mesmo laboratório sem AMOSTRA. [Saída medida](desempenho.txt) · [Detalhe por lote](mil.png).

A janela fictícia de 23/12/2026 contém 1.000 vendas distintas de um produto misto, R$ 40.000,00 no total. Cada venda usa um item com duas alocações, uma própria e uma adquirida. Foram conferidos identificadores, quantidades e simulações. O controle usou as mesmas vendas antes da gravação da captura. Depois da última alteração, gravou-se a versão 4.3.2. O painel confirmou 1.000 conciliadas, captura atual e detalhe por lote.

| Clique até a renderização | Primeira | Repetições em ms | Mediana das 3 |
| --- | ---: | --- | ---: |
| Sem captura | 150 ms | 136 / 118 / 124 | 124 ms |
| Com captura detalhada | 12.548 ms | 11.998 / 11.477 / 11.796 | 11.796 ms |

Chrome local, duas animações de quadro após o fim da consulta, mesma sequência do roteiro 4.4 adaptada ao transporte local. Primeira medição não significa cache frio. Uma verificação de cobertura antecedeu a série detalhada. A consulta principal levou 12.430, 11.876, 11.397 e 11.711 ms. A troca para Contribuição levou 11.358 ms na chamada ao banco. A mediana de tela foi cerca de 95 vezes maior. O tempo se concentra no banco. Não há plano de execução que permita atribuir a causa a uma função específica. Recomenda-se medir o plano, o custo de revalidar a captura e a montagem das linhas antes de otimizar. Não extrapolar para outras cargas ou redes.

## Decisão solicitada

Albert deve revisar o controle de concorrência, a memória de rateio, a associação por embalagem e o desempenho. O proprietário deve decidir os critérios de aceite e a custódia do pacote oficial com a contabilidade. Para suspender no laboratório, retirar o acesso à RPC e ao componente mantendo os históricos e XMLs. Aguardar ambas as revisões antes de iniciar a Fase 5.3.
