This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Segurança e Backups

O módulo `/seguranca` usa o perfil Administrador ativo. O CSV com separador ponto e vírgula e BOM UTF-8 abre no Excel. O arquivo `.dump` é um backup PostgreSQL em formato custom, validado por leitura integral com `pg_restore`. Credenciais da aplicação e arquivos armazenados fora do banco, como objetos do Supabase Storage, exigem backup separado.

O servidor Node.js precisa de `pg_dump`, `pg_restore`, acesso ao PostgreSQL e espaço em disco fora da pasta pública. Configure estas variáveis somente no servidor:

| Variável | Uso |
|---|---|
| `AQUA_BACKUP_DIR` | Caminho absoluto da pasta privada de backups |
| `AQUA_BACKUP_PG_DUMP` e `AQUA_BACKUP_PG_RESTORE` | Caminhos absolutos dos executáveis |
| `AQUA_BACKUP_HOST`, `AQUA_BACKUP_USER` | Host e usuário da conexão PostgreSQL |
| `AQUA_BACKUP_PORT`, `AQUA_BACKUP_DB` | Porta e banco. Padrões `5432` e `postgres` |
| `AQUA_BACKUP_CA` | Certificado CA do Supabase para TLS com verificação de identidade |
| `AQUA_BACKUP_PGPASS` | Caminho absoluto do arquivo de senha do PostgreSQL, restrito à conta do serviço |

A migração `20261217_auditoria_financeira.sql` registra eventos novos em títulos, baixas e transferências. Quando exista um usuário autenticado, guarda seu ID e nome no momento da operação. Rotinas sem usuário guardam a origem da conexão. O histórico é de leitura para administradores e alterações de negócio revertidas pela própria transação também revertem o evento de auditoria.

## Backup local do piloto

Em PowerShell 7, execute `& ./scripts/backup-piloto.ps1` na raiz do projeto.
O script lê a configuração local de backup usada pela tela de segurança.
Mantenha a pasta de destino fora do repositório. Restrinja o acesso aos arquivos,
pois o dump inclui dados de autenticação. O script verifica o catálogo, lê o
conteúdo com pg_restore e grava um arquivo .sha256 ao lado do dump.
Uma falha pode deixar um arquivo .partial. Não use esse arquivo para recuperação.

A validação diária de leitura não substitui o teste de restauração. Em ambiente
isolado e compatível, confira as compras, pagamentos, estoque e vínculos após
a restauração. Guarde separadamente as configurações, papéis do PostgreSQL e
arquivos enviados ao Storage. O dump do banco não inclui os objetos externos.
