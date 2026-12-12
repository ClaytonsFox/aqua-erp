"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { gerarCsv } from "@/app/financeiro/relatorios/dados";
import type { CabecalhoEmpresa } from "@/lib/empresa";
import { dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";
import { condicoesPagamento, rotuloPagamento } from "@/lib/vendas";
import { createClient } from "@/lib/supabase/client";
import {
  abas, emissao, linkWhatsApp, montarEvolucao, montarRelatorios, notas, numero, porcentagem, statusVenda,
  type Aba, type Dados, type Filtros, type Opcao, type Opcoes, type Periodicidade, type Ponto, type Tabela,
} from "./dados";

const button = "btn";
const primary = "btn btn-primary";
const pageSize = 40;

export function RelatoriosVendas({ company, options }: { company: CabecalhoEmpresa; options: Opcoes }) {
  const [filters, setFilters] = useState<Filtros>(() => {
    const today = hojeFinanceiro();
    return { inicio: `${today.slice(0, 7)}-01`, fim: today, cliente: "", produto: "", status: "", pagamento: "", vendedor: "" };
  });
  const [applied, setApplied] = useState(filters);
  const [tab, setTab] = useState<Aba>("resumo");
  const [periodicity, setPeriodicity] = useState<Periodicidade>("diaria");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Dados; error?: string }>();
  const key = JSON.stringify([tab, applied, revision]);
  const current = result?.key === key ? result : undefined;
  const data = current?.data;
  const evolution = data && tab === "resumo" ? montarEvolucao(data, applied, periodicity) : [];
  const tables = data ? montarRelatorios(tab, data, evolution) : [];
  const range = `${dataBr(applied.inicio)} a ${dataBr(applied.fim)}`;
  const filtersLabel = [
    `Cliente: ${nomeOpcao(options.clientes, applied.cliente)}`,
    `Produto: ${nomeOpcao(options.produtos, applied.produto)}`,
    `Status: ${applied.status ? statusVenda[applied.status] : "Todos"}`,
    `Pagamento: ${applied.pagamento ? rotuloPagamento(applied.pagamento) : "Todos"}`,
    `Vendedor: ${nomeOpcao(options.vendedores, applied.vendedor)}`,
    ...(tab === "resumo" ? [`Evolução ${periodicity === "mensal" ? "mensal" : "diária"}`] : []),
  ].join(" · ");
  const payments = [...new Set([...condicoesPagamento.map(item => item.value), ...options.pagamentos])];
  const companyDetails = [company.document, company.address, company.city, company.phone, company.email].filter(Boolean).join(" · ");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await createClient().rpc("dados_relatorios_vendas", {
          p_aba: tab, p_inicio: applied.inicio, p_fim: applied.fim, p_cliente: applied.cliente || null,
          p_produto: applied.produto || null, p_status: applied.status || null,
          p_pagamento: applied.pagamento || null, p_vendedor: applied.vendedor || null,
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
  }, [applied, tab, key]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const days = Date.parse(filters.fim) - Date.parse(filters.inicio);
    if (days > 45 * 86_400_000) setPeriodicity("mensal");
    setApplied({ ...filters });
    setRevision(value => value + 1);
  }

  function download() {
    if (!data) return;
    const csv = gerarCsv(company.name, abas[tab], range, filtersLabel, tables.map(table => ({
      titulo: table.titulo, colunas: table.colunas.map(column => column.titulo),
      linhas: [...table.linhas, ...(table.rodape ?? [])],
    })), { decimals: 3, filterLabel: "Filtros", emittedAt: emissao(data.emitido_em) });
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aquaerp-vendas-${tab}-${applied.inicio}-${applied.fim}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setField(field: keyof Filtros, value: string) {
    setFilters(previous => ({ ...previous, [field]: value }));
  }

  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
      <h1 className="text-3xl font-bold">Relatórios de vendas</h1>
      <Link className={button} href="/vendas">Voltar a Vendas</Link>
    </header>
    <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm print:hidden">
      <form onSubmit={applyFilters} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo label="Data inicial"><input type="date" className="input" required value={filters.inicio}
          max={filters.fim || undefined} onChange={e => setField("inicio", e.target.value)} /></Campo>
        <Campo label="Data final"><input type="date" className="input" required value={filters.fim}
          min={filters.inicio || undefined} onChange={e => setField("fim", e.target.value)} /></Campo>
        <Campo label="Cliente"><FiltroOpcoes options={options.clientes} value={filters.cliente} change={value => setField("cliente", value)} /></Campo>
        <Campo label="Produto"><FiltroOpcoes options={options.produtos} value={filters.produto} change={value => setField("produto", value)} /></Campo>
        <Campo label="Status da venda"><select className="input" value={filters.status} onChange={e => setField("status", e.target.value)}>
          <option value="">Todos</option>
          {["pedido_confirmado", "orcamento", "cancelada"].map(value => <option key={value} value={value}>{statusVenda[value]}</option>)}
        </select></Campo>
        <Campo label="Forma / condição de pagamento"><select className="input" value={filters.pagamento} onChange={e => setField("pagamento", e.target.value)}>
          <option value="">Todas</option>{payments.map(value => <option key={value} value={value}>{rotuloPagamento(value)}</option>)}
        </select></Campo>
        <Campo label="Vendedor / usuário"><FiltroOpcoes options={options.vendedores} value={filters.vendedor} change={value => setField("vendedor", value)} /></Campo>
        <button className={primary}>Aplicar filtros</button>
      </form>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Relatórios">
        {(Object.entries(abas) as [Aba, string][]).map(([id, label]) => <button key={id} aria-pressed={id === tab}
          className={id === tab ? primary : button} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {tab === "resumo" && <Campo label="Evolução"><select className="input" value={periodicity}
          onChange={e => setPeriodicity(e.target.value as Periodicidade)}>
          <option value="diaria">Diária</option><option value="mensal">Mensal</option>
        </select></Campo>}
        <button className={button} disabled={!data} onClick={download}>Exportar para Excel (CSV)</button>
        <button className={button} disabled={!data} onClick={() => window.print()}>Imprimir / Salvar PDF</button>
      </div>
      {!current && <p className="text-sm text-slate-600" role="status">Carregando relatório…</p>}
      {current?.error && <p role="alert" className="text-sm text-red-700">{current.error}</p>}
    </section>

    {data && <article className="mt-5 space-y-5 rounded-2xl bg-white p-5 shadow-sm print:mt-0 print:p-0 print:shadow-none">
      <header className="border-b pb-4">
        <p className="text-sm font-bold text-[#087f6a]">{company.name}</p>
        {companyDetails && <p className="text-xs text-slate-600">{companyDetails}</p>}
        <h2 className="mt-1 text-2xl font-bold">{abas[tab]}</h2>
        <p className="text-sm text-slate-600">{range} · {filtersLabel}</p>
        <p className="text-sm text-slate-600">Emitido em {emissao(data.emitido_em)}</p>
      </header>
      <p className="text-sm text-slate-600">{notas[tab]}</p>
      {applied.produto && <p className="text-sm text-slate-600">
        {tab === "mix" ? "O mix soma os itens do produto selecionado." : "O filtro de produto seleciona os pedidos que contêm esse item, pelo valor integral de cada pedido."}
      </p>}
      {tab === "resumo" && data.resumo && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5 print:grid-cols-3">
          <Indicador title="Faturamento confirmado" value={reais(data.resumo.faturamento)} />
          <Indicador title="Ticket médio" value={reais(data.resumo.ticket)} />
          <Indicador title="Pedidos confirmados" value={numero.format(data.resumo.pedidos)} />
          <Indicador title="Orçamentos em aberto" value={numero.format(data.resumo.orcamentos)}
            detail={`${reais(data.resumo.valor_orcamentos)} · Conversão ${porcentagem.format(data.resumo.conversao)}%`} />
          <Indicador title="Total cancelado" value={reais(data.resumo.valor_cancelado)} detail={`${numero.format(data.resumo.cancelados)} pedidos`} />
        </div>
        <Grafico points={evolution} />
      </>}
      {(tab === "resumo" ? tables.slice(1) : tables).map(table => <TabelaVendas key={`${key}/${periodicity}/${table.titulo}`} table={table} />)}
    </article>}
  </>;
}

function nomeOpcao(options: Opcao[], id: string) {
  return id ? options.find(option => option.id === id)?.nome ?? "Selecionado" : "Todos";
}

function Campo({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm font-semibold">{label}<span className="mt-1 block">{children}</span></label>;
}

function FiltroOpcoes({ options, value, change }: { options: Opcao[]; value: string; change: (value: string) => void }) {
  return <select className="input" value={value} onChange={e => change(e.target.value)}>
    <option value="">Todos</option>
    {options.map(item => <option key={item.id} value={item.id}>{item.nome}{item.codigo ? ` (${item.codigo})` : ""}</option>)}
  </select>;
}

function Indicador({ title, value, detail }: { title: string; value: string; detail?: string }) {
  return <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
    <p className="text-xs text-slate-600">{title}</p><strong className="text-lg">{value}</strong>
    {detail && <p className="mt-1 text-xs text-slate-600">{detail}</p>}
  </div>;
}

function Grafico({ points }: { points: Ponto[] }) {
  const max = points.reduce((highest, item) => Math.max(highest, item.valor), 0);
  if (!max) return <p className="text-sm text-slate-600">Nenhum faturamento confirmado no recorte.</p>;
  return <section className="rounded-xl border border-slate-200 p-4">
    <h3 className="mb-3 font-bold">Evolução das vendas confirmadas</h3>
    <div className="overflow-x-auto print:overflow-visible">
      <ol aria-label="Gráfico de faturamento por período" className="flex min-w-full items-end gap-2 print:flex-wrap">
        {points.map(item => <li key={item.label} className="flex min-w-16 flex-1 flex-col items-center print:break-inside-avoid"
          title={`${item.label}: ${reais(item.valor)}`}>
          <div className="flex h-36 w-full items-end justify-center border-b border-slate-200">
            <div aria-hidden="true" className="w-2/3 max-w-12 rounded-t bg-[#087f6a]"
              style={{ height: `${100 * item.valor / max}%` }} />
          </div>
          <span className="whitespace-nowrap pt-1 text-[11px] text-slate-600">{item.label}</span>
          <span className="sr-only">{reais(item.valor)}</span>
        </li>)}
      </ol>
    </div>
  </section>;
}

function TabelaVendas({ table }: { table: Tabela }) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(table.linhas.length / pageSize);
  return <section>
    <h3 className="mb-2 font-bold">{table.titulo}</h3>
    {table.linhas.length ? <>
      <div className="overflow-x-auto print:hidden"><Grade table={table} rows={table.linhas.slice(page * pageSize, (page + 1) * pageSize)} /></div>
      <div className="hidden print:block"><Grade table={table} rows={table.linhas} /></div>
      {pages > 1 && <div className="mt-3 flex items-center gap-3 text-sm print:hidden">
        <button className={button} disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page + 1} de {pages}</span>
        <button className={button} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Próxima</button>
      </div>}
    </> : <p className="py-3 text-sm text-slate-600">Nenhum registro para os filtros aplicados.</p>}
  </section>;
}

function Grade({ table, rows }: { table: Tabela; rows: Tabela["linhas"] }) {
  function renderRow(row: Tabela["linhas"][number], index: number) {
    return <tr key={index} className="border-b print:break-inside-avoid">
      {row.map((value, col) => {
        const cellType = table.colunas[col].tipo;
        const contact = cellType === "telefone" && typeof value === "string" ? linkWhatsApp(value) : undefined;
        const displayed = typeof value === "string" ? value || "—" : cellType === "moeda"
          ? reais(value) : cellType === "percentual" ? `${porcentagem.format(value)}%` : numero.format(value);
        return <td key={col} className={cellType && cellType !== "telefone" ? "whitespace-nowrap p-2 text-right tabular-nums" : "break-words p-2"}>
          {displayed}
          {contact && <a href={contact} target="_blank" rel="noreferrer" className="block font-semibold text-[#087f6a] underline print:hidden"
            aria-label={`Abrir WhatsApp para ${row[3]}`}>WhatsApp</a>}
        </td>;
      })}
    </tr>;
  }

  return <table className="w-full border-collapse text-left text-sm print:text-[9pt]">
    <thead className="bg-slate-100"><tr>{table.colunas.map(column => <th key={column.titulo} scope="col"
      className={column.tipo && column.tipo !== "telefone" ? "p-2 text-right" : "p-2"}>{column.titulo}</th>)}</tr></thead>
    <tbody>{rows.map(renderRow)}</tbody>
    {table.rodape && <tfoot className="bg-slate-50 font-semibold print:[display:table-row-group]">{table.rodape.map(renderRow)}</tfoot>}
  </table>;
}
