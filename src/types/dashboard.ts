export type DashboardRole = "gerencia" | "financeiro" | "vendas";
export type Period = "hoje" | "semana" | "mes" | "ano";
export type WidgetLayout = { widget_id: string; position: number; visible: boolean; col_span: 1 | 2 | 3 };
export type DashboardLayout = Partial<Record<DashboardRole, WidgetLayout[]>>;
export type ChartPoint = { label: string } & Record<string, string | number>;
export type DashboardRow = { label: string; detail?: string; value?: string; href?: string; action?: string; status?: string };
export type WidgetData =
  | { kind: "kpi"; value: string; detail?: string; href?: string }
  | { kind: "chart"; mode: "cash" | "group" | "donut" | "stack" | "horizontal"; points: ChartPoint[]; series: string[] }
  | { kind: "list"; rows: DashboardRow[]; dark?: boolean };
export type DashboardData = Record<string, WidgetData>;
