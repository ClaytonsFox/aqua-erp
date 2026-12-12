"use client";

import Link from "next/link";
import type { CabecalhoEmpresa } from "@/lib/empresa";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";
import { criarRelatorio, gerarCsv, nomes, type Agrupamento, type Dados, type Filtros, type Relatorio } from "./dados";

type Account = { id: string; nome: string };
const button = "btn";
const options = Object.entries(nomes).filter(([key])=>key!=="dre") as [Relatorio, string][];

export function Relatorios({ accounts, company }: { accounts: Account[]; company: CabecalhoEmpresa }) {
  const [filters, setFilters] = useState<Filtros>(() => {
    const today = hojeFinanceiro();
    return { inicio: `${today.slice(0, 7)}-01`, fim: today, conta: "" };
  });
  const [report, setReport] = useState<Relatorio>("caixa");
  const [monthly, setMonthly] = useState(false);
  const [group, setGroup] = useState<Agrupamento>("categoria");
  const [result, setResult] = useState<{ data: Dados; filters: Filtros }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isCurrent = result && result.filters.inicio === filters.inicio
    && result.filters.fim === filters.fim && result.filters.conta === filters.conta;
  const sections = isCurrent ? criarRelatorio(report, result.data, result.filters, monthly, group) : undefined;
  const accountName = accounts.find(item => item.id === filters.conta)?.nome ?? "Todas as contas";
  const range = `${dataBr(filters.inicio)} a ${dataBr(filters.fim)}`;

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const client = createClient();
      const params = {
        p_inicio: filters.inicio, p_fim: filters.fim, p_conta: filters.conta || null,
      };
      const { data, error } = await client.rpc("dados_relatorios_financeiros", params);
      if (error) {
        setError(error.message);
        return;
      }
      setResult({ data, filters });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível gerar o relatório.");
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!sections) return;
    const content = gerarCsv(company.name, nomes[report], range, accountName, sections);
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aquaerp-${report}-${filters.inicio}-${filters.fim}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="text-3xl font-bold">Relatórios financeiros</h1>
        <Link className={button} href="/financeiro">Contas a pagar e a receber</Link>
      </header>
      <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm print:hidden">
        <div aria-label="Tipo de relatório" className="flex flex-wrap gap-2">
          <Link href="/financeiro/dre" className={button}>DRE gerencial</Link>
          {options.map(([key, label]) => <button type="button" key={key} aria-pressed={report === key}
            className={button}
            onClick={() => setReport(key)}>{label}</button>)}
        </div>
        <form onSubmit={generate} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-semibold">Data inicial<input className="input mt-1" type="date" required value={filters.inicio}
            disabled={busy} max={filters.fim || undefined} onChange={e => setFilters(value => ({ ...value, inicio: e.target.value }))} /></label>
          <label className="text-sm font-semibold">Data final<input className="input mt-1" type="date" required value={filters.fim}
            disabled={busy} min={filters.inicio || undefined} onChange={e => setFilters(value => ({ ...value, fim: e.target.value }))} /></label>
          <label className="text-sm font-semibold">Conta bancária<select className="input mt-1" value={filters.conta}
            disabled={busy} onChange={e => setFilters(value => ({ ...value, conta: e.target.value }))}>
            <option value="">Todas as contas</option>{accounts.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
          </select></label>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Gerando…" : "Gerar relatório"}</button>
          {report === "caixa" && <label className="text-sm font-semibold">Periodicidade<select className="input mt-1"
            value={monthly ? "mensal" : "diario"} onChange={e => setMonthly(e.target.value === "mensal")}>
            <option value="diario">Diária</option><option value="mensal">Mensal</option>
          </select></label>}
          {report === "grupos" && <label className="text-sm font-semibold">Agrupar por<select className="input mt-1"
            value={group} onChange={e => setGroup(e.target.value as Agrupamento)}>
            <option value="categoria">Categoria</option><option value="centro">Centro de custo</option>
            <option value="parceiro">Cliente ou fornecedor</option>
          </select></label>}
        </form>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={download} disabled={!sections || busy}>Exportar para Excel (CSV)</button>
          <button className={button} onClick={() => window.print()} disabled={!sections || busy}>Imprimir / Salvar PDF</button>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </section>
      {sections && <article className="mt-5 space-y-6 bg-white p-5 shadow-sm print:mt-0 print:p-0 print:shadow-none">
        <header className="border-b pb-4">
          <p className="text-sm font-bold text-[#087f6a]">{company.name}</p>
          {[company.document, company.address, company.city, company.phone, company.email].filter(Boolean).length > 0 && <p className="text-sm text-slate-600">{[company.document, company.address, company.city, company.phone, company.email].filter(Boolean).join(" · ")}</p>}
          <h2 className="text-2xl font-bold">{nomes[report]}</h2>
          <p className="text-sm text-slate-600">{range} · {accountName}</p>
        </header>
        {report === "caixa" && <p className="text-sm text-slate-600">Saldo projetado soma o realizado e os valores ainda em aberto pelo vencimento. O saldo de abertura inclui o saldo inicial informado e as baixas anteriores ao período.</p>}
        {sections.map(section => <section key={section.titulo}>
          <h3 className="mb-2 font-bold">{section.titulo}</h3>
          {section.linhas.length ? <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full border-collapse text-left text-sm print:text-xs">
              <thead className="bg-slate-100"><tr>{section.colunas.map((column, i) => <th key={column}
                className={i === 0 ? "p-2" : "p-2 text-right"}>{column}</th>)}</tr></thead>
              <tbody>{section.linhas.map((row, i) => <tr className="border-b print:break-inside-avoid" key={i}>
                {row.map((value, index) => <td className={typeof value === "number"
                  ? `whitespace-nowrap p-2 text-right tabular-nums ${value < 0 ? "text-red-700" : ""}` : "p-2"}
                  key={index}>{typeof value === "number" ? reais(value) : value}</td>)}
              </tr>)}</tbody>
            </table>
          </div> : <p className="text-sm text-slate-600">Nenhum registro no período.</p>}
        </section>)}
      </article>}
    </>
  );
}
