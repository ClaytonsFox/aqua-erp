"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  calcular,
  ranking,
  reais,
  percentual,
  soma,
  valor,
  type Base,
  type Campos,
  type Linha,
} from "./margens";

export function Rentabilidade() {
  const [inicio, I] = useState(""),
    [fim, F] = useState(""),
    [base, B] = useState<Base>(),
    [registro, R] = useState<Base>(),
    [dados, D] = useState<Record<string, Campos>>({}),
    [msg, M] = useState(""),
    [busy, S] = useState(false);
  async function consultar(id?: string, salvar = false) {
    S(true);
    M("");
    try {
      const c = createClient(),
        p = { p_inicio: inicio, p_fim: fim };
      if (salvar) {
        const r = await c.rpc("gravar_margens", { ...p, p_base: base, p_dados: dados });
        if (r.error) throw Error(r.error.message);
        id = r.data;
      }
      if (!id || salvar) {
        const r = await c.rpc("ler_margens", p);
        if (r.error) throw Error(r.error.message);
        B(r.data);
        R(undefined);
        D({});
      }
      if (id) {
        const r = await c.rpc("ler_margens", { ...p, p_id: id });
        if (r.error) throw Error(r.error.message);
        R(r.data.memoria);
        D(r.data.memoria.dados);
        M("Histórico · versão " + r.data.versao + " · " + r.data.instante);
      }
    } catch (e) {
      M(e instanceof Error ? e.message : "Falha na consulta");
    } finally {
      S(false);
    }
  }
  return (
    <section
      id="rentabilidade"
      style={{
        background: "white",
        border: "1px solid #dae2ef",
        borderRadius: 14,
        padding: 20,
        marginBlock: 20,
      }}
    >
      <h2 style={{ fontSize: 21, fontWeight: 700, marginBottom: 10 }}>Rentabilidade gerencial</h2>
      <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
        <div
          style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}
        >
          <label>
            De{" "}
            <input
              type="date"
              className="rounded-lg border border-slate-300 p-2"
              value={inicio}
              onChange={(e) => {
                I(e.target.value);
                B(undefined);
                M("");
              }}
            />
          </label>
          <label>
            {" "}
            até{" "}
            <input
              type="date"
              className="rounded-lg border border-slate-300 p-2"
              value={fim}
              onChange={(e) => {
                F(e.target.value);
                B(undefined);
                M("");
              }}
            />
          </label>
          <button
            className="rounded-lg border border-teal-700 px-3 py-2 text-teal-900 hover:bg-teal-50 disabled:opacity-50"
            type="button"
            disabled={!inicio || !fim}
            onClick={() => consultar()}
          >
            Consultar competência
          </button>
          {base && (
            <>
              <button
                className="rounded-lg border border-teal-700 px-3 py-2 text-teal-900 hover:bg-teal-50 disabled:opacity-50"
                type="button"
                disabled={!!registro}
                onClick={() => consultar(undefined, true)}
              >
                Preservar versão
              </button>
              {base.historico.map((h) => (
                <button
                  className="rounded-lg border border-teal-700 px-3 py-2 text-teal-900 hover:bg-teal-50 disabled:opacity-50"
                  type="button"
                  key={h.id}
                  onClick={() => consultar(h.id)}
                >
                  Versão {h.versao}
                </button>
              ))}
            </>
          )}
        </div>
        <p role="status">{busy ? "Consultando…" : msg}</p>
        {base && <Painel base={registro ?? base} dados={dados} editar={registro ? undefined : D} />}
      </fieldset>
    </section>
  );
}

