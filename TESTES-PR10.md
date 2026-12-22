# PR 10 · Testes funcionais complementares

Em build local com Auth, PostgREST e PostgreSQL descartáveis, o erro de relógio não reapareceu. O carregamento incompleto tinha outras causas.

| Módulo | Diagnóstico | Teste após preparação temporária |
|---|---|---|
| Financeiro | O papel authenticated não tinha SELECT nas tabelas de suporte. A primeira falha foi clientes_fornecedores. | Lista de títulos fictícios carregada. Aberto Baixas e recibos e confirmado o estado sem pagamento. |
| Contabilidade | Faltava leitura de contas financeiras e adquirentes. | Cadastro carregado e produto fictício selecionado na classificação, sem salvar. |
| Expedição | A conta possuía acesso ao estoque, mas não participava do piloto. O redirecionamento para Estoque respeita acesso_app_vendas. | Com participação fictícia, aberta a fila, pesquisado Filé em Produtos do app e conferido o retorno à fila vazia. |

Somente no banco descartável, com RLS ativa, habilitou-se leitura de clientes_fornecedores, contas_financeiras, adquirentes_cartoes e financeiro e participação da conta fictícia. Após a prova foram retirados os quatro acessos temporários e a participação. Nenhuma migração de permissão é proposta. Nenhum pagamento, alteração de classificação ou expedição real foi executado.

Para reproduzir a etapa positiva, usar o cenário sintético HML33 com permissões de laboratório e participação já preparadas, app em 127.0.0.1 porta 3482 e gateway local na porta 35522. Com Playwright, Chrome e SENHA_FICTICIA configurados no laboratório, executar `node scripts/verificar-pre-render.cjs`. O script limita requisições às duas origens locais. A prova cobre consultas e navegação, sem exercitar gravação ou despacho de pedidos.
