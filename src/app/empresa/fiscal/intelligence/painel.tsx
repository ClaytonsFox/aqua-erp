"use client";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { Activity, ArrowUpRight, ChartNoAxesCombined, Wallet, Boxes } from "lucide-react";
type Valor = string | null;
type D = {
  nome: string;
  estado: string;
  versao: number;
  atual: boolean;
  instante: string;
  vendas: number;
  canceladas: number;
  devolvidas: number;
  receita: Valor;
  mc: Valor;
  resultado: Valor;
  caixa: Valor;
  pagar: Valor;
  receber: Valor;
  vencidos: number;
  estoque: number;
  minimo: number;
  producao: number;
  perdas: number;
  estornos: number;
  fiscal: number;
  negativas: number;
  conciliacao: Record<string, Valor> | null;
  cobertura: Record<string, { quantidade: number; valor: string }> | null;
  serie: { dia: string; valor: string }[] | null;
  ranking: { nome: string; mc: string; margem: Valor }[] | null;
  pagina: { id: string; titulo: string; detalhe: string; valor: Valor }[] | null;
  total: number;
};
const moeda = (x: Valor | undefined) =>
  x == null ? "—" : "R$ " + x.replace(".", ",").replace(/\B(?=(\d{3})+,)/g, ".");
const campo =
  "rounded-lg bg-white border border-slate-300 px-2 py-2 min-w-0 max-w-full font-normal text-slate-900";
