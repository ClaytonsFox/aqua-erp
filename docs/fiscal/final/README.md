# Xicotti Fiscal 1.0 · Homologação final da fase 1

21/12/2026 · PR #2 · feat/fiscal-fase-1 · base main 899e4a3

**Resultado técnico local favorável com ressalvas. Aguardar decisão expressa do proprietário.** Nenhum merge, deploy, acesso ao banco produtivo, ativação de cálculo, serviço pago ou mudança da fase 2. Este ensaio substitui a simulação de Auth e REST do [relatório anterior](../README.md).

## Ambiente e dependência Windows

- Cluster PostgreSQL 17.12 x64 isolado em 127.0.0.1:55438, autenticação SCRAM. Supabase Auth v2.200.0 compilado do código oficial, com 78 migrações próprias aplicadas, em 55439. No Windows foi necessário um overlay de compilação apenas no listener de cmd/serve_cmd.go: usar net.ListenConfig sem o controle Unix SO_REUSEPORT. Código de login, emissão de sessão e migrações do Auth preservados.
- PostgREST 16.8 x64 em 55440. Um proxy HTTP local em 35471 roteou /auth/v1 e /rest/v1 para esses serviços. A interface Next.js em 3431 usou sessões reais e banco descartável. Não houve Docker, Supabase hospedado nem simulação de respostas de API nesta rodada. Não se certificou o stack completo do Supabase CLI.
- O primeiro início do PostgREST falhou sem LIBPQ.dll. A biblioteca 17.12 x64 já estava no diretório bin do PostgreSQL portátil, com assinatura válida de EnterpriseDB. Os três binários apresentaram PE 0x8664. O launcher colocou esse diretório no PATH do processo e restaurou o valor anterior. Verificamos o módulo efetivamente carregado, HTTP 200, conexão com PostgreSQL 17.12, cache com 51 relações e 70 RPCs e novo teste autenticado após reinício. Nenhuma DLL avulsa foi baixada, instalação removida ou PATH permanente alterado.
- Para repetir no Windows, usar PowerShell dedicado e o script [postgrest-fiscal-local.ps1](../../../scripts/postgrest-fiscal-local.ps1) com -PgBin e -Postgrest apontando para binários confiáveis. Sem -Iniciar, apenas confere os executáveis. Com -Iniciar, fornecer FISCAL_LAB_REST_PASSWORD e FISCAL_LAB_JWT descartáveis. O launcher aponta exclusivamente a fiscal_ui no loopback. Abrir o EXE isoladamente não herda o PATH do launcher.

## Migrações e reprodução

1. Em instalação limpa da branch, executar npm ci. Usar exclusivamente um cluster descartável. Criar os papéis anon, authenticated, service_role e authenticator, esquema auth do GoTrue, extensões em extensions, pgcrypto e permissões básicas do Supabase. Inicializar Auth e criar uma cópia vazia fiscal_template antes de inserir usuários ou objetos do ERP. Identificar somente essa cópia com o comentário de banco xicotti-lab-descartavel. O executor exige o marcador e verifica se auth.users está vazia. Usa uma nova base de nome aleatório por execução e encerra a cópia de teste no fim.
2. Definir FISCAL_PG_LOCAL=1 e FISCAL_LAB_PASSWORD apenas no processo de teste. Executar `node --test scripts/*.test.mjs`. Repetir sem essas variáveis para PGlite. SQL lido integralmente do disco. As permissões de negócio são testadas sob o papel authenticated. Os testes SQL usam IDs fictícios e a função auth.uid() do banco. Os testes HTTP abaixo utilizam tokens emitidos pelo serviço real.
3. Para reproduzir o controle negativo, definir também FISCAL_SEQUENCIA_ORIGINAL=1 e executar `node --test scripts/fiscal.test.mjs`. Sem a correção, o passo 20270110 falha com “Bloco de repasses não localizado”. Remover a variável para testar a proposta. A regra de checkout LF e o passo adicional 20270109120000_compat_repasses.sql eliminam a incompatibilidade literal do SELECT legado. Nenhum SQL antigo foi reescrito. A sequência proposta passou nos dois motores. Os arquivos com prefixos repetidos e o arquivo sem data exigem conferência antes de qualquer automação com CLI.
4. Para teste HTTP, usar fiscal_ui independente com a sequência corrigida, empresa e produtos fictícios, uma regra aprovada e os usuários 1, 2 e 3 em example.invalid, respectivamente administrador ativo, operador ativo e administrador inativo. Cadastrar via Auth local e configurar os perfis apenas nessa base. Com FISCAL_SENHA_TESTE temporária, executar `node scripts/fiscal-api.mjs`. Esse teste grava uma regra de demonstração por execução. Não compartilhar segredos nem carregar arquivos de ambiente da aplicação real.

## Resultados

