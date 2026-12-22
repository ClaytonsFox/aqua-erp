"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { finalidades } from "./matriz";

type Operacao = { id: string; data: string; tipo: string; rotulo: string };
type Modelo = {
  id: string;
  versao: number;
  inicio: string;
  fim: string;
  contexto: Record<string, string>;
  tributos: { codigo: string; condicao: string; beneficio: string }[];
};
type Versao = { id: string; tipo: string; operacao: string; versao: number; criado: string };
type Painel = { operacoes: Operacao[]; modelos: Modelo[]; historico: Versao[] };
type Item = { item: string; nome: string; quantidade: string; unitario: string; desconto?: string };
type Linha = {
  item: string;
  lote: string;
  quantidade: string;
  procedencia: string;
  tributo: string;
  original: string;
  ajustada: string;
  reducao_valor: string;
  bruto: string;
  diferido: string;
  simulado: string;
  credito: string;
  recuperacao: string;
  motivos: string[];
  componentes: Record<string, string>;
};
type Resultado = Versao & {
  atual: boolean;
  memoria: {
    modelo: Modelo;
    criterio: string;
    finalidade?: string;
    documento: { data: string; total: string; itens: Item[]; externo: boolean; frete: string };
    rateio: Record<string, Record<string, string>>;
    mercadorias: string;
    soma_simulada: string | null;
    creditos: string | null;
    nao_recuperavel: string | null;
    bloqueios: string[];
    atendidos: number;
    esperados: number;
    linhas: Linha[];
  };
};
const fmt = (x?: string | null) => (x == null ? "—" : x.replace(/(\.\d\d)0+$/, "$1").replace(".", ","));
const btn = "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white";
const criterios = { VALOR: "Valor bruto", QUANTIDADE: "Quantidade", IGUAL: "Partes iguais" };
function Resumo({ r }: { r: Resultado }) {
  const m = r.memoria,
    d = m.documento,
    ok = r.atual && !m.bloqueios.length;
  return (
    <article
      id="memoria-comercial"
      className="grid gap-3 rounded-xl border bg-white p-4 text-sm text-slate-800"
    >
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
          {r.tipo} · {d.data} · Versão {r.versao} · Modelo v{m.modelo.versao}
        </p>
        <h3 className="mt-1 text-lg font-bold">
          Simulação comercial · {m.modelo.contexto.uf_origem} → {m.modelo.contexto.uf_destino}
        </h3>
        <p>
          Rateio por {criterios[m.criterio as keyof typeof criterios].toLowerCase()} ·{" "}
          {m.finalidade || "Finalidade por lote"} · {m.atendidos} de {m.esperados} combinações de item e
          tributo
        </p>
      </header>
      {!r.atual && (
        <b className="rounded bg-amber-50 p-3 text-amber-900">
          Versão histórica ou desatualizada. Simule novamente para consultar a operação atual.
        </b>
      )}
      {m.bloqueios.map((x, i) => (
        <p key={i} className="break-words rounded bg-amber-50 p-2 text-amber-900">
          {x.replaceAll("_", " ")}
        </p>
      ))}
      <div
        className={
          "grid grid-cols-2 gap-2 rounded-lg p-3 md:grid-cols-5 " +
          (ok ? "bg-teal-50 text-teal-900" : "bg-slate-100")
        }
      >
        {[
          ["Mercadorias", m.mercadorias],
          ["Total comercial", d.total],
          ["Soma simulada", ok ? m.soma_simulada : null],
          ["Créditos potenciais", ok ? m.creditos : null],
          ["Não recuperável", ok ? m.nao_recuperavel : null],
        ].map(([k, v]) => (
          <div key={k}>
            <p className="text-xs">{k}</p>
            <b className="text-lg">{fmt(v)}</b>
          </div>
        ))}
      </div>
      {!ok && <b>Totalizações tributárias bloqueadas</b>}
      {d.externo && <p>Frete externo de {fmt(d.frete)} fora do total da nota</p>}
      {d.itens.map((i) => {
        const valores = m.rateio?.[i.item];
        return (
          <section key={i.item} className="rounded-lg border p-3">
            <h4 className="font-bold">
              {i.nome} · {fmt(i.quantidade)} × {fmt(i.unitario)}
            </h4>
            <p className="my-1 text-xs">
              {valores
                ? Object.entries(valores)
                    .map(([k, v]) => k + " " + fmt(v))
                    .join(" · ")
                : "Sem rateio válido"}
            </p>
            {m.linhas
              .filter((l) => l.item === i.item)
              .map((l, j) => (
                <div key={j} className="mt-2 border-t pt-2">
                  <b>
                    {l.tributo} ·{" "}
                    {l.procedencia === "propria"
                      ? "Produção própria"
                      : l.procedencia === "terceiros"
                        ? "Terceiros"
                        : "Pendente"}{" "}
                    ·{" "}
                    {l.recuperacao === "POTENCIAL"
                      ? "Crédito potencial"
                      : l.recuperacao === "NAO_RECUPERAVEL"
                        ? "Não recuperável"
                        : "Recuperação pendente"}
                  </b>
                  <p className="mb-2 break-all text-xs text-slate-600">
                    Lote {l.lote} · Quantidade {fmt(l.quantidade)}
                  </p>
                  <div className="grid grid-cols-3 gap-2 tabular-nums md:grid-cols-7">
                    {[
                      ["Base", l.original],
                      ["Redução", l.reducao_valor],
                      ["Ajustada", l.ajustada],
                      ["Bruto", l.bruto],
                      ["Diferido", l.diferido],
                      ["Simulado", l.simulado],
                      ["Crédito", l.credito],
                    ].map(([k, v]) => (
                      <div key={k} className="break-all">
                        <p className="text-xs text-slate-600">{k}</p>
                        <b>{fmt(v)}</b>
                      </div>
                    ))}
                  </div>
                  {l.motivos.length > 0 && (
                    <p className="text-amber-800">{l.motivos.join(" · ").replaceAll("_", " ")}</p>
                  )}
                </div>
              ))}
          </section>
        );
      })}
      <p className="text-xs">
        Valores em reais. Traço indica valor indisponível. Simulação sem apuração oficial ou efetivação
        de crédito.
      </p>
      <details>
        <summary>Registro original, fórmulas e evidências</summary>
        <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(r, null, 2)}</pre>
      </details>
    </article>
  );
}
export function Comercial({ tipo }: { tipo: "VENDA" | "COMPRA" }) {
  const [p, set] = useState<Painel>(),
    [op, escolher] = useState(""),
    [id, modelo] = useState(""),
    [r, ver] = useState<Resultado>(),
    [erro, avisar] = useState(""),
    [busy, bloquear] = useState(false);
  const historico = p?.historico.filter((h) => h.tipo === tipo && h.operacao === op) ?? [];
  const m = p?.modelos.find((x) => x.id === id);
  async function executar(f?: FormData, h?: string) {
    bloquear(true);
    avisar("");
    ver(undefined);
    try {
      const db = createClient();
      async function rpc(nome: string, args?: Record<string, unknown>) {
        const { data, error } = await db.rpc(nome, args);
        if (error) throw error;
        return data;
      }
      if (f)
        h = (
          await rpc("simular_comercial", {
            p_modelo: id,
            p_operacao: op,
            p_criterio: f.get("criterio"),
            p_finalidade: f.get("finalidade"),
            p_anterior: historico[0]?.id ?? null,
          })
        ).id;
      set(await rpc("painel_comercial"));
      if (h) ver(await rpc("consultar_simulacao", { p_id: h }));
    } catch (e) {
      avisar(
        e && typeof e === "object" && "message" in e
          ? String(e.message)
          : "Falha ao consultar a operação.",
      );
    } finally {
      bloquear(false);
    }
  }
  return (
    <fieldset
      id={"comercial-" + tipo}
      disabled={busy}
      className="my-3 grid min-w-0 gap-3 rounded-xl border bg-slate-50 p-4 text-sm print:hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          Simulação tributária · {tipo === "VENDA" ? "Vendas" : "Compras"}
        </h2>
        <button type="button" className={btn} onClick={() => executar()}>
          {p ? "Atualizar operações" : "Abrir simulador comercial"}
        </button>
      </div>
      {erro && (
        <p role="alert" className="text-red-700">
          {erro}
        </p>
      )}
      {p && (
        <>
          <p>
            Somente homologação. Preços e quantidades vêm do ERP. Confirme o contexto do modelo para esta
            hipótese. A simulação não altera o documento.
          </p>
          <select
            aria-label="Operação registrada"
            className="input"
            value={op}
            onChange={(e) => {
              escolher(e.target.value);
              ver(undefined);
              modelo("");
            }}
          >
            <option value="">Selecione a operação</option>
            {p.operacoes
              .filter((x) => x.tipo === tipo)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.data} · {x.rotulo} · {x.id.slice(0, 8)}
                </option>
              ))}
          </select>
          {op && (
            <>
              <form
                key={op}
                className="grid gap-3"
                onChange={() => ver(undefined)}
                onSubmit={(e) => {
                  e.preventDefault();
                  void executar(new FormData(e.currentTarget));
                }}
              >
                <select
                  className="input"
                  required
                  aria-label="Modelo tributário"
                  value={id}
                  onChange={(e) => modelo(e.target.value)}
                >
                  <option value="">Escolha perfil e contexto</option>
                  {p.modelos
                    .filter((x) => x.contexto.operacao === tipo)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.contexto.uf_origem} → {x.contexto.uf_destino} · {x.contexto.destinatario} ·{" "}
                        {x.inicio} a {x.fim} · v{x.versao} · {x.id.slice(0, 8)}
                      </option>
                    ))}
                </select>
                {m && (
                  <p>
                    Perfil {m.contexto.perfil_id} ·{" "}
                    {m.tributos.map((t) => [t.codigo, t.condicao, t.beneficio].join(" / ")).join(" · ")}
                  </p>
                )}
                {tipo === "COMPRA" && (
                  <select className="input" required name="finalidade" aria-label="Finalidade da compra">
                    <option value="">Finalidade simulada</option>
                    {Object.entries(finalidades).map(([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ))}
                  </select>
                )}
                <label>
                  Rateio dos componentes compartilhados
                  <select name="criterio" required className="input">
                    <option value="">Selecione o critério</option>
                    {Object.entries(criterios).map(([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  Valor bruto usa quantidade × preço. Partes iguais atribuem o mesmo peso a cada item.
                  Use quantidade apenas para unidades comparáveis. As frações seguem as quantidades dos
                  lotes.
                </p>
                <button className={btn}>Simular operação</button>
              </form>
              <select
                className="input"
                value={r?.id ?? ""}
                aria-label="Memórias da operação"
                onChange={(e) => executar(undefined, e.target.value)}
              >
                <option value="">Reabrir e conferir versão</option>
                {historico.map((h) => (
                  <option key={h.id} value={h.id}>
                    v{h.versao} · {new Date(h.criado).toLocaleString("pt-BR")}
                  </option>
                ))}
              </select>
              {r && <Resumo r={r} />}
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
