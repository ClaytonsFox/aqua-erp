# Homologação local do AquaERP

Consulte o [diagnóstico da Fase 11](FASE-11.md) para o estado atual, critérios de liberação e testes. As etapas abaixo documentam a evolução do ambiente.

## Fases 1 e 2 — preparação e comparação estrutural

Use uma cópia independente, sem arquivos de ambiente do piloto. Não inicie o serviço de expedição. A página local serve apenas o relatório e não inicializa o Next.js nem faz chamadas ao Supabase.

1. Instale as dependências com `npm ci --ignore-scripts`.
2. No PowerShell 7 execute `./scripts/preparar-homologacao.ps1 -Arquivo <caminho-do-dump> -PgRestore <caminho-do-pg_restore>` com uma cópia de segurança confiável do piloto e o arquivo SHA-256 ao lado. Apenas os esquemas public e private são extraídos, sem proprietários, permissões ou dados. Mantenha o SQL local fora do Git.
3. Execute `npm run homologacao` e abra http://127.0.0.1:3100. Encerre com Ctrl+C. Para repetir somente os testes use `node scripts/homologacao.mjs`.

Cada execução usa duas instâncias temporárias independentes do PostgreSQL via PGlite. A identidade do Supabase é simulada com uma tabela vazia e função que retorna nulo. O teste confere as quantidades de objetos da revisão 899e4a3 e o cadastro fictício isolado de cada base. Ajuste as contagens ao aprovar alterações de estrutura. As bases são descartadas ao final.

O relatório não comprova isolamento multiempresa em um banco compartilhado, autenticação, permissões efetivas, disponibilidade de integrações ou operação de ponta a ponta. Para homologação no Supabase, criar um projeto independente com permissões, autenticação e dados sintéticos próprios. Não usar o SQL de teste como implantação na nuvem.

## Aplicação local conectada à homologação Supabase

Na pasta independente use .env.local com NEXT_PUBLIC_AQUA_AMBIENTE=homologacao e as variáveis NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY do projeto AquaERP-Homologacao. A validação do Next verifica o endereço quando o marcador está ativo. Não use credenciais de produção. Mantenha desativados o dump global do piloto, a expedição física e a chave administrativa. A fase 10 habilita cópias por empresa.

Use npm run dev:hml para desenvolver na porta 3101 quando livre. O painel estrutural temporário continua separado na porta 3100. A autenticação exige um usuário exclusivo de teste autorizado. A ativação administrativa desta instância já foi realizada.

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

## Fase 6 — Administração SaaS

Executar 20270121 somente após a Fase 5 na homologação. A migração exige um único administrador global ativo e registra essa conta em private.gestores_saas. O acesso depende da conta, da sessão válida do Supabase e dessa lista privada. O administrador de uma empresa não recebe gestão SaaS automaticamente. A lista de gestores não pode ser editada pelo painel.

Acesse /saas ou use Trocar ou sair e Administração SaaS. O painel fica disponível ao gestor mesmo sem empresa selecionada. A versão exclusiva do app de vendas não expõe a página.

1. Crie um plano ou use o plano de teste. Mensalidades são informativas e não geram lançamentos. Planos fora do catálogo preservam as assinaturas atuais. O limite conta vínculos ativos, inclusive quando a conta global estiver temporariamente bloqueada.
2. Crie a empresa, selecione o plano e defina a vigência. O último dia é inclusivo no horário de Brasília. Empresa, cadastro do emitente, parâmetros e assinatura são criados na mesma transação, sem novos vínculos automáticos.
3. Para uma pessoa nova, use Solicitar uma conta de teste na tela de login. A solicitação depende de cadastro por e-mail habilitado no Supabase. Verifique se o provedor exige confirmação de e-mail antes de admitir pessoas externas. Não habilite a chave administrativa no ERP.
4. Em Contas, verifique a identidade, ative a conta e defina o perfil máximo. Em Vínculos, defina o perfil em cada empresa. Bloqueio global afeta todas as empresas. Suspensão da assinatura, bloqueio da empresa ou do vínculo impedem novas consultas e gravações naquele escopo. Dados já exibidos podem permanecer na tela até atualizar.
5. O histórico exibe as últimas 30 alterações. A auditoria privada mantém o estado anterior e posterior. A revisão do painel impede que uma tela antiga sobrescreva alterações feitas em outra sessão.

Execute node scripts/validar-isolamento.mjs para testar localmente empresas, assinaturas, limites, proteção do gestor e o fluxo de ativação com autenticação simulada. O teste usa a base sem dados da Fase 2.

## Fase 7 — Configurações por empresa

