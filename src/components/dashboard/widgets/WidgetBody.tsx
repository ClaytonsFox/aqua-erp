"use client";

import { ChartWidget } from "./ChartWidget";
import { KpiWidget } from "./KpiWidget";
import { ListWidget } from "./ListWidget";
import type { WidgetData } from "@/types/dashboard";

export function WidgetBody({ widget }: { widget?: WidgetData }) {
  if (!widget) return <p className="mt-3 text-sm text-slate-500">Dados indisponíveis.</p>;
  if (widget.kind === "kpi") return <KpiWidget widget={widget} />;
  if (widget.kind === "list") return <ListWidget widget={widget} />;
  return <ChartWidget widget={widget} />;
}
