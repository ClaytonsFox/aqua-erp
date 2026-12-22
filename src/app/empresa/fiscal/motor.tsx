"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { opcoesMatriz } from "./matriz";

type Componente = {
  tributo: string;
  codigo: string;
  base: string;
  metodo: string;
  arredondamento: string;
};
type Fracao = { lote: string; procedencia: string; quantidade: string };
type Captura = {
  id: string;
  produto: string;
  venda: string;
  versao: number;
  modo: string;
  parametros: { operacao: string; tributo_id: string; saida: string };
  fracoes: Fracao[];
};
type Linha = Fracao & {
  entrada: string;
  aliquota: string;
  reducao: string;
  diferimento: string;
  zero_confirmado: boolean;
  motivos: string[];
  pendencia: string;
  conta: {
    formula: string;
    base: string;
    base_ajustada: string;
    antes_arredondamento: string;
    valor: string;
  } | null;
};
type Registro = {
  id: string;
  criado_em: string;
  versao: number;
  memoria: {
    modelo: number;
    produto: string;
    modo: string;
    data: string;
    atendidos: number;
    esperados: number;
    lote: string;
    total_simulado: string | null;
    tributos: {
      config: Componente;
      motivo: string;
      pendencia: string;
      subtotal: string;
      linhas: Linha[];
    }[];
  };
};
type Painel = {
  modelos: { id: string; versao: number; operacao: string; componentes: Componente[] }[];
  capturas: Captura[];
  historico: Registro[];
};
const avisos: Record<string, string> = {
  snapshot_ausente: "Falta a captura do tributo",
  evidencia_desatualizada: "Evidências desatualizadas. Refazer as capturas.",
  pendencia_documental: "Pendência documental",
  regra_ausente: "Regra ausente",
  regras_conflitantes: "Regras conflitantes",
  parecer_pendente: "Parecer contábil pendente",
  aliquota_nao_informada: "Alíquota não informada",
  tratamento_incompativel: "Método incompatível com os parâmetros da regra",
  base_incompleta: "Base incompleta ou inválida",
};
const rotulo = (s: string) => avisos[s] ?? s?.replaceAll("_", " ");
function Memoria({ registro: r }: { registro: Registro }) {
  const m = r.memoria;
  return (
    <article id="memoria-motor" className="grid gap-3 rounded-xl border bg-white p-4 text-sm">
      <header>
        <p className="text-xs font-bold uppercase tracking-wide text-blue-700">
          Memória de cálculo · {m.modo === "venda" ? "Venda documentada" : "Hipótese"} · Modelo v
          {m.modelo} · Simulação v{r.versao}
        </p>
        <h3 className="my-1 text-lg font-bold">
          {m.produto} · {m.data}
        </h3>
        Simulado em {new Date(r.criado_em).toLocaleString("pt-BR")} · Valores fictícios, sem efeito
        fiscal
      </header>
      <div
        className={
          "flex flex-wrap justify-between rounded-lg p-3 font-semibold " +
          (m.total_simulado === null ? "bg-amber-50 text-amber-900" : "bg-teal-50 text-teal-900")
        }
      >
        <span>
          Cobertura no recorte · {m.atendidos} de {m.esperados} tributos
        </span>
        <span>
          {m.lote
            ? "Fração isolada · sem total do item"
            : m.total_simulado === null
              ? "Total bloqueado por pendências"
              : "Total simulado · " + m.total_simulado.replace(".", ",")}
        </span>
      </div>
      {m.tributos.map((t) => (
        <section className="rounded-lg border p-3" key={t.config.tributo}>
          <div className="flex flex-wrap justify-between font-semibold">
            <span>
              {t.config.codigo} · {rotulo(t.config.metodo)} · {rotulo(t.config.arredondamento)}
            </span>
            <span>Subtotal · {t.subtotal ?? "pendente"}</span>
          </div>
          <p className="text-amber-800">
            {rotulo(t.motivo)} {rotulo(t.pendencia)}
          </p>
          {t.linhas.map((l, i) => (
            <div key={i} className="mt-2 border-t pt-2 break-words">
              <b>
                {l.procedencia === "propria"
                  ? "Produção própria"
                  : l.procedencia === "terceiros"
                    ? "Revenda"
                    : "Procedência pendente"}
              </b>{" "}
              · Lote {l.lote} · Quantidade {l.quantidade ?? "—"}
              <p>
                {t.config.base === "VALOR" ? "Valor da fração" : "Valor unitário"} {l.entrada ?? "—"} · A{" "}
                {l.zero_confirmado ? "0% confirmado" : l.aliquota == null ? "—" : l.aliquota + "%"} · R{" "}
                {l.reducao ?? "—"} · D {l.diferimento ?? "—"}
              </p>
              <p className="font-medium text-amber-800">
                {[...l.motivos, l.pendencia].filter(Boolean).map(rotulo).join(" · ")}
              </p>
              {l.conta && (
                <p className="font-mono text-blue-800">
                  B = {l.conta.base} · {l.conta.formula} = {l.conta.antes_arredondamento} →{" "}
                  <b>{l.conta.valor}</b>
                </p>
              )}
            </div>
          ))}
        </section>
      ))}
      <p>
        B = base · A = alíquota · R = redução · D = diferimento. Arredondamento por fração em duas casas.
      </p>
      <details>
        <summary>Parâmetros, pareceres e versões preservados</summary>
        <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(r, null, 2)}</pre>
      </details>
    </article>
  );
}
export function Motor({ tributos }: { tributos: { id: string; codigo?: string | null }[] }) {
  const [p, set] = useState<Painel>(),
    [op, trocar] = useState("VENDA"),
    [id, escolher] = useState(""),
    [lote, filtrar] = useState(""),
    [registro, ver] = useState<Registro>(),
    [erro, avisar] = useState(""),
    [busy, travar] = useState(false);
  const modelo = p?.modelos.find((m) => m.operacao === op),
    cfg = modelo?.componentes ?? [],
    capturas =
      p?.capturas.filter(
        (c) => c.parametros.operacao === op && cfg.some((x) => x.tributo === c.parametros.tributo_id),
      ) ?? [],
    c = capturas.find((x) => x.id === id);
  const partes = c?.fracoes?.filter((f) => f.lote && (!lote || lote === f.lote)) ?? [];
  function limpar(v = "") {
    escolher(v);
    filtrar("");
    ver(undefined);
  }
  async function executar(acao?: string, args?: Record<string, unknown>) {
    travar(true);
    avisar("");
    ver(undefined);
    const db = createClient();
    try {
      if (acao) {
        const { data, error } = await db.rpc(acao, args);
        if (error) throw error;
        if (acao === "simular_motor") ver(data);
        else limpar();
      }
      const { data, error } = await db.rpc("painel_motor");
      if (error) throw error;
      set(data);
    } catch (e) {
      avisar(
        e && typeof e === "object" && "message" in e
          ? String(e.message)
          : "Falha ao consultar. Atualize antes de repetir.",
      );
    } finally {
      travar(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="grid min-w-0 gap-3 rounded-xl border bg-slate-50 p-4 text-sm"
      id="motor"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Simulador tributário</h2>
        <button
          type="button"
          className="rounded-lg bg-blue-700 px-4 py-2 text-white"
          onClick={() => executar()}
        >
          {p ? "Atualizar motor" : "Abrir simulador"}
        </button>
      </div>
      <p>
        Somente homologação. Use valores fictícios. Nenhum resultado certifica enquadramento ou gera
        lançamento.
      </p>
      {erro && (
        <p role="alert" className="text-red-700">
          {erro}
        </p>
      )}
      {p && (
        <>
          <label>
            Operação
            <select
              className="input"
              value={op}
              onChange={(e) => {
                trocar(e.target.value);
                limpar();
              }}
            >
              {Object.entries(opcoesMatriz.operacao).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <details key={op + modelo?.id} open={!modelo}>
            <summary className="cursor-pointer font-semibold">
              Configurar cobertura e métodos · {modelo ? "v" + modelo.versao : "sem modelo"}
            </summary>
            <p className="my-2">
              Marque todos os tributos esperados. A alíquota vem da versão da matriz com parecer
              confirmado. Ambos aplica redução e depois diferimento.
            </p>
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void executar("configurar_motor", {
                  p_operacao: op,
                  p_anterior: modelo?.id ?? null,
                  p_motivo: f.get("motivo"),
                  p_componentes: f
                    .getAll("tributo")
                    .map((t) => ({
                      tributo: t,
                      base: f.get(t + "b"),
                      metodo: f.get(t + "m"),
                      arredondamento: f.get(t + "a"),
                    })),
                });
              }}
            >
              {tributos.map((t) => {
                const a = cfg.find((x) => x.tributo === t.id);
                return (
                  <div key={t.id} className="grid gap-2 md:grid-cols-4">
                    <label>
                      <input type="checkbox" name="tributo" value={t.id} defaultChecked={!!a} />{" "}
                      {t.codigo}
                    </label>
                    {[
                      ["b", "Base", a?.base, "VALOR", "UNITARIO"],
                      ["m", "Método", a?.metodo, "DIRETO", "REDUCAO", "DIFERIMENTO", "AMBOS"],
                      ["a", "Arredondamento", a?.arredondamento, "MEIO_PAR", "MEIO_ACIMA", "TRUNCAR"],
                    ].map(([k, label, v, ...opts]) => (
                      <select
                        key={k}
                        className="input"
                        aria-label={label + " " + t.codigo}
                        name={t.id + k}
                        defaultValue={v ?? ""}
                      >
                        <option value="">{label}</option>
                        {opts.map((o) => (
                          <option key={o} value={o}>
                            {rotulo(o!)}
                          </option>
                        ))}
                      </select>
                    ))}
                  </div>
                );
              })}
              <input className="input" required name="motivo" placeholder="Justificativa da versão" />
              <button className="rounded-lg border p-2">Salvar nova versão</button>
            </form>
          </details>
          {modelo && (
            <>
              <p>
                Esperados · {cfg.map((x) => x.codigo).join(", ")}. Registre uma consulta na matriz por
                tributo com o mesmo contexto e atualize o motor.
              </p>
              <select
                className="input w-full"
                aria-label="Captura fiscal"
                value={id}
                onChange={(e) => limpar(e.target.value)}
              >
                <option value="">Escolha produto e item</option>
                {capturas.map((x) => (
                  <option value={x.id} key={x.id}>
                    {x.produto} · {x.modo} {x.venda} · {x.parametros.saida?.slice(0, 8)} ·{" "}
                    {cfg.find((t) => t.tributo === x.parametros.tributo_id)?.codigo} v{x.versao} ·{" "}
                    {x.id.slice(0, 8)}
                  </option>
                ))}
              </select>
              {c && (
                <form
                  key={id}
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void executar("simular_motor", {
                      p_snapshot: id,
                      p_modelo: modelo.id,
                      p_lote: lote || null,
                      p_entradas: Object.fromEntries(
                        partes.map((x) => [
                          x.lote,
                          Object.fromEntries(
                            ["valor", "unitario", "quantidade"]
                              .filter((k) => f.has(k + x.lote))
                              .map((k) => [
                                k,
                                String(f.get(k + x.lote))
                                  .trim()
                                  .replace(",", "."),
                              ]),
                          ),
                        ]),
                      ),
                    });
                  }}
                >
                  <select
                    className="input"
                    aria-label="Recorte"
                    value={lote}
                    onChange={(e) => {
                      filtrar(e.target.value);
                      ver(undefined);
                    }}
                  >
                    <option value="">Todas as frações do item</option>
                    {c.fracoes
                      ?.filter((f) => f.lote)
                      .map((f) => (
                        <option key={f.lote} value={f.lote}>
                          {f.procedencia} · {f.lote}
                        </option>
                      ))}
                  </select>
                  {partes.map((f) => (
                    <div key={f.lote} className="grid items-center gap-2 md:grid-cols-3">
                      <span>
                        {f.procedencia} · {f.lote.slice(0, 8)} · Qtd. {f.quantidade ?? "—"}
                      </span>
                      {[
                        ...(cfg.some((x) => x.base === "VALOR") ? [["valor", "Valor da fração"]] : []),
                        ...(cfg.some((x) => x.base === "UNITARIO")
                          ? [
                              ["unitario", "Valor unitário"],
                              ...(f.quantidade == null ? [["quantidade", "Quantidade"]] : []),
                            ]
                          : []),
                      ].map(([k, l]) => (
                        <label key={k}>
                          {l}
                          <input
                            className="input"
                            inputMode="decimal"
                            name={k + f.lote}
                            onChange={() => ver(undefined)}
                          />
                        </label>
                      ))}
                    </div>
                  ))}
                  <button className="rounded-lg bg-blue-700 p-2 font-semibold text-white">
                    Simular e registrar memória
                  </button>
                </form>
              )}
            </>
          )}
          <select
            className="input w-full"
            aria-label="Histórico"
            value={registro?.id ?? ""}
            onChange={(e) => ver(p.historico.find((x) => x.id === e.target.value))}
          >
            <option value="">Histórico preservado</option>
            {p.historico.map((x) => (
              <option key={x.id} value={x.id}>
                {new Date(x.criado_em).toLocaleString("pt-BR")} · {x.memoria.produto} · v{x.versao} ·{" "}
                {x.id.slice(0, 8)}
              </option>
            ))}
          </select>
          {registro && <Memoria registro={registro} />}
        </>
      )}
    </fieldset>
  );
}
