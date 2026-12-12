"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import type { CabecalhoEmpresa } from "@/lib/empresa";

export function CampoRecibo({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === "" || children === false) return null;
  return <div className="sale-receipt-field"><dt>{label}</dt><dd>{children}</dd></div>;
}

export function ReciboImpressao({ title, company, close, children, acoes, modelo = "baixa" }: {
  title: string; company: CabecalhoEmpresa; close: () => void; children: ReactNode;
  acoes?: ReactNode; modelo?: "baixa" | "venda";
}) {
  const [format, setFormat] = useState<"bobina" | "a4">("bobina");

  return createPortal(
    <div className="sale-receipt fixed inset-0 z-50 overflow-y-auto bg-slate-950/40 p-4" data-formato={format} data-modelo={modelo}>
      <section role="dialog" aria-modal="true" aria-label={title}
        className="sale-receipt-sheet mx-auto my-6 w-fit max-w-full rounded-xl bg-white shadow-2xl">
        <div className="flex flex-wrap justify-end gap-2 border-b p-3 print:hidden">
          {acoes}
          <label className="flex items-center gap-2 text-sm">
            Formato
            <select className="input" value={format} onChange={e => setFormat(e.target.value as "bobina" | "a4")}>
              <option value="bobina">Bobina 80 mm</option>
              <option value="a4">A4 / PDF</option>
            </select>
          </label>
          <button onClick={() => window.print()}
            className="btn btn-primary">
            <Printer size={16} /> {format === "a4" ? "Imprimir A4 / salvar PDF" : "Imprimir na Bematech"}
          </button>
          <button onClick={close} aria-label="Fechar recibo" className="btn btn-icon"><X /></button>
        </div>
        <article className="sale-receipt-paper">
          <header className="sale-receipt-header">
            <h2>{company.name}</h2>
            {company.document && <p>CPF/CNPJ: {company.document}</p>}
            {company.address && <p>{company.address}</p>}
            {company.city && <p>{company.city}</p>}
            {company.phone && <p>Fone: {company.phone}</p>}
            {modelo === "venda" && company.email && <p>E-mail: {company.email}</p>}
          </header>
          {children}
        </article>
      </section>
    </div>,
    document.body,
  );
}
