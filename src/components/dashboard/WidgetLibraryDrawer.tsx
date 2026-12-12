"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { titles } from "@/config/defaultLayouts";
import type { WidgetLayout } from "@/types/dashboard";

export function WidgetLibraryDrawer({ items, onToggle, onClose }: {
  items: WidgetLayout[];
  onToggle: (id: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="dashboard-library" className="fixed inset-y-0 right-0 left-auto m-0 h-full max-h-none w-full max-w-md bg-white p-6 text-slate-900 shadow-xl backdrop:bg-black/40">
      <header className="flex items-center justify-between gap-3">
        <h2 id="dashboard-library" className="text-xl font-semibold">Biblioteca de widgets</h2>
        <button type="button" className="btn" aria-label="Fechar biblioteca" onClick={() => dialog.current?.close()}><X size={18} /></button>
      </header>
      <ul className="mt-4 divide-y divide-slate-100">
        {items.map(item => <li key={item.widget_id}>
          <label className="flex cursor-pointer items-center justify-between gap-3 py-3">
            {titles[item.widget_id]}
            <input type="checkbox" checked={item.visible} onChange={() => onToggle(item.widget_id)} className="size-5 accent-[#087f6a]" />
          </label>
        </li>)}
      </ul>
    </dialog>
  );
}