const box = "rounded-2xl border border-slate-200 bg-white p-4 min-w-0";
const botao = "bg-teal-900 text-white disabled:opacity-40 font-semibold rounded-lg px-4 py-2";
const grupos = {
  produto: "Produto",
  atividade: "Atividade",
  especie: "Espécie",
  procedencia: "Procedência",
  cliente: "Cliente",
  vendedor: "Vendedor",
};
const listas = [
  "Vendas",
  "Pendentes",
  "Contribuição",
  "Títulos",
  "Vencidos",
  "Caixa",
  "Estoque",
  "Mínimo",
  "Fiscal",
  "Perdas",
  "Produção",
];
function data(s: string) {
  return s.split("-").reverse().join("/");
}
export function Painel({ hoje }: { hoje: string }) {
  const [f, definir] = useState({
    de: hoje,
    ate: hoje,
    grupo: "produto",
    busca: "",
    lista: "Vendas",
    pg: 0,
  });
  const [d, Dados] = useState<D>(),
    [anterior, A] = useState<D>(),
    [erro, E] = useState(""),
    [busy, B] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const dias = (Date.parse(f.ate) - Date.parse(f.de)) / 86400000 + 1;
  const antes = (n: number) => new Date(Date.parse(f.de) - 86400000 * n).toISOString().slice(0, 10);
  const deAnterior = antes(dias),
    ateAnterior = antes(1);
  function F(proximo: typeof f) {
    B(true);
    E("");
    definir(proximo);
  }
  useEffect(() => {
    let ativo = true;
    const c = createClient();
    async function ler(de: string, ate: string, pg: number) {
      const { data, error } = await c.rpc("intelligence", {
        p_de: de,
        p_ate: ate,
        p_grupo: f.grupo,
        p_busca: f.busca,
        p_lista: f.lista,
        p_pagina: pg,
      });
      if (error) throw Error(error.message);
      return data as D;
    }
    Promise.all([ler(f.de, f.ate, f.pg), ler(deAnterior, ateAnterior, 0)])
      .then(([a, b]) => {
        if (ativo) {
          Dados(a);
          A(b);
        }
      })
      .catch((e) => {
        if (ativo) {
          E(e.message);
          Dados(undefined);
        }
      })
      .finally(() => {
        if (ativo) B(false);
      });
    return () => {
      ativo = false;
    };
  }, [f, deAnterior, ateAnterior]);
  function abrir(lista: string) {
    F({ ...f, pg: 0, lista });
    ref.current?.scrollIntoView({ block: "start" });
  }
  const serie = d?.serie || [],
    max = Math.max(1, ...serie.map((x) => Number(x.valor)));
  const ranking = d?.ranking || [],
    top = Math.max(1, ...ranking.map((x) => Math.abs(Number(x.mc))));
  return (
    <div className="my-4 space-y-4 text-sm text-slate-800" id="intelligence" aria-busy={busy}>
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#063d37] p-6 text-white">
        <div>
          <p className="mb-1 text-xs font-bold tracking-[.18em] text-teal-200">XICOTTI / INTELLIGENCE</p>
          <h1 className="text-2xl font-bold">Visão gerencial</h1>
          <p className="mt-1 text-teal-100">{d?.nome}</p>
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const x = new FormData(e.currentTarget);
            F({ ...f, de: String(x.get("de")), ate: String(x.get("ate")), pg: 0 });
          }}
        >
          <label className="grid gap-1">
            Início
            <input type="date" required name="de" defaultValue={hoje} className={campo} />
          </label>
          <label className="grid gap-1">
            Fim
            <input type="date" required name="ate" defaultValue={hoje} className={campo} />
          </label>
          <button className="rounded-lg bg-teal-200 px-4 py-2.5 font-bold text-teal-950">
            Consultar
          </button>
        </form>
      </header>
      {erro && <p role="alert">{erro}</p>}
      {busy && <p role="status">Consultando fontes…</p>}
      {d && anterior && (
        <div className={"space-y-4 " + (busy ? "opacity-50 pointer-events-none" : "")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>
              {data(f.de)} a {data(f.ate)}
            </b>
            <span>
              Anterior · {data(antes(dias))} a {data(antes(1))}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {(
              [
                [
                  "Vendas confirmadas",
                  moeda(d.receita),
                  moeda(anterior.receita),
                  "Vendas",
                  ChartNoAxesCombined,
                ],
                ["Fluxo líquido de baixas", moeda(d.caixa), moeda(anterior.caixa), "Caixa", Wallet],
                ["A receber", moeda(d.receber), moeda(anterior.receber), "Títulos", Activity],
                ["A pagar", moeda(d.pagar), moeda(anterior.pagar), "Títulos", Boxes],
              ] as const
            ).map(([k, x, y, l, Icon]) => (
              <button
                key={k}
                className={box + " text-left hover:border-teal-600"}
                onClick={() => abrir(l)}
              >
                <Icon size={18} className="mb-2 text-teal-700" />
                {k}
                <strong className="block text-xl">{x}</strong>
                <small>Anterior · {y}</small>
              </button>
            ))}
          </div>
          <p className="text-xs">
            Registros por data de venda e de baixa. Títulos em aberto pelo vencimento no período, com
            saldo atual. Travessão indica ausência de dados. Vendas · {d.vendas} / Canceladas ·{" "}
            {d.canceladas} / Devolvidas · {d.devolvidas} / Estornos · {d.estornos}.
          </p>
          <div className="grid gap-4 xl:grid-cols-2">
            <section className={box}>
              <h2 className="font-bold">Evolução das vendas · dias com registro</h2>
              <div className="mt-4 flex gap-2 overflow-x-auto">
                {serie.map((x) => (
                  <div
                    key={x.dia}
                    className="flex min-w-20 flex-1 flex-col justify-end gap-1 text-center text-xs"
                  >
                    <b>{moeda(x.valor)}</b>
                    <div
                      className="mx-auto w-9 rounded-t-md bg-teal-600"
                      style={{ height: Math.max(2, (105 * Number(x.valor)) / max) }}
                    />
                    {data(x.dia)}
                  </div>
                ))}
              </div>
              {!serie.length && <p>Sem vendas confirmadas.</p>}
            </section>
            <section className={box}>
              <h2 className="font-bold">Cobertura gerencial {d.versao && "· v" + d.versao}</h2>
              <p className="my-2 text-amber-900">{d.estado}</p>
              {d.cobertura ? (
                ["Elegíveis", "Conciliadas", "Pendentes", "Canceladas", "Devolvidas"].map((k) => (
                  <div className="flex justify-between border-b border-slate-100 py-1" key={k}>
                    <span>
                      {k} · {d.cobertura![k].quantidade}
                    </span>
                    <b>{moeda(d.cobertura![k].valor)}</b>
                  </div>
                ))
              ) : (
                <p>
                  Sem resultado atual para {d.vendas} {d.vendas === 1 ? "venda" : "vendas"} ·{" "}
                  {moeda(d.receita)}. Consulte o intervalo exato de uma versão válida.
                </p>
              )}
              <div className="mt-3 rounded-lg bg-slate-50 p-3" data-testid="cobertura-anterior">
                <b>
                  Anterior · {data(deAnterior)} a {data(ateAnterior)}{" "}
                  {anterior.versao && "· v" + anterior.versao}
                </b>
                <p>{anterior.estado}</p>
                {anterior.cobertura ? (
                  ["Elegíveis", "Conciliadas", "Pendentes", "Canceladas", "Devolvidas"].map((k) => (
                    <div className="flex justify-between gap-1" key={k}>
                      <span>
                        {k} · {anterior.cobertura![k].quantidade}
                      </span>
                      <b>{moeda(anterior.cobertura![k].valor)}</b>
                    </div>
                  ))
                ) : (
                  <p>
                    {anterior.vendas} vendas · {moeda(anterior.receita)} · cobertura indisponível
                  </p>
                )}
              </div>
              <button className="mt-3 font-bold text-teal-800" onClick={() => abrir("Pendentes")}>
                Ver pendências ↗
              </button>
            </section>
          </div>
          <section className={box}>
            <h2 className="text-lg font-bold">Contribuição por grupo · até 10 maiores</h2>
            <p>
              Somente frações conciliadas · estimativa com tributos simulados. Os filtros abaixo afetam o
              ranking, sua comparação e as frações.
            </p>
            <form
              className="my-3 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const x = new FormData(e.currentTarget);
                F({
                  ...f,
                  pg: 0,
                  lista: "Contribuição",
                  grupo: String(x.get("grupo")),
                  busca: String(x.get("busca")),
                });
              }}
            >
              <select className={campo} aria-label="Dimensão" name="grupo">
                {Object.entries(grupos).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                className={campo}
                aria-label="Pesquisar grupo"
                name="busca"
                placeholder="Nome ou parte do nome"
                maxLength={80}
              />
              <button className={botao}>Filtrar</button>
            </form>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["Contribuição", d.mc, anterior.mc],
                ["Resultado estimado", d.resultado, anterior.resultado],
                [
                  "CMV do período conciliado · sem filtro",
                  d.conciliacao?.["CMV histórico"],
                  anterior.conciliacao?.["CMV histórico"],
                ],
              ].map(([k, x, y]) => (
                <div key={k} className="rounded-xl bg-slate-50 p-3">
                  {k}
                  <b className="block text-lg">{moeda(x)}</b>
                  <small>Anterior · {moeda(y)}</small>
                </div>
              ))}
            </div>
            {ranking.map((x) => (
              <div key={x.nome} className="mt-3 grid items-center gap-1 sm:grid-cols-[2fr_2fr_1fr]">
                <span className="truncate" title={x.nome}>
                  {x.nome.split(" · ").slice(0, -1).join(" · ") || x.nome}
                </span>
                <div className="h-2 rounded bg-slate-100">
                  <div
                    className={"h-2 rounded " + (Number(x.mc) < 0 ? "bg-rose-500" : "bg-teal-600")}
                    style={{ width: (Math.abs(Number(x.mc)) * 100) / top + "%" }}
                  />
                </div>
                <b className="sm:text-right">
                  {moeda(x.mc)} · {x.margem?.replace(".", ",") ?? "—"}%
                </b>
              </div>
            ))}
            {!ranking.length && <p className="mt-3">Sem frações conciliadas para esta seleção.</p>}
            <button onClick={() => abrir("Contribuição")} className="mt-4 font-semibold text-teal-800">
              Ver frações e comparações documentadas ↗
            </button>
          </section>
          <section className={box}>
            <h2 className="font-bold">Monitoramento e alertas</h2>
            <p className="mb-3">Estoque e classificação fiscal atuais. Produção e perdas no período.</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["Produtos ativos", d.estoque, "Estoque"],
                  ["Lotes próprios", d.producao, "Produção"],
                  ["Perdas", d.perdas, "Perdas"],
                  ["No mínimo ou abaixo", d.minimo, "Mínimo"],
                  ["Recebíveis vencidos", d.vencidos, "Vencidos"],
                  ["Classificação pendente", d.fiscal, "Fiscal"],
                  ["Grupos negativos", d.mc == null ? "—" : d.negativas, "Contribuição"],
                ] as const
              ).map(([k, n, l], i) => (
                <button
                  className={
                    "flex items-center gap-1 rounded-lg px-3 py-2 " +
                    (i > 1 && Number(n) > 0 ? "bg-amber-100 text-amber-950" : "bg-slate-100")
                  }
                  key={k}
                  onClick={() => abrir(l)}
                >
                  {k} · {n}
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </div>
          </section>
          <div ref={ref} className={box}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">Fontes · {d.total} registros</h2>
              <select
                aria-label="Fonte"
                className={campo}
                value={f.lista}
                onChange={(e) => abrir(e.target.value)}
              >
                {listas.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </div>
            {(d.pagina || []).map((x, i) => (
              <div
                key={i}
                className="mt-2 flex flex-wrap justify-between gap-1 border-t border-slate-100 pt-2"
              >
                <div className="min-w-0 break-words">
                  <b>{x.titulo}</b> · {x.detalhe}
                  <small className="block break-all text-slate-500">{x.id}</small>
                </div>
                {x.valor != null && <b>{moeda(x.valor)}</b>}
              </div>
            ))}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button disabled={!f.pg} className={botao} onClick={() => F({ ...f, pg: f.pg - 1 })}>
                Anterior
              </button>
              Página {f.pg + 1}
              <button
                className={botao}
                disabled={(f.pg + 1) * 12 >= d.total}
                onClick={() => F({ ...f, pg: f.pg + 1 })}
              >
                Próxima
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
