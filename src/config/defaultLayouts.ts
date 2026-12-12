import type { DashboardRole, WidgetLayout } from "@/types/dashboard";

export const titles: Record<string, string> = {
  revenue: "Faturamento do mês", cash: "Saldo em caixa consolidado", feed: "Estoque de ração",
  mortality: "Taxa de mortalidade e perdas", flow: "Fluxo de caixa", alerts: "Alertas críticos da matriz",
  movements: "Últimas movimentações financeiras", orders: "Pedidos de alto valor",
  bank: "Saldo bancário atual", receivable: "A receber hoje", payable: "A pagar hoje", overdue: "Inadimplência total",
  forecast: "Previsto vs. realizado", expenses: "Despesas por categoria", due: "Próximos vencimentos",
  sales: "Vendas fechadas no mês", proposals: "Orçamentos em aberto", ticket: "Ticket médio",
  clients: "Novos produtores e clientes no mês", lines: "Vendas por linha de produto",
  species: "Top espécies vendidas", followup: "Follow-up CRM",
};

export const roleLabels: Record<DashboardRole, string> = {
  gerencia: "Visão Gerencial", financeiro: "Financeiro", vendas: "Vendas",
};

const layout = (items: [string, WidgetLayout["col_span"]][]): WidgetLayout[] =>
  items.map(([widget_id, col_span], position) => ({ widget_id, col_span, position, visible: true }));

export const defaultLayouts: Record<DashboardRole, WidgetLayout[]> = {
  gerencia: layout([["revenue",1],["cash",1],["feed",1],["mortality",1],["flow",3],["alerts",1],["movements",2],["orders",2]]),
  financeiro: layout([["bank",1],["receivable",1],["payable",1],["overdue",1],["forecast",3],["expenses",1],["due",2]]),
  vendas: layout([["sales",1],["proposals",1],["ticket",1],["clients",1],["lines",3],["species",1],["followup",2]]),
};
