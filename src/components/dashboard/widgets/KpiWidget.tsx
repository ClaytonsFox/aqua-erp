"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { WidgetData } from "@/types/dashboard";

export function KpiWidget({ widget }: { widget: Extract<WidgetData, { kind: "kpi" }> }) {
  return (
    <div className="mt-3">
      <div className="break-words text-2xl font-bold tabular-nums">{widget.value}</div>
      {widget.detail && <p className="mt-1 text-sm text-slate-600">{widget.detail}</p>}
      {widget.href && <Link href={widget.href} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-[#087f6a]">Abrir módulo <ArrowUpRight size={14} /></Link>}
    </div>
  );
}
