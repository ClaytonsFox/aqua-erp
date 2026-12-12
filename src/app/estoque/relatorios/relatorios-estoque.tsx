"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { gerarCsv } from "@/app/financeiro/relatorios/dados";
import type { CabecalhoEmpresa } from "@/lib/empresa";
import { dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";
import { createClient } from "@/lib/supabase/client";
import {
  abas, categoriasEstoque, dataHoraEstoque, dicas, listaDeCompras, montarTabelas, nomeCategoria,
  type Aba, type Coluna, type Consulta, type FiltrosEstoque, type Retorno, type Tabela,
} from "./dados";

const button = "btn";
const primary = "btn btn-primary";
const pageSize = 40;
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const percent = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function RelatoriosEstoque({ company }: { company: CabecalhoEmpresa }) {
  const [filters, setFilters] = useState<FiltrosEstoque>(() => {
    const today = hojeFinanceiro();
    return { inicio: `${today.slice(0, 7)}-01`, fim: today, categoria: "", produto: "" };
  });
  const [applied, setApplied] = useState(filters);
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<Aba>("inventario");
  const [giro, setGiro] = useState<"vendas" | "consumo">("vendas");
  const [result, setResult] = useState<{ key: string; data?: Retorno; error?: string }>();
  const query: Consulta = tab === "giro" ? giro : tab;
  const key = JSON.stringify([query, applied, revision]);
  const current = result?.key === key ? result : undefined;
  const tables = current?.data ? montarTabelas(query, current.data) : [];
  const range = `${dataBr(applied.inicio)} a ${dataBr(applied.fim)}`;
  const isSnapshot = query === "inventario" || query === "reposicao";
  const reportPeriod = isSnapshot ? "Posição atual" : range;
  const filterDescription = [applied.categoria ? nomeCategoria(applied.categoria) : "Todas as categorias",
    applied.produto ? `Produto: ${applied.produto}` : "Todos os produtos"].join(" · ");
  const companyDetails = [company.document, company.address, company.city, company.phone, company.email].filter(Boolean).join(" · ");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await createClient().rpc("dados_relatorios_estoque", {
          p_aba: query, p_inicio: applied.inicio, p_fim: applied.fim,
          p_categoria: applied.categoria || null, p_produto: applied.produto || null,
        });
        if (error) throw error;
        if (!data) throw new Error("O banco não retornou dados do relatório.");
        if (active) setResult({ key, data });
      } catch (error) {
        const message = error && typeof error === "object" && "message" in error ? String(error.message) : "Não foi possível gerar o relatório.";
        if (active) setResult({ key, error: message });
      }
    }
    void load();
    return () => { active = false; };
  }, [key, query, applied]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied({ ...filters, produto: filters.produto.trim() });
    setRevision(value => value + 1);
  }

  function exportCsv(purchases = false) {
    if (!current?.data) return;
    const sections = purchases ? [listaDeCompras(current.data)] : tables;
    const name = purchases ? "Lista de compras" : sections[0].titulo;
    const csv = gerarCsv(company.name, name, reportPeriod, filterDescription,
      sections.map(section => ({ ...section, colunas: section.colunas.map(column => column.titulo) })), {
        decimals: !purchases && query==="inventario" ? 6 : 3, filterLabel: "Filtros", emittedAt: dataHoraEstoque(current.data.emitido_em),
      });
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.download = `aquaerp-${purchases ? "lista-de-compras" : query}-${current.data.emitido_em.slice(0, 10)}.csv`;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
      <h1 className="text-3xl font-bold">Relatórios de produtos e estoque</h1>
      <Link className={button} href="/estoque">Voltar ao estoque</Link>
    </header>
    <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm print:hidden">
      <form className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={applyFilters}>
        <label className="text-sm font-semibold">Data inicial
          <input type="date" className="input mt-1" value={filters.inicio} max={filters.fim || undefined} required onChange={e => setFilters(f => ({ ...f, inicio: e.target.value }))} />
        </label>
        <label className="text-sm font-semibold">Data final
          <input type="date" className="input mt-1" value={filters.fim} min={filters.inicio || undefined} required onChange={e => setFilters(f => ({ ...f, fim: e.target.value }))} />
        </label>
        <label className="text-sm font-semibold">Categoria
          <select className="input mt-1" value={filters.categoria} onChange={e => setFilters(f => ({ ...f, categoria: e.target.value }))}>
            <option value="">Todas</option>
            {Object.entries(categoriasEstoque).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">Busca por produto
          <input className="input mt-1" type="search" value={filters.produto} placeholder="Nome ou código" maxLength={120} onChange={e => setFilters(f => ({ ...f, produto: e.target.value }))} />
        </label>
        <button className={primary}>Aplicar filtros</button>
      </form>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Relatórios">
        {(Object.entries(abas) as [Aba, string][]).map(([id, label]) => <button key={id} aria-pressed={id === tab}
          onClick={() => setTab(id)} className={id === tab ? primary : button}>{label}</button>)}
      </div>
      {tab === "giro" && <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de giro">
        <button className={button} aria-pressed={giro === "vendas"} onClick={() => setGiro("vendas")}>Vendas confirmadas</button>
        <button className={button} aria-pressed={giro === "consumo"} onClick={() => setGiro("consumo")}>Consumo interno</button>
      </div>}
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={!current?.data} onClick={() => exportCsv()}>Exportar para Excel (CSV)</button>
        <button className={button} disabled={!current?.data} onClick={() => window.print()}>Imprimir / Salvar PDF</button>
        {tab === "reposicao" && <button className={button} disabled={!current?.data?.linhas.length} onClick={() => exportCsv(true)}>Exportar lista de compras</button>}
      </div>
      {!current && <p className="text-sm" role="status">Carregando relatório…</p>}
      {current?.error && <p role="alert" className="text-sm text-red-700">{current.error}</p>}
    </section>
    {current?.data && <article className="mt-5 space-y-5 rounded-2xl bg-white p-5 shadow-sm print:mt-0 print:p-0 print:shadow-none">
      <header className="border-b pb-4">
        <p className="text-sm font-bold text-[#087f6a]">{company.name}</p>
        {companyDetails && <p className="text-xs text-slate-600">{companyDetails}</p>}
        <h2 className="mt-1 text-2xl font-bold">{abas[tab]}</h2>
        <p className="text-sm text-slate-600">{reportPeriod} · {filterDescription}</p>
        <p className="text-sm text-slate-600">Emitido em {dataHoraEstoque(current.data.emitido_em)}</p>
      </header>
      {current.data.resumo && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-2">
        {[
          ["Total de itens cadastrados", number.format(current.data.resumo.cadastrados)],
          ["Imobilizado em estoque", reais(current.data.resumo.custo)],
          ["Potencial de faturamento", reais(current.data.resumo.potencial)],
          ["Itens críticos", number.format(current.data.resumo.criticos)],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs text-slate-600">{label}</p><strong className="text-lg">{value}</strong>
        </div>)}
      </div>}
      <p className="text-sm text-slate-600">{dicas[query]}</p>
      {tables.map(table => <RelatorioTabela table={table} key={`${key}/${table.titulo}`} />)}
    </article>}
  </>;
}

function format(value: string | number, column: Coluna) {
  if (typeof value === "string") return value || "—";
  if (column.tipo === "custoUnitario") return value.toLocaleString("pt-BR",{style:"currency",currency:"BRL",maximumFractionDigits:6});
  if (column.tipo === "moeda") return reais(value);
  if (column.tipo === "percentual") return `${percent.format(value)}%`;
  return number.format(value);
}

function RelatorioTabela({ table }: { table: Tabela }) {
  const [page, setPage] = useState(0);
  const totalPages = Math.ceil(table.linhas.length / pageSize);
  return <section>
    <h3 className="mb-2 font-bold">{table.titulo}</h3>
    {table.linhas.length ? <>
      <div className="overflow-x-auto print:hidden"><Grade table={table} rows={table.linhas.slice(page * pageSize, (page + 1) * pageSize)} /></div>
      <div className="hidden print:block"><Grade table={table} rows={table.linhas} /></div>
      {totalPages > 1 && <div className="mt-3 flex items-center gap-3 text-sm print:hidden">
        <button className={button} disabled={!page} onClick={() => setPage(value => value - 1)}>Anterior</button>
        <span>Página {page + 1} de {totalPages}</span>
        <button className={button} disabled={page + 1 >= totalPages} onClick={() => setPage(value => value + 1)}>Próxima</button>
      </div>}
    </> : <p className="py-3 text-sm text-slate-600">Nenhum registro para os filtros aplicados.</p>}
  </section>;
}

function Grade({ table, rows }: { table: Tabela; rows: Tabela["linhas"] }) {
  return <table className="w-full border-collapse text-left text-sm print:text-[9pt]">
    <thead className="bg-slate-100"><tr>{table.colunas.map(column => <th key={column.titulo} scope="col"
      className={column.tipo ? "p-2 text-right" : "p-2"}>{column.titulo}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index} className="border-b print:break-inside-avoid">
      {row.map((value, col) => <td key={col} className={table.colunas[col].tipo ? "whitespace-nowrap p-2 text-right tabular-nums" : "break-words p-2"}>
        {format(value, table.colunas[col])}
      </td>)}
    </tr>)}</tbody>
  </table>;
}
