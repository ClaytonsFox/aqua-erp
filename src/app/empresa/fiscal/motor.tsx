"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Componente = {
  tributo: string;
  codigo: string;
  base: string;
  metodo: string;
  arredondamento: string;
};
type Fracao = { lote: string; procedencia: string; quantidade: string };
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
export function Motor() {
  const [lista, set] = useState<Registro[]>([]),
    [id, ver] = useState(""),
    [msg, avisar] = useState("");
  const r = lista.find((x) => x.id === id);
  return (
    <details className="my-2 rounded-xl border p-3">
      <summary>Arquivo de simulações da Fase 3.1 · somente leitura</summary>
      <button
        type="button"
        className="btn"
        onClick={async () => {
          const { data, error } = await createClient().rpc("painel_motor");
          if (error) avisar("Falha ao consultar histórico.");
          else {
            set(data.historico);
            avisar(data.historico.length ? "" : "Sem registros.");
          }
        }}
      >
        Consultar arquivo
      </button>
      {msg}
      <select
        className="input"
        aria-label="Arquivo da Fase 3.1"
        value={id}
        onChange={(e) => ver(e.target.value)}
      >
        <option value="">Memória anterior</option>
        {lista.map((x) => (
          <option value={x.id} key={x.id}>
            {x.memoria.produto} · {new Date(x.criado_em).toLocaleString("pt-BR")} · v{x.versao}
          </option>
        ))}
      </select>
      {r && <Memoria registro={r} />}
    </details>
  );
}
