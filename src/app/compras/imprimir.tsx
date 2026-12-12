"use client";

export function Imprimir() {
  return <button type="button" className="btn print:hidden" onClick={()=>window.print()}>Imprimir / PDF</button>;
}