| Área | Evidência |
| --- | --- |
| Testes | PostgreSQL real 17/17. PGlite 17/17 na mesma suíte. Zero falhas ou testes ignorados. A falha do controle original foi reproduzida em execução separada. |
| Instalação nova | Venda de R$ 60 no cartão. Nenhum repasse anterior à aprovação, três parcelas de R$ 20 com taxa de R$ 0,60 e líquido R$ 19,40 por parcela após aprovação. Segunda confirmação recusada. |
| Instalação existente simulada | Banco já migrado e povoado com vendas e repasses. Reaplicação da compatibilidade preservou a definição da função, todos os títulos, saldos, margem e DRE. Nova confirmação recusada e três parcelas mantidas. Não representa todas as variantes de instalações antigas. |
| Compra e custo | Dez unidades a R$ 10, frete 12, despesas 3, seguro 1 e desconto 6. Custo total R$ 110 e unitário R$ 11. Testes adicionais de rateio, centavos e vencimentos. |
| Estoque, vendas e financeiro | Venda de duas unidades por R$ 40, margem R$ 18, oito unidades com valor de R$ 88, R$ 110 a pagar e R$ 40 a receber. Cancelamento recompôs dez unidades avaliadas em R$ 110. Itens históricos, margem e DRE preservados. Venda sem cadastro fiscal continuou operando. |
| Acessos | O usuário de teste foi corrigido para operador explícito, pois o gatilho criava perfil básico. Login real, redirecionamento para dashboard e acesso direto conferidos. Operador e administrador inativo não leram dados fiscais nem alteraram regras. Escrita de tributo negada com 403 e consulta anônima com 401. |
| Cadastro e auditoria | Perfil criado, validado e conflito recusado. Cadastro de tributo, classificação de produto, regra pendente, rejeição sem fonte, aprovação e registro do autor e estados. DELETE da auditoria negado. Datas inclusivas, fim de vigência e ausência de regra validados. Sem alíquota presumida. |
| Interface | Chrome em 1380 × 970 e largura simulada de 390 × 844. Cinco produtos, quatro pendências na referência e três depois da validação. Conferidos filtro, seleção, consulta por destinatário e histórico. Não houve teste em aparelho físico. |
| Qualidade | Build e lint do escopo passaram. Lint geral mantém cinco erros preexistentes de require em scripts/expedicao-servico-local.cjs. Avisos de Date.now() em pré-renderização de outros links. Nenhum da rota /empresa/fiscal no ensaio. |

[Perfis](perfis.png) · [Produtos](pendencias.png) · [Tela estreita](celular.png) · [Vigência](vigencia.png) · [Auditoria](auditoria.png)

## O merge dispara produção?

**Nenhum gatilho encontrado no repositório. Não há garantia sobre integrações externas.** A main e o PR não têm workflows ou scripts de publicação no ciclo de build. Consultas de leitura no GitHub retornaram zero workflows, execuções na main, webhooks, ambientes e deployments. O último commit da main não tinha checks ou status. Não houve merge de prova. Um provedor pode consultar a branch externamente sem registrar deployments no GitHub. Não foram acessados painéis ou bancos de produção. Antes de autorizar o merge, o proprietário deve confirmar ou desativar automações externas de hospedagem e migrations, inclusive integrações por GitHub Apps.

## Plano proposto, não executado

1. **Bloquear a implantação até aprovação.** Confirmar gatilhos externos, janela, operador e critério de interrupção. A main usa cadastro único. Em destino multiempresa, interromper e adaptar chaves, segregação e permissões antes de nova homologação. Mapear a versão real das funções e do histórico de migrações em cópia sanitizada autorizada.
2. **Preparar recuperação.** Identificar artefato anterior, garantir backup restaurável e ensaiar restauração e retorno do aplicativo em ambiente independente. Registrar contagens de vendas, títulos, parcelas e totais de estoque, margem e DRE.
3. **Separar merge e publicação.** Após autorização, revisar o diff aprovado. Não repetir scripts históricos por lote. Instalação nova usa a sequência corrigida. Em base com 20270110 aplicada, não reprocessar repasses antigos. Aplicar apenas os passos pendentes aprovados, em transação, antes de expor a tela.
4. **Conferir.** Verificar APIs, RLS e visibilidade da tela como administrador e operador. Comparar os controles anteriores sem lançar dados fictícios no ambiente de destino. Interromper se houver vazamento entre empresas, diferença financeira, duplicidade ou erro de autenticação.
5. **Reverter.** Antes do commit, usar ROLLBACK. Após commit, restaurar o aplicativo anterior, bloquear o acesso aos objetos fiscais por revogação revisada se necessário e preservar a auditoria. Não apagar tabelas, extensões ou lançamentos. Se houver divergência de dados, suspender gravações e validar recuperação a partir do backup em outra instância antes de qualquer restauração autorizada.
6. **Ensaio de contenção.** No laboratório, revogamos em transação o acesso às cinco tabelas fiscais e à RPC e verificamos o bloqueio. ROLLBACK restaurou os privilégios e preservou contagens de produtos, regras, eventos e títulos. Não foi feito restore integral de um banco de destino.

O proprietário e a contabilidade ainda precisam validar enquadramentos, vigências e fontes. Cálculos definitivos permanecem desabilitados.