export function Painel({
  base,
  dados,
  editar,
}: {
  base: Base;
  dados: Record<string, Campos>;
  editar?: (x: Record<string, Campos>) => void;
}) {
  const [por, P] = useState<keyof Linha["grupo"]>("produto"),
    [pct, T] = useState(false);
  const vendas = base.vendas.map((v) => {
    const d = dados[v.id] ?? {};
    try {
      if (!editar) {
        const r = base.indicadores?.vendas[v.id];
        if (!r) throw Error("Versão legada sem cálculo preservado");
        return {
          v,
          d,
          erro: r.erro || "",
          ls: r.linhas.map((l) => ({
            grupo: l.grupo,
            valores: Object.fromEntries(
              Object.entries(l.valores).map(([k, x]) => [k, BigInt(x)]),
            ) as Linha["valores"],
          })),
        };
      }
      return { v, d, ls: calcular(v, d), erro: "" };
    } catch (e) {
      return { v, d, ls: [], erro: e instanceof Error ? e.message : "Pendente" };
    }
  });
  const ls = vendas.flatMap((x) => x.ls),
    ok = vendas.filter((x) => x.ls.length).length;
  const movimento = base.vendas
    .flatMap((v) => v.itens)
    .filter((i) => i.bruto != null && i.desconto != null && !i.cancelada_em);
  const caixa = base.caixa.every((x) => x.valor != null)
    ? reais(
        soma(
          base.caixa.map((x) => (x.valor.startsWith("-") ? -valor(x.valor.slice(1)) : valor(x.valor))),
        ),
      )
    : "pendente";
  return (
    <div style={{ fontFamily: "system-ui", color: "#132948", fontSize: 14, lineHeight: 1.6 }}>
      <div style={{ background: "#10284b", color: "white", borderRadius: 12, padding: 18 }}>
        <strong style={{ fontSize: 20 }}>
          Margens por competência ·{" "}
          {base.indicadores?.estado ?? (editar ? "Prévia local simulada" : "Histórico legado")}
        </strong>
        <div>
          {ok} de {vendas.length} vendas analisadas ·{" "}
          {base.caixa.length ? "Baixas líquidas no período R$ " + caixa : "Sem baixas vinculadas"} ·{" "}
          {base.perdas.length} registros de perdas
        </div>
      </div>
      {base.indicadores && (
        <>
          <h3 style={{ fontWeight: 600, marginBlock: 10 }}>
            Cobertura da versão · quantidade e valor nominal
          </h3>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {Object.entries(base.indicadores.cobertura).map(([k, x]) => (
              <div key={k} style={{ background: "#eef4fc", padding: 12, borderRadius: 8 }}>
                <b>
                  {k} · {x.quantidade}
                </b>
                <br />
                R$ {x.valor.replace(".", ",")}
              </div>
            ))}
          </div>
          <p>
            {Object.entries(base.indicadores.conciliacao)
              .map(([k, x]) => k + " " + (x?.replace(".", ",") ?? "pendente"))
              .join(" · ")}
          </p>
        </>
      )}
      <p>
        Itens registrados ativos com valores disponíveis · bruto R${" "}
        {reais(soma(movimento.map((i) => valor(i.bruto))))} · descontos R${" "}
        {reais(soma(movimento.map((i) => valor(i.desconto))))} · devoluções integrais identificadas R${" "}
        {reais(soma(base.vendas.filter((v) => v.devolucao).map((v) => valor(v.devolucao!))))}
      </p>
      <p>
        Somente vendas conciliadas entram no ranking. Sem total definitivo. Baixas, perdas e mortalidade
        são demonstradas à parte e não são deduzidas novamente.
      </p>
      <label>
        Agrupar por{" "}
        <select value={por} onChange={(e) => P(e.target.value as typeof por)}>
          {[
            "produto",
            "especie",
            "fase",
            "procedencia",
            "lote",
            "cliente",
            "vendedor",
            "canal",
            "atividade",
            "periodo",
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        {" "}
        <input type="checkbox" checked={pct} onChange={(e) => T(e.target.checked)} /> Ordenar por margem
        percentual
      </label>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", textAlign: "right", borderSpacing: "0 5px" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Grupo</th>
              <th>Receita líquida</th>
              <th>Contribuição</th>
              <th>Margem</th>
              <th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {ranking(ls, por, pct).map((x) => (
              <tr key={x.nome} style={{ background: "#eff5fa" }}>
                <td style={{ textAlign: "left", padding: 7 }} title={x.nome}>
                  {x.nome.replace(/ · ([0-9a-f]{8})-[0-9a-f-]{27}$/, " · $1")}
                </td>
                <td>{reais(x.r)}</td>
                <td>{reais(x.m)}</td>
                <td>{percentual(x.m, x.r)}</td>
                <td style={{ color: x.resultado < BigInt(0) ? "#ae3020" : "#056958" }}>
                  {reais(x.resultado)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Valores em R$. Receita menos CMV variável, taxas, comissão, comercial, entrega e tributos
        simulados gera a contribuição. Deduzem-se depois os fixos de produção e os demais fixos alocados.
      </p>
      {vendas
        .slice()
        .sort((a, b) => a.v.numero - b.v.numero)
        .map(({ v, d, ls, erro }) => {
          const campo = (k: string, label: string) => (
            <label key={k} style={{ display: "inline-grid", margin: 5 }}>
              {label}
              <input
                style={{ padding: 6, border: "1px solid #abbcd2", borderRadius: 6 }}
                disabled={!editar}
                value={d[k] ?? ""}
                onChange={(e) =>
                  editar?.({ ...dados, [v.id]: { ...d, validado: "nao", [k]: e.target.value } })
                }
              />
            </label>
          );
          return (
            <details key={v.id} style={{ borderBottom: "1px solid #dae2ef", paddingBlock: 9 }}>
              <summary style={{ cursor: "pointer" }}>
                Venda {v.numero} · {v.cliente} · R$ {v.total.replace(".", ",")} ·{" "}
                {erro || "Estimativa conciliada"}
              </summary>
              {v.itens.map((i) => (
                <div key={i.item}>
                  <strong>
                    {i.nome} · CMV histórico {i.cmv ?? "pendente"}
                  </strong>
                  <br />
                  {campo("especie" + i.item, "Espécie")}
                  {campo("fase" + i.item, "Fase")}
                  {campo(v.itens.length === 1 ? "plano" : "plano" + i.item, "Cenário 4.2 opcional")}
                  {campo(v.itens.length === 1 ? "vinculo" : "vinculo" + i.item, "Documento do item")}
                  {campo("fixo" + i.item, "Fixo direto no CMV próprio")}
                </div>
              ))}
              {campo("fonte", "Fonte e critério de alocação")}
              {campo("atividade", "Atividade")}
              {campo("canal", "Canal")}
              {v.vendedor || campo("vendedor", "Vendedor")}
              {v.comissao_id
                ? "Comissão registrada " + (v.comissao ?? "pendente")
                : campo("comissao", "Comissão direta variável")}
              {campo("comercial", "Comercial variável direto")}
              {campo("entrega", "Entrega variável direta")}
              {campo("fixas", "Fixos indiretos alocados")}
              <p>
                Use ponto decimal. Informe zero apenas quando comprovado. Os gastos são totais da venda,
                rateados pela receita dos itens e quantidade dos lotes.
              </p>
              <label>
                <input
                  type="checkbox"
                  disabled={!editar}
                  checked={d.validado === "sim"}
                  onChange={(e) =>
                    editar?.({ ...dados, [v.id]: { ...d, validado: e.target.checked ? "sim" : "nao" } })
                  }
                />{" "}
                Conferi os documentos, o saldo variável do CMV e a ausência de duplicidades.
              </label>
              {v.itens.map((i) => {
                const c = base.indicadores?.vendas[v.id]?.comparacoes?.[i.item];
                return (
                  <p key={i.item}>
                    {i.nome} ·{" "}
                    {c
                      ? c.tipo + " " + c.margem + "% · Observada simulada " + c.observada + "%"
                      : "Sem comparação documental validada"}
                  </p>
                );
              })}
              {ls.map((l) => (
                <p key={l.grupo.produto + l.grupo.lote}>
                  <strong>
                    {l.grupo.procedencia} · {l.grupo.lote}
                  </strong>
                  <br />
                  {Object.entries(l.valores)
                    .map(([k, x]) => k + " " + reais(x))
                    .join(" · ")}
                </p>
              ))}
            </details>
          );
        })}
      <details>
        <summary>Fontes e memória da captura</summary>
        <pre style={{ overflow: "auto", maxHeight: 350 }}>{JSON.stringify(base, null, 2)}</pre>
      </details>
    </div>
  );
}
