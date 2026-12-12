# CRM e Pós-Venda do AquaERP

## 1. Modelagem

O [schema SQL](supabase/migrations/20261216_crm.sql) usa o Supabase e mantém o cadastro existente de clientes, o catálogo e o fluxo de vendas.

```text
clientes_fornecedores 1 ── 0..1 crm_leads
usuarios 1 ── N crm_leads, crm_oportunidades, crm_interacoes, crm_tarefas
crm_leads 1 ── N crm_propriedades, crm_contatos, crm_interacoes,
                  crm_oportunidades, crm_tarefas, crm_pos_venda_ciclos, crm_chamados
crm_propriedades 1 ── N crm_tanques, crm_contatos
crm_funis 1 ── N crm_etapas
crm_etapas 1 ── N crm_oportunidades
crm_oportunidades 1 ── N crm_propostas
crm_propostas 1 ── N crm_proposta_itens
produtos 1 ── N crm_proposta_itens, crm_pos_venda_ciclos
crm_propostas 0..1 ── 0..1 vendas
vendas 1 ── N itens_venda, crm_eventos_pedido, crm_pos_venda_ciclos,
              crm_tarefas, crm_chamados
```

Uma oportunidade pode registrar múltiplas propostas, com conversão de uma única versão. As propostas retêm o preço, os dados fiscais do cliente e os dados logísticos informados no momento da criação. A venda mantém o vínculo com o cliente original. Detalhes de produto e entrega permanecem disponíveis na proposta, e a logística principal segue nas observações do pedido.

O acesso ao CRM segue o acesso a Vendas. Administradores configuram funis e etapas. O Supabase aplica RLS e restringe a edição direta de propostas, eventos e tarefas automáticas.

## 2. Contratos de API

As rotas do AquaERP usam a sessão autenticada. A API PostgREST do Supabase atende as consultas e os cadastros com a mesma sessão e políticas.

| Operação | Recurso e conteúdo |
|---|---|
| Cadastrar ou vincular produtor | `POST /rest/v1/crm_leads` com `nome`, `cliente_id` opcional, `origem`, `responsavel_id` |
| Adicionar ficha técnica | `POST /rest/v1/crm_propriedades` com `lead_id` e campos logísticos. `POST /rest/v1/crm_tanques` com `propriedade_id`, `nome` e `sistema` |
| Registrar contato, interação e tarefa | `POST /rest/v1/crm_contatos`, `/rest/v1/crm_interacoes` e `/rest/v1/crm_tarefas` com `lead_id` |
| Criar oportunidade ou mover etapa | `POST /rest/v1/crm_oportunidades`. `PATCH /rest/v1/crm_oportunidades?id=eq.<uuid>` com `etapa_id` e `motivo_perda` quando exigido |
| Salvar proposta | `POST /rest/v1/rpc/crm_salvar_proposta` |
| Aprovar e converter | `POST /api/crm/propostas/:id/converter-pedido`, sem corpo |
| Registrar evento interno | `POST /api/crm/eventos` |
| Atualizar ciclo ou chamado | `PATCH /rest/v1/crm_pos_venda_ciclos?id=eq.<uuid>` e `PATCH /rest/v1/crm_chamados?id=eq.<uuid>` |

Exemplo de corpo para salvar proposta, com identificadores substituídos pelos registros reais.

```json
{
  "p_oportunidade": "<uuid>",
  "p_propriedade": "<uuid>",
  "p_validade": "2026-12-20",
  "p_pagamento": "a_vista",
  "p_parcelas": 1,
  "p_adquirente": null,
  "p_frete": "fob",
  "p_frete_produto": null,
  "p_observacoes": "Recebimento pela manhã",
  "p_itens": [
    {"produto_id": "<uuid>", "quantidade": 3, "especificacao": "Alevino de 5 cm"}
  ]
}
```

A conversão retorna HTTP 200 com `{"venda_id":"<uuid>"}`. Uma nova chamada para a mesma proposta retorna o mesmo identificador. Divergências de preço, estoque indisponível e demais recusas do banco retornam HTTP 409 com `{"erro":"mensagem"}`. Sem sessão, a rota retorna HTTP 401.

O evento retorna HTTP 204. O registro é único por venda e tipo. Um reenvio com a mesma data preserva o estado. Uma data diferente exige revisão.

```json
{"venda_id":"<uuid>","evento":"entrega.concluida","data":"2026-12-08"}
```

O mesmo contrato recebe `pedido.faturado`. O sistema oferece registro manual pela Central de Pós-Venda. Integrações externas que emitam esses eventos precisam de autenticação própria e ainda não estão conectadas.

## 3. Regras e automações

- A previsão ponderada soma o valor estimado de cada oportunidade aberta multiplicado pela probabilidade da etapa.
- A conversão bloqueia a proposta e a oportunidade em uma transação. O ERP valida os valores aprovados contra as faixas atuais e confirma o pedido com estoque negativo desativado. Divergências desfazem a conversão inteira. Quando o funil tem etapa de ganho, o pedido move a oportunidade para essa etapa.
- O saldo disponível respeita o saldo já alocado aos lotes operacionais. A seleção, reserva e baixa de um lote específico por proposta ficam para uma integração própria, incluindo a devolução ao lote no cancelamento.
- Um frete CIF cobrado do cliente pode usar um item já cadastrado no catálogo. O pedido segue as regras de estoque do item. Frete com natureza própria de serviço e tratamento fiscal específico ainda exige integração.
- A entrega cria ciclos por produto e um acompanhamento de satisfação. Para alevinos, cria tarefas em D+3, D+7 e D+15. O faturamento é registrado como evento, e a data real da entrega determina o início do acompanhamento.
- Recompra de ração usa o consumo diário estimado em kg, calculado pela biomassa multiplicada pela taxa diária dividida por 100. Se não houver biomassa medida, usa quantidade de peixes vezes o peso médio em gramas dividido por 1.000. A data da tarefa é a medição de estoque mais os dias inteiros de autonomia, descontada a antecedência configurada.
- A revisão de granulometria usa a data de pesagem, o peso médio, o ganho diário e o peso-alvo informados. A data prevista é a pesagem mais o número de dias arredondado para cima até atingir o alvo.
- O ciclo de equipamento guarda série, garantia e manutenção. A data de manutenção gera uma tarefa. As tarefas de ração, granulometria e manutenção são atualizadas pela mesma chave quando o prazo muda.
- Os indicadores refletem vendas confirmadas acessíveis e os registros de satisfação. NPS segue a diferença percentual entre promotores e detratores.

## 4. Frontend

```text
src/app/crm/
  page.tsx              Rota autenticada e layout do AquaERP
  crm.tsx               Navegação, visão geral e carregamento de dados
  ficha-produtor.tsx    Cadastro técnico, propriedade, tanque, contato e timeline
  kanban.tsx            Funis, previsão ponderada, movimentação e motivo de perda
  propostas.tsx         Itens, prévia por faixa e aprovação com conversão
  pos-venda.tsx         Entrega, tarefas, ciclos e chamados
  formularios.tsx       Campos e formulários do módulo
  tipos.ts              Tipos e opções do domínio
src/app/api/crm/
  propostas/[id]/converter-pedido/route.ts
  eventos/route.ts
```