Em homologação, o administrador acessa /configuracoes e confere o código da empresa antes de salvar. Reabra Vendas e o painel após modificar os parâmetros. A validade sugerida se aplica aos novos orçamentos. O teto de desconto manual por item mantém a exigência de administrador. O bloqueio por atraso na confirmação ignora repasses de adquirentes. A opção de saldo negativo permite a autorização explícita. O painel usa a antecedência de vencimentos e a preferência de alerta de estoque.

A impressão tem formato inicial independente para vendas e baixas, logo PNG ou JPEG, cor e rodapé. A seleção física da impressora continua no navegador.

Aplicar 20270122_configuracoes_empresa.sql uma vez após a fase 6 em homologação. Validar com node --test scripts/validar-isolamento.mjs e comparar os parâmetros de duas empresas. Edições simultâneas exigem recarregar se a revisão mudou. O histórico fica em private.historico_configuracoes.

## Fase 8 — Perfis personalizados

Na homologação, aplicar 20270123_perfis_empresa.sql após a fase 7. Em Usuários, administradores criam e editam perfis locais e os atribuem a membros ativos não administradores. A base de leitura é fixa por perfil. Atribuir um perfil padrão retira as restrições personalizadas. O teto da conta e as regras anteriores continuam valendo. Perfis vinculados não podem ser removidos. Alterações ficam em private.eventos_perfis.

As permissões de escrita são cumulativas. A gravação direta ou por função exige as operações das tabelas envolvidas, podendo incluir exclusões ao substituir itens e títulos ao dar baixa. Efeitos internos disparados por gatilhos acompanham a operação inicial. As telas operacionais ainda podem mostrar ações que o banco vai recusar. A matriz não cobre configurações administrativas nem preferências pessoais.

Validar com node --test scripts/validar-isolamento.mjs. Conferir a página /usuarios em duas empresas e testar os fluxos integrados de cada função antes de liberar em produção.

## Fase 9 — Central de Auditoria

Aplicar 20270124_central_auditoria.sql uma vez, em homologação, após a fase 8. A página /auditoria exige administrador na empresa ativa. O banco determina a empresa pela sessão. O período inclui os dois dias informados, no fuso America/Sao_Paulo. A paginação usa instante e identificador, com 25 registros por página.

A trilha privada registra inclusões, alterações e exclusões concluídas em 47 tabelas. Eventos de uma mesma transação podem abranger vários registros. Os valores são limitados a uma lista de campos operacionais. Para outros campos registra-se a alteração sem o conteúdo. Os dados históricos disponíveis são importados uma vez do financeiro, configurações e perfis. Para eventos antigos sem nome gravado, a central usa o nome atual quando disponível. A tela não registra tentativas recusadas, consultas ou autenticações.

Executar node --test scripts/validar-isolamento.mjs antes da publicação. Conferir o crescimento da trilha e definir retenção e arquivamento antes da produção.

## Fase 10 — Continuidade por empresa

Aplicar 20270125_continuidade_empresa.sql após a fase 9 somente na homologação. O primeiro processamento ocorre na instalação. O trabalho aqua-hml-diaria do pg_cron usa 06h UTC (03h em Brasília). Se o agendador não estiver disponível, a tela informa a ausência de agendamento. Conferir a data da última tentativa em /seguranca. Uma nova execução no mesmo dia preserva a primeira cópia diária. A retenção por empresa é de 14 diárias e 5 manuais, com intervalo de cinco minutos entre manuais. Verificar consumo de espaço e duração antes de ampliar a base.

O arquivo lógico cobre 59 tabelas operacionais da empresa, incluindo configurações, vínculos por ID, perfis, sequências e trilha. Não inclui usuários globais, senhas, sessões, planos SaaS, arquivos externos, funções ou infraestrutura. A cópia automática permanece no banco. Exportar regularmente um arquivo .aqua para armazenamento independente e manter a senha separada. O arquivo usa AES-256-GCM com senha derivada por PBKDF2-SHA256 e 600 mil iterações. A senha fica no cliente. A perda da senha inviabiliza a abertura do arquivo.

### Ensaios e recuperação

1. Em Segurança e Backups, localizar a empresa e a data da cópia. Testar restauração verifica SHA-256 e recompõe as tabelas temporárias com os tipos, índices e restrições de verificação atuais. As tabelas somem ao fim da transação. Esse teste não valida as chaves estrangeiras nem simula o uso inteiro do ERP.
2. Para recuperar o arquivo offline, usar PowerShell 7, Node e as dependências do projeto, incluindo PGlite. Executar na raiz do projeto, indicando um diretório novo em volume protegido fora do repositório.

    ./scripts/recuperar-empresa.ps1 -Arquivo "D:\Cofre\copia.aqua" -Destino "D:\Recuperacao\empresa-ensaio"

