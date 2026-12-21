# Homologação técnica · Xicotti Fiscal 1.0, fase 1

**21/12/2026 · PR #2 · feat/fiscal-fase-1**

**Resultado local com ressalvas. Aguardando aprovação do proprietário.** Nenhum merge, deploy ou acesso ao banco produtivo. A versão original da sequência de migrações não passa em instalação limpa.

> **Atualização** — Consulte a [homologação final com PostgreSQL, Auth e PostgREST reais](final/README.md). O relatório abaixo documenta a rodada inicial. Na rodada final, o teste de operador passou a exigir explicitamente esse perfil.

## Instalação isolada

PGlite 0.6.3 descartável, com pgcrypto e btree_gist reais, papéis de teste, auth.uid() local e dados fictícios. Os testes leem os arquivos SQL na íntegra. Não há substituições no executor. Nenhum arquivo de migração preexistente sofreu alteração. O ambiente simula o contrato de autenticação e permissões básicas do Supabase.

- **Controle original, sem a correção.** No checkout Windows com CRLF, a migração 20270106 falhou ao procurar literalmente o vencimento. A regra de checkout em .gitattributes preserva LF tal como no Git. Com os bytes originais em LF, 20270110 falhou com “Bloco de repasses não localizado”. A função criada em 20261205 separa o SELECT e o FROM com uma quebra de linha.
- **Sequência proposta.** A migração adicional 20270109120000_compat_repasses.sql ajusta apenas o espaço entre essas duas partes da definição legada antes de 20270110. Aborta se não encontrar a forma prevista. Não faz alteração quando a função de geração dos repasses aprovados já existe. O teste compara a definição antes e depois dessa reaplicação. O esquema, as migrações datadas, a fase fiscal e create_dashboard_preferences.sql passaram.
- **Risco de implantação.** O repositório contém versões datadas repetidas, um arquivo sem data e um novo passo intermediário. O executor local usa ordenação por versão e nome. Não aplicar automaticamente pelo CLI em bases existentes. Revisar o histórico real em cópia sanitizada e decidir se a compatibilidade deve ficar restrita à instalação inicial. Não se certificou o CLI, Auth ou PostgREST oficiais.

## Reprodução em checkout novo, com Node 26

```sh
npm ci
# Controle negativo reproduzível, falha esperada em 20270110
node -e "process.env.FISCAL_SEQUENCIA_ORIGINAL='1'; import('./scripts/fiscal.test.mjs')"
# Proposta completa, em outro processo
node --test scripts/*.test.mjs
npx eslint src/app/empresa/fiscal scripts/fiscal-banco.mjs scripts/fiscal.test.mjs scripts/pendencias-fiscais.test.mjs
npm run lint
npm run build
```

Para o build use exclusivamente URL de loopback e chave pública fictícia. Não carregar variáveis de produção. Os testes SQL não usam URL ou credenciais externas.

## Evidências e limites

| Ensaio | Resultado observado |
| --- | --- |
| Suíte Node | 16 aprovados, sem falhas ou saltos. |
| Perfis e papéis | Administrador ativo consultou e validou. Operador sem visibilidade ou alteração via RLS, sem aprovação e sem escrita na auditoria. Administrador inativo e anônimo bloqueados. |
| Vigência | Fronteiras inclusivas, intervalo inválido, colisão de versões, encerramento e proteção da versão anterior conferidos. |
| Aprovação | Falta de fonte, vínculo pendente e sobreposição recusados. Destinatário diferente não resolve a regra. Alíquota nula e cálculo desativado. |
| Auditoria | UUID do autor e estados anterior e atual conferidos. Exclusão bloqueada. |
| Compra e venda | 10 unidades a 10, mais 12 de frete, 3 de despesas e 1 de seguro, menos 6 de desconto. Aquisição de 110 e custo unitário 11. Venda de duas unidades por 40, margem 18. |
| Estoque e financeiro | 8 unidades avaliadas em 88, 110 a pagar e 40 a receber. Itens, margem, saldos e DRE idênticos antes e depois da migração. Venda e cancelamento também funcionaram sem classificação. Cancelamento inicial recompôs 10 unidades e 110 em estoque. |
| Cartão | Venda de 60 sem repasse antecipado. Após aprovação, três parcelas com bruto 20, taxa 0,60 e líquido 19,40 cada. Repetição recusada. |
| Build e lint | Build Next.js e lint do escopo passaram. Lint global mantém 5 erros de require no serviço preexistente scripts/expedicao-servico-local.cjs. |

## Validação visual

Chrome em loopback, aplicação Next.js compilada, banco PGlite, Auth e interface REST simulados localmente. Os testes SQL usam as funções e políticas do banco. Os testes visuais não substituem uma execução contra o serviço Supabase completo.

1. Acessar Minha empresa → Configuração fiscal como administrador e abrir [Perfis](perfis.png). Conferir que nenhuma opção tributária foi presumida. Com operador, o acesso direto levou a /dashboard.
2. Em [Produtos](pendencias.png), observar quatro pendências em cinco produtos de demonstração. Procurar “Kit”, iniciar Classificar e conferir a seleção. Verificar a disposição em [390 × 844](celular.png) e em 1380 × 970, sem rolagem horizontal.
3. Revisar a classificação fictícia de “Ração experimental”. Confirmar redução para três pendências e consultar a [auditoria](auditoria.png) com a transição de pendente para validado.
4. Em [Regras](vigencia.png), consultar a operação fictícia de 02/01/2027. O destinatário correspondente retorna a referência. Trocar apenas o destinatário e conferir a ausência de regra.
5. O Next.js registrou avisos de Date.now() durante pré-renderização de links de outras rotas, inclusive /empresa. A rota fiscal passou a aguardar a requisição e não voltou a apresentar o aviso no ensaio.

## Antes de liberar

O proprietário deve revisar a correção intermediária e a adequação à base de destino. A main auditada usa empresa única. Uma instalação multiempresa exige revisão de chaves, permissões e isolamento. Repetir o fluxo com Auth e PostgREST reais em ambiente isolado antes de considerar a implantação. O contador e o proprietário ainda precisam validar enquadramentos e fontes. [Plano de reversão e limites](../../FISCAL-1.md).
