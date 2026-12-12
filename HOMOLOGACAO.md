# Homologação local do AquaERP

Use uma cópia independente, sem arquivos de ambiente do piloto. Não inicie o serviço de expedição. A página local serve apenas o relatório e não inicializa o Next.js nem faz chamadas ao Supabase.

1. Instale as dependências com `npm ci --ignore-scripts`.
2. No PowerShell 7 execute `./scripts/preparar-homologacao.ps1 -Arquivo <caminho-do-dump> -PgRestore <caminho-do-pg_restore>` com uma cópia de segurança confiável do piloto e o arquivo SHA-256 ao lado. Apenas os esquemas public e private são extraídos, sem proprietários, permissões ou dados. Mantenha o SQL local fora do Git.
3. Execute `npm run homologacao` e abra http://127.0.0.1:3100. Encerre com Ctrl+C. Para repetir somente os testes use `node scripts/homologacao.mjs`.

Cada execução usa duas instâncias temporárias independentes do PostgreSQL via PGlite. A identidade do Supabase é simulada com uma tabela vazia e função que retorna nulo. O teste confere as quantidades de objetos da revisão 899e4a3 e o cadastro fictício isolado de cada base. Ajuste as contagens ao aprovar alterações de estrutura. As bases são descartadas ao final.

O relatório não comprova isolamento multiempresa em um banco compartilhado, autenticação, permissões efetivas, disponibilidade de integrações ou operação de ponta a ponta. Para homologação no Supabase, criar um projeto independente com permissões, autenticação e dados sintéticos próprios. Não usar o SQL de teste como implantação na nuvem.
