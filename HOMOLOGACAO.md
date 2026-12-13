# Homologação local do AquaERP

Use uma cópia independente, sem arquivos de ambiente do piloto. Não inicie o serviço de expedição. A página local serve apenas o relatório e não inicializa o Next.js nem faz chamadas ao Supabase.

1. Instale as dependências com `npm ci --ignore-scripts`.
2. No PowerShell 7 execute `./scripts/preparar-homologacao.ps1 -Arquivo <caminho-do-dump> -PgRestore <caminho-do-pg_restore>` com uma cópia de segurança confiável do piloto e o arquivo SHA-256 ao lado. Apenas os esquemas public e private são extraídos, sem proprietários, permissões ou dados. Mantenha o SQL local fora do Git.
3. Execute `npm run homologacao` e abra http://127.0.0.1:3100. Encerre com Ctrl+C. Para repetir somente os testes use `node scripts/homologacao.mjs`.

Cada execução usa duas instâncias temporárias independentes do PostgreSQL via PGlite. A identidade do Supabase é simulada com uma tabela vazia e função que retorna nulo. O teste confere as quantidades de objetos da revisão 899e4a3 e o cadastro fictício isolado de cada base. Ajuste as contagens ao aprovar alterações de estrutura. As bases são descartadas ao final.

O relatório não comprova isolamento multiempresa em um banco compartilhado, autenticação, permissões efetivas, disponibilidade de integrações ou operação de ponta a ponta. Para homologação no Supabase, criar um projeto independente com permissões, autenticação e dados sintéticos próprios. Não usar o SQL de teste como implantação na nuvem.

## Aplicação local conectada à homologação Supabase

Na pasta independente use .env.local com NEXT_PUBLIC_AQUA_AMBIENTE=homologacao e as variáveis NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY do projeto AquaERP-Homologacao. A validação do Next verifica o endereço quando o marcador está ativo. Não use credenciais de produção. Não habilite backup, expedição ou chave administrativa neste ambiente.

Use npm run dev:hml para desenvolver na porta 3101 quando livre. O painel estrutural temporário continua separado na porta 3100. A autenticação exige um usuário exclusivo de teste autorizado. A primeira ativação administrativa permanece pendente.

O arquivo supabase/teste-homologacao.sql confere a estrutura sem gravar. O gerador scripts/gerar-estrutura-hml.mjs só prepara uma instalação inicial, já realizada nesta instância. Usa .homologacao/cloud.sql extraído com pg_restore --schema-only --no-owner -n public -n private, com privilégios. A saída local instalar.txt é para revisão em base vazia. Não execute novamente no banco instalado. Não inclui dados, catálogos iniciais ou usuários do piloto.

## Fase 3 — estrutura multiempresa

A migração 20270117 é exclusiva da homologação vazia, com um administrador ativo. Executar uma única vez. O administrador recebe vínculos com o cadastro original e a empresa fictícia B. Ambas usam o plano de teste sem cobrança.

Em Minha empresa, alterne entre os códigos e confira a validade de 7 e 15 dias. A troca descarta edições ainda não salvas e só afeta o painel de parâmetros. O formulário de emitente continua associado ao cadastro original.

Os contadores privados ainda não alimentam documentos. Antes de liberar outras empresas ou usuários, isolar os módulos operacionais, as funções SQL, relatórios e exportações por empresa. O login ainda é global.

Para validar localmente, disponibilize em `.homologacao/base.sql` o esquema sem dados da Fase 2 e execute `node scripts/validar-multiempresa.mjs`. O teste usa PGlite em memória e usuários fictícios.

## Fase 4 — isolamento operacional

Aplicar 20270118 e 20270119 nessa ordem, exclusivamente na homologação inicial da Fase 3. A segunda migração adapta as funções ao esquema auth restrito do Supabase. O papel aqua_operacao não tem login nem permissão de ignorar RLS. As 53 tabelas com escopo_empresa usam a empresa do contexto privado e validam referências compostas. As rotinas de negócio com SECURITY DEFINER devem continuar sob aqua_operacao. Verificar proprietário e políticas após cada alteração.

O contexto operacional está fixado por usuário na EMP-000001. A seleção de parâmetros não muda esse contexto. A administração global de usuários fica em consulta. Antes da liberação para clientes, implantar contexto por sessão, perfis por vínculo, provisionamento de cadastros iniciais e validação com sessões simultâneas. Nunca usar a chave de serviço em consultas comuns. O recebimento de pré-vendas via servidor exige a configuração de serviço já prevista no ERP.

Executar node scripts/validar-isolamento.mjs com a base local da Fase 2. O teste simula as duas empresas em memória, inclusive a restrição do esquema auth. Na homologação, a prova com produtos temporários e filtros de vendas foi executada em transação com rollback.

## Fase 5 — login e perfis por sessão

Aplicar 20270120 somente após as duas migrações da Fase 4 na homologação. As instruções anteriores sobre empresa fixa e gestão em consulta são históricas. A empresa operacional agora é determinada por private.sessoes_empresa, usando os identificadores de usuário e sessão do token autenticado. A tabela contexto_operacional ficou sem uso. Não alternar contexto com scripts da Fase 4.

1. Entrar em /login e escolher o vínculo autorizado. As sessões que já existiam também precisam escolher uma empresa.
2. Conferir o código no topo, o emitente e os parâmetros em Minha empresa. Para testar em paralelo, usar navegadores distintos. As abas do mesmo navegador compartilham o login.
3. Para trocar, usar Trocar ou sair, encerrar a sessão local e fazer novo login. A entrada de vendas preserva o destino venda-mobile quando o piloto está habilitado.
4. Usuários permite alterar o perfil de outro membro ativo não administrador dentro das áreas autorizadas. A alteração vale na empresa selecionada, com registro em private.alteracoes_perfil_empresa. Criação de contas, novos vínculos e gestão dos administradores permanecem fora desse painel.

A tabela global agora se chama contas_usuario. O ERP consulta a visão usuarios com o perfil do vínculo. Consultar a visão ao criar novas rotas. As regras de negócio continuam protegidas no banco. Novas integrações administrativas sem sessão de usuário precisam de uma estratégia própria de autorização por empresa.

Verificação local com node scripts/validar-isolamento.mjs usando a base da Fase 2. O teste intercala duas sessões, altera permissões, confere encerramento e revogação de vínculo e verifica o isolamento de consultas e operações.