3. Informar a senha quando solicitada. O resultado é um banco PGlite independente, em texto claro no disco. Conferir public.manifesto, totais, estoque, títulos, saldos e numeração antes de qualquer transferência. Os tipos específicos da aplicação são representados em texto ou JSON, com a definição original no manifesto. Uma falha pode deixar o diretório reservado. Usar outro diretório na nova tentativa.
4. O processo não substitui o banco ativo. Para retorno à operação, preservar a base atual, preparar um ambiente limpo com as migrações compatíveis, conciliar identidades, vínculos e referências e homologar a reimportação antes da troca. Não importar movimentos diretamente no ERP ativo, pois gatilhos podem repetir baixas e movimentações.

Validar com node --test scripts/validar-isolamento.mjs. Antes de produção, dimensionar a retenção e implantar armazenamento automático externo com monitoramento independente.

## Fase 12 — Vendas, caixa e expedição

Aplicar supabase/migrations/20270128_atendimento_sessao.sql após a Fase 11 apenas na homologação. O piloto inclui o administrador ativo da EMP-000001. O caixa mantém a própria sessão e responde pela baixa e pela operação auditada. A venda preserva o vendedor de origem.

Em 13/12/2026, o teste isolado em scripts/validar-isolamento.mjs simulou sessões distintas, reenvio, recebimento Pix de R$ 10,00, estoque, fila e auditoria. Na aplicação local, a sessão administrativa abriu /venda-mobile, /financeiro/pre-vendas e /estoque/expedicao. O operador confirmou a legibilidade da única via de teste nº 33 enviada manualmente à Brother HL-5250DN USB.

Para validar a operação contínua, usar contas distintas de teste e uma estação cadastrada na empresa. Conferir a fila antes de iniciar scripts/iniciar-expedicao-local.ps1 com -EmpresaHml EMP-000001 e a impressora escolhida. O serviço automático ficou desligado. Validar o envio pelo celular em endereço de homologação acessível ao aparelho, o recebimento no caixa e a liberação na estação. Conferir uma única baixa financeira e de estoque e os responsáveis na auditoria.

## Fase 13 — Ensaio operacional

Para reproduzir as prévias no PowerShell 7, executar na raiz da homologação com a estrutura de teste já preparada.

```powershell
$env:AQUA_FILA_TESTE='1'
node --test scripts/validar-isolamento.mjs
if ($LASTEXITCODE) { throw 'Teste interrompido' }
./scripts/validar-previas-expedicao.ps1 -Impressora 'Brother HL-5250DN series'
```

Os arquivos separar13.png e liberar13.png em .homologacao usam dados fictícios. A geração local não consome a fila remota. Para validar o funcionamento físico, confirmar a empresa, a estação autorizada e a fila antes do envio. Usar apenas contas de teste. Duas sessões da mesma conta não comprovam segregação de funções.

### Estação com duas Bematech

Após aplicar 20270129_impressao_setores.sql na homologação, usar Configurações → Impressoras na EMP-000001 com a conta administrativa do piloto. A migração habilita os administradores ativos já participantes da empresa de teste e revoga a retirada pela função antiga de fila única. O script iniciar-expedicao-local.ps1 da Fase 12 fica substituído pelo painel nessa instalação.

No Windows, iniciar o servidor da homologação na raiz do projeto com PowerShell 7 e os dois drivers instalados. Após a compilação, definir $env:AQUA_PWSH=(Get-Command pwsh.exe).Source e executar node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3101. Abrir http://127.0.0.1:3101/configuracoes#impressoras. A estação usa a sessão administrativa atual e o spooler do computador servidor.

- Bematech MP-4200 HS Expedicao recebe separação, revisão e cancelamento.
- Bematech MP-4200 HS Caixa recebe a liberação com o comprovante não fiscal.
- O botão de teste imprime uma via fictícia sem consumir a fila. As preferências de destino e quantidade de vias são locais por navegador e empresa. A quantidade física de cópias depende do driver.
- Manter uma aba ativa no computador, sem suspensão. Cada setor consulta a fila a cada cinco segundos. Ao fechar ou recarregar, reativar os dois setores. Pausar não cancela trabalhos já enviados.
- A fila preserva a instrução original de cada etapa. Mesmo após o pagamento, a ordem de separação pode estar pendente. Somente a via do Caixa libera a entrega.
- Em caso de falha, conferir o papel e o spooler antes de resolver a tentativa em Expedição de pré-vendas. O registro de envio comprova que o Windows aceitou a via. A confirmação física cabe ao operador.
