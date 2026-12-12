"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, EyeOff, GripVertical, Plus, Settings2 } from "lucide-react";
import { defaultLayouts, roleLabels, titles } from "@/config/defaultLayouts";
import { useDashboardLayout } from "@/hooks/useDashboardLayout";
import { WidgetLibraryDrawer } from "@/components/dashboard/WidgetLibraryDrawer";
import { WidgetBody } from "@/components/dashboard/widgets/WidgetBody";
import type { DashboardData, DashboardRole, Period, WidgetData, WidgetLayout } from "@/types/dashboard";

const periodLabels: Record<Period, string> = { hoje: "Hoje", semana: "7 dias", mes: "Este mês", ano: "Este ano" };
const spans = { 1: "", 2: "md:col-span-2", 3: "md:col-span-2 lg:col-span-3" };

function Card({ item, widget, editing, onHide }: {
  item: WidgetLayout; widget?: WidgetData; editing: boolean; onHide: () => void;
}) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } =
    useSortable({ id: item.widget_id, disabled: !editing });
  const dark = widget?.kind === "list" && widget.dark;
  const title = titles[item.widget_id];
  return (
    <article ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`min-w-0 rounded-2xl border p-4 shadow-sm ${spans[item.col_span]} ${dark ? "border-[#06372C] bg-[#06372C] text-white" : "border-slate-200 bg-white"} ${isDragging ? "relative z-10 opacity-90 shadow-xl" : ""}`}>
      <header className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {editing && <div className="flex shrink-0 gap-1">
          <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
            className="cursor-grab touch-none rounded p-1 hover:bg-black/10" aria-label={"Mover " + title}><GripVertical size={17} /></button>
          <button type="button" className="rounded p-1 hover:bg-black/10" onClick={onHide} aria-label={"Ocultar " + title}><EyeOff size={17} /></button>
        </div>}
      </header>
      <WidgetBody widget={widget} />
    </article>
  );
}

export function Dashboard({ userId, name, today, empresa, roles, period, data, errors, actions }: {
  userId: string; name: string; today: string; empresa: string; roles: DashboardRole[]; period: Period;
  data: DashboardData; errors: string[]; actions: { href: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<DashboardRole | undefined>(roles[0]);
  const [editing, setEditing] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [notice, setNotice] = useState("");
  const role = selected && roles.includes(selected) ? selected : roles[0];
  const layout = useDashboardLayout(userId, roles[0] ?? "financeiro");
  const items = role ? (editing ? layout.draft[role] : layout.saved[role]) ?? defaultLayouts[role] : [];
  const visible = items.filter(item => item.visible);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  return (
    <main className="min-w-0 flex-1 bg-slate-50 p-4 sm:p-6 xl:p-8">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Bom trabalho, {name}!</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>{today}</span><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900">{empresa}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {role && <select aria-label="Período" className="input w-auto" value={period} disabled={pending}
            onChange={event => { const value = event.target.value; startTransition(() => router.replace("/dashboard?periodo=" + value, { scroll: false })); }}>
            {Object.entries(periodLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>}
          {role && !editing && <button className="btn" disabled={layout.loading || !layout.canSave}
            onClick={() => { setNotice(""); setEditing(true); }}><Settings2 size={17} /> Personalizar tela</button>}
          {actions.length > 0 && <details className="relative z-20">
            <summary className="btn btn-primary cursor-pointer list-none"><Plus size={17} /> Novo lançamento <ChevronDown size={16} /></summary>
            <ul className="absolute right-0 mt-1 w-60 rounded-xl border bg-white p-2 shadow-lg">
              {actions.map(action => <li key={action.href}><Link href={action.href} className="block rounded-lg p-2 text-sm hover:bg-slate-100">{action.label}</Link></li>)}
            </ul>
          </details>}
        </div>
      </header>
      {roles.length > 1 && <nav aria-label="Visões do dashboard" className="mb-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {roles.map(view => <button type="button" key={view} aria-pressed={view === role} disabled={layout.saving}
          onClick={() => setSelected(view)} className={view === role ? "btn btn-primary" : "btn"}>{roleLabels[view]}</button>)}
      </nav>}
      {role && roles.length === 1 && <h2 className="mb-4 text-lg font-semibold">{roleLabels[role]}</h2>}
      {editing && <div className="mb-4 flex flex-wrap gap-2">
        <button className="btn" disabled={layout.saving} onClick={() => setDrawer(true)}><Plus size={17} /> Adicionar widget</button>
        <button className="btn" disabled={layout.saving} onClick={() => { layout.reset(); setEditing(false); }}>Cancelar</button>
        <button className="btn btn-primary" disabled={layout.saving} onClick={async () => {
          if (await layout.save()) { setEditing(false); setNotice("Layout salvo."); }
        }}>{layout.saving ? "Salvando…" : "Salvar layout"}</button>
      </div>}
      {notice && <p role="status" className="mb-3 text-sm text-emerald-800">{notice}</p>}
      {layout.error && role && <p role="alert" className="mb-3 text-sm text-amber-800">{layout.error}</p>}
      {errors.length > 0 && <p role="alert" className="mb-3 text-sm text-red-700">Falha ao carregar dados de {errors.join(", ")}.</p>}
      {pending && <p role="status" className="mb-3 text-sm text-slate-600">Atualizando período…</p>}
      {role ? <DndContext id="dashboard-widgets" sensors={sensors} collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => { if (editing && !layout.saving && over) layout.reorder(role, String(active.id), String(over.id)); }}>
        <SortableContext items={visible.map(item => item.widget_id)} strategy={rectSortingStrategy}>
          <section className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            {visible.map(item => <Card key={item.widget_id} item={item} widget={data[item.widget_id]}
              editing={editing && !layout.saving} onHide={() => layout.toggle(role, item.widget_id)} />)}
          </section>
        </SortableContext>
        {visible.length === 0 && <p className="rounded-xl border bg-white p-4 text-sm text-slate-600">Todos os widgets desta visão estão ocultos.</p>}
      </DndContext> : <p className="rounded-xl border bg-white p-4 text-sm text-slate-600">Abra uma das áreas disponíveis no menu para começar.</p>}
      {role && drawer && <WidgetLibraryDrawer items={items} onToggle={id => layout.toggle(role, id)} onClose={() => setDrawer(false)} />}
    </main>
  );
}
