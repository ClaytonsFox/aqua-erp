# AquaERP — Contexto de Continuidade

## Objetivo

ERP web para produção de alevinos e engorda de tilápias. A aplicação usa Next.js, React, Tailwind CSS e Supabase. O banco será compartilhado futuramente com um aplicativo móvel para biometria, mortalidade e manejo de tanques.

## Repositório e execução

- Pasta local principal: `C:\Projetos\meu-erp`
- Repositório GitHub: `https://github.com/ClaytonsFox/aqua-erp.git`
- Desenvolvimento local: `npm.cmd run dev`
- URL local: `http://localhost:3000`
- Verificação: `npm.cmd run lint`
- Compilação: `npm.cmd run build`

Nunca enviar o arquivo `.env.local` ao GitHub. Em cada computador ele precisa ser criado manualmente com:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
```

## Tecnologias instaladas

- Next.js 16, React 19 e TypeScript
- Tailwind CSS
- Supabase SSR e Supabase JS
- Lucide React
- Papa Parse para CSV
- ofx-js para OFX

## Módulos implementados

### Autenticação e usuários

- Login com Supabase Auth.
- Perfis na tabela `usuarios`.
- Níveis `administrador` e `operador`.
- Apenas administrador cria usuários.

### Clientes e fornecedores

- Rota: `/cadastros`.
- Cadastro de cliente, fornecedor ou ambos.
- CPF/CNPJ com máscara e índice único normalizado.
- CEP com ViaCEP.
- Busca, filtros, edição e ativação/inativação.

### Produtos e estoque

- Rota: `/estoque`.
- Produtos, categorias, unidades, preço de custo/venda, estoque mínimo e saldo atual.
- Entrada e saída manual de estoque.
- Trigger do Supabase atualiza saldo e impede saída manual negativa.
- Histórico por produto e alertas de mínimo.

### Vendas

- Rota: `/vendas`.
- Orçamento, pedido confirmado e cancelamento.
- Itens, desconto, total em tempo real, alerta de falta de saldo e recibo imprimível.
- Venda confirmada baixa estoque e gera títulos a receber.
- Cancelamento estorna estoque e cancela títulos financeiros pendentes.

### Financeiro básico

- Rota: `/financeiro`.
- Cards mensais de receber, pagar, saldo previsto e vencidos.
- Criação de contas a pagar e baixa de títulos.
- Títulos de vendas aparecem como contas a receber.

## Migrações SQL

As migrações devem ser executadas no Supabase SQL Editor, uma única vez, nesta ordem:

1. `supabase/schema.sql`
2. `supabase/migrations/20261202_clientes_fornecedores.sql`
3. `supabase/migrations/20261202_produtos_estoque.sql`
4. `supabase/migrations/20261202_vendas_integradas.sql`
5. `supabase/migrations/20261202_financeiro.sql`
6. `supabase/migrations/20261203_conciliacao_financeira.sql`

Antes de executar uma migração, conferir no Supabase se ela ainda não foi aplicada. Não executar `schema.sql` novamente em banco já criado.

## Arquivos relevantes

- `src/lib/supabase/client.ts` — cliente Supabase para componentes do navegador.
- `src/lib/supabase/server.ts` — cliente Supabase para Server Components.
- `src/lib/bankParser.ts` — parser inicial OFX/CSV para Banco do Brasil e Stone.
- `src/app/cadastros/` — clientes e fornecedores.
- `src/app/estoque/` — produtos e controle de estoque.
- `src/app/vendas/` — vendas e recibo.
- `src/app/financeiro/` — contas a pagar/receber.

## Trabalho pendente prioritário

### Importação e conciliação bancária

O parser inicial existe em `src/lib/bankParser.ts`, mas ainda faltam:

- Tela de upload e pré-visualização de OFX/CSV.
- Persistência nas tabelas `extratos_importados` e `extratos_linhas`.
- Verificação de duplicidade por `FITID` (OFX) ou hash SHA-256 (CSV).
- Tela de conciliação automática/manual.
- Match por direção, valor, tolerância e janela de data.
- Criação de lançamento rápido para tarifas, IOF e itens não previstos.
- Atualização do saldo da conta financeira após conciliação.

### Cartões e adquirentes

Ainda falta integrar as tabelas `contas_financeiras` e `adquirentes_cartoes` às vendas.

Regra acordada:

- Cartão parcelado sem antecipação gera uma parcela por mês-calendário, preservando o dia da venda.
- Exemplo: venda em 02/12/2026 em 2x gera recebimentos em 02/01/2027 e 02/02/2027.
- Antecipação gera um recebimento único, normalmente D+1, pelo valor líquido.
- O financeiro deve guardar valor bruto, taxa e valor líquido.
- Não usar intervalos fixos de 30 dias para parcelas de cartão.

## Regras financeiras importantes

- Extratos usam `ENTRADA` ou `SAIDA`; o valor é sempre positivo.
- OFX: confiar no sinal de `TRNAMT`, não em `TRNTYPE` quando houver conflito.
- CSV: tratar formatos brasileiro e americano; saída prevalece se o valor for negativo ou a direção indicar débito/saída.
- Banco do Brasil: ignorar linhas de saldo/resumo e datas inválidas.
- Stone: preferir valor líquido; tarifas e taxas são saída.
- Não armazenar chaves, senhas ou arquivos reais de extrato neste repositório.

## Fluxo Git em outro computador

Antes de trabalhar:

```powershell
git pull
```

Após concluir uma etapa:

```powershell
git add .
git commit -m "Descrição da alteração"
git push
```
