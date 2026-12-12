"use client";

import {
  Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { WidgetData } from "@/types/dashboard";

const colors = ["#087f6a", "#478aba", "#d89c45", "#8661a8", "#b66056"];
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const amount = (value: unknown) => currency.format(Number(value));

export function ChartWidget({ widget }: { widget: Extract<WidgetData, { kind: "chart" }> }) {
  const hasValues = widget.points.some(point => widget.series.some(series => Number(point[series])));
  if (!hasValues) return <p className="mt-4 text-sm text-slate-500">Nenhum valor no período selecionado.</p>;
  return (
    <div className="mt-4 h-64 min-w-0">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        {widget.mode === "donut" ? (
          <PieChart>
            <Pie data={widget.points} dataKey={widget.series[0]} nameKey="label" innerRadius="50%" outerRadius="75%">
              {widget.points.map((point, index) => <Cell key={point.label} fill={colors[index % colors.length]} />)}
            </Pie>
            <Tooltip formatter={amount} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
          </PieChart>
        ) : (
          <ComposedChart data={widget.points} layout={widget.mode === "horizontal" ? "vertical" : "horizontal"}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
            {widget.mode === "horizontal" ? <>
              <XAxis type="number" tickFormatter={compact.format} fontSize={11} />
              <YAxis type="category" dataKey="label" fontSize={11} />
            </> : <>
              <XAxis dataKey="label" fontSize={11} minTickGap={15} />
              <YAxis tickFormatter={compact.format} fontSize={11} width={49} />
            </>}
            <Tooltip formatter={amount} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {widget.series.map((series, index) =>
              widget.mode === "cash" && series === "Saldo"
                ? <Line key={series} dataKey={series} stroke="#263851" strokeWidth={2} dot={false} />
                : <Bar key={series} dataKey={series} fill={colors[index % colors.length]} stackId={widget.mode === "stack" ? "sales" : undefined} />,
            )}
          </ComposedChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
