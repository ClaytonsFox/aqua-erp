"use client";

import Link from "next/link";
import type { WidgetData } from "@/types/dashboard";

export function ListWidget({ widget }: { widget: Extract<WidgetData, { kind: "list" }> }) {
  return (
    <ul className={widget.dark ? "mt-2 divide-y divide-white/15" : "mt-2 divide-y divide-slate-100"}>
      {!widget.rows.length && <li className="py-3 text-sm opacity-80">Nenhum registro para exibir.</li>}
      {widget.rows.map((row, index) => (
        <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <div className="min-w-0 flex-1 break-words">
            <div className="font-medium">{row.label}</div>
            {row.detail && <div className="text-xs opacity-80">{row.detail}</div>}
            {row.status && <span className="mt-1 inline-block rounded-full border border-current px-2 py-0.5 text-xs">{row.status}</span>}
          </div>
          <div className="flex flex-col items-end gap-1">
            {row.value && <span className="font-semibold tabular-nums">{row.value}</span>}
            {row.href && <Link href={row.href} className="font-medium underline underline-offset-2">{row.action ?? "Abrir"}</Link>}
          </div>
        </li>
      ))}
    </ul>
  );
}
