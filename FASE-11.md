# AquaERP 1.0 — diagnóstico de 13/12/2026

**Parecer — continuar em homologação.** Os resultados autorizam novos ensaios com dados fictícios. A liberação comercial ainda depende das validações abaixo. A revisão não modificou o piloto ou a produção.

## Evidências por fase

| Fase | Evidência | Limite da conclusão |
| --- | --- | --- |
| 1 e 2 · Separação e estrutura | Duas bases PGlite independentes reproduziram a estrutura inicial com 55 tabelas, 123 políticas, 36 gatilhos e 113 funções em cada uma. O servidor web consultado usou a porta 3101. | Contagens da base inicial, anteriores às migrações SaaS. A base local de testes é externa ao Git. |
| 3 e 4 · Dados e operações | Os testes com empresas no mesmo banco verificaram numeração, filtros de relatórios, estoque, vendas e contas financeiras, inclusive após a carga. | Dados sintéticos em ambiente isolado. |
| 5 · Sessões | O teste simulou seleção, encerramento, troca de sessão e vínculo desativado. | Repetir com vendedores e caixas diferentes autenticados pelo Supabase. |
| 6 · Administração SaaS | Cadastro, limites, bloqueios e assinatura simulados. Corrigida a criação de empresas sem a categoria obrigatória de compra e sem plano da DRE. | Os nomes e as classificações padrão reproduzem o modelo do ERP e precisam de revisão pela empresa antes do uso real. |
| 7 · Configurações | Testes de desconto, inadimplência, saldo negativo e edição concorrente. | Não houve impressão física. |
| 8 · Permissões | Criação e atribuição de perfis, bloqueios de confirmação e exclusão e separação entre empresas. | As operações integradas foram testadas com administrador. Alguns botões ainda aparecem antes da recusa do banco. |
| 9 · Auditoria | Filtros, paginação, alterações, acesso e ocultação de valores em campos selecionados. | Não abrange todos os eventos de login e tentativas negadas. |
| 10 · Continuidade | Arquivo criptografado, senha inválida, restauração local, isolamento e retenção. Após os ajustes, o painel confirmou a restauração temporária de 170 registros da EMP-000001. | A rotina está configurada para 03h de Brasília. A execução inicial foi manual. O ensaio não substitui uma recuperação integral do serviço. |

## Correções e conferência funcional

Aplicadas na homologação, em ordem, as migrações 20270126_categoria_inicial.sql e 20270127_plano_inicial.sql. Empresas com plano preenchido conservam o plano existente. A categoria de revenda é inserida quando o código está ausente. A validação de contas analíticas agora considera a empresa do registro durante a criação. O Supabase retornou duas empresas com a categoria ativa e 88 contas ao todo. O navegador confirmou a categoria ativa e o plano no cadastro da empresa A. Nos testes, uma nova empresa recebeu 44 contas e cinco classificações de produto. O modelo prevê sete centros de custo.

O ESLint passou a aceitar apenas as cinco dependências CommonJS utilizadas pelo serviço de expedição nesse arquivo específico. O serviço não foi iniciado.

### Transações no banco descartável

- AquaERP Vendas enviou a mesma chave duas vezes pela função de pedidos. O teste obteve o mesmo pedido e repetiu a conversão no caixa. Houve uma saída de estoque e uma baixa Pix de R$ 10,00. Antes da conciliação, o saldo bancário conciliado permaneceu em zero.
- A venda de R$ 10,00 no cartão em três parcelas gerou R$ 0,30 de taxa e R$ 9,70 líquidos. A repetição da baixa foi recusada. A segunda importação do mesmo crédito adicionou zero movimentos. A conciliação, o estorno e a reconciliação levaram o saldo conciliado a R$ 9,70, zero e R$ 9,70. As baixas efetivas somaram R$ 19,70 com o Pix. A DRE registrou R$ 20,00 de receita e uma taxa de R$ 0,30.
- Compra com R$ 100,00 de mercadoria, R$ 12,00 de frete, R$ 3,00 de despesas, R$ 1,00 de seguro e R$ 6,00 de desconto. As dez unidades entraram com custo médio de R$ 11,00. Os boletos foram de R$ 40,00, R$ 40,00 e R$ 30,00 em 7, 15 e 21 dias. A soma divergente e a repetição da compra foram recusadas.

## Desempenho observado

Última execução local com o plano instalado, sem usuários concorrentes. Inserção de mil títulos em 4.445 ms, primeira página de auditoria em 16 ms, cópia de 3.421 registros em 1.092 ms e restauração temporária em 905 ms. A cópia lógica ocupou 3.042.379 bytes antes da criptografia. São amostras individuais em PGlite.

Na aplicação conectada à homologação, a navegação até a leitura da tela levou aproximadamente 4,0 s em Vendas, 2,8 s no Financeiro e 2,6 s no painel. Compras variou de 15,7 s na primeira abertura a 2,2 s na repetição. Os tempos incluem navegador, automação e rede. A causa da variação não foi isolada.

## Critérios para liberação

1. **Vendas e expedição.** Habilitar um ambiente móvel de teste separado, com participantes por empresa. Usar vendedor e caixa distintos. Repetir envio, conversão, cancelamento, expedição e impressão, inclusive após perda de conexão. A interface móvel estava desabilitada na homologação e o serviço de impressão ficou desligado.
2. **Continuidade.** Confirmar o primeiro disparo agendado, configurar cópia externa automática com alerta de falha e ensaiar recuperação de uma instância limpa, incluindo autenticação, vínculos e arquivos. Medir tempo de retorno e perda máxima de dados. Hoje a exportação externa é manual.
3. **Volume e permissões.** Validar concorrência, cobertura das listas e totais acima do limite de resposta da API. Há consultas de clientes, produtos e histórico sem paginação explícita em src/app/vendas/page.tsx. Conferir cada modelo de perfil com operações integradas e ajustar a visibilidade das ações.
4. **Publicação.** Preparar e testar a configuração específica de produção, migração e reversão em cópia independente. As rotas SaaS e migrações atuais possuem proteções específicas da homologação. Não executar os scripts de homologação no piloto. Validar cadastros, saldos de abertura e DRE com o responsável da empresa.

## Reprodução local

Usar a base estrutural da fase 2 em .homologacao/base.sql, sem dados reais. Em PowerShell 7, na raiz do projeto, executar os comandos abaixo. Os testes integrados usam bancos descartáveis.

```powershell
node scripts/homologacao.mjs
npm.cmd run lint
node_modules/.bin/tsc.cmd --noEmit
node --check scripts/expedicao-servico-local.cjs
$env:AQUA_ENSAIO_VOLUME="1"
node --test scripts/*.test.mjs scripts/validar-isolamento.mjs scripts/validar-multiempresa.mjs
```

Resultado final de nove testes aprovados, sem falhas. Análise estática, tipos e verificação de sintaxe concluídos. A expansão dos cenários integra o teste de isolamento, sem inflar a contagem da suíte.
