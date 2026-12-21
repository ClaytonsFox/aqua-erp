"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

const nomes = {
  propria: "Produção própria",
  terceiros: "Aquisição de terceiros",
  pendente: "Não identificada · pendente",
};
type Evento = { autor: string | null; instante: string };
type Lote = Evento & {
  id: string;
  ordem: number;
  entrada: string | null;
  data: string | null;
  procedencia: keyof typeof nomes;
  quantidade: number;
  nao_alocada: number;
  nome_fornecedor: string | null;
  documento: string | null;
  compra: string | null;
  pode_registrar: boolean;
  producao: (Evento & { registro: string; operacional: string | null }) | null;
};
type Saida = Evento & {
  movimento: string;
  numero: number | null;
  item: string | null;
  origem: string;
  data: string;
  ordem: number;
  quantidade: number;
  coberta: number;
  estorno: (Evento & { retorno: string }) | null;
  alocacoes: (Evento & { lote: string; quantidade: number })[];
};
type Dados = {
  lotes: Lote[];
  saidas: Saida[];
  operacionais: { id: string; nome: string; viveiro: string }[];
};
const campo = "rounded-lg border border-slate-300 bg-white p-2 min-w-0 max-w-full";
const evento = (e: Evento) =>
  new Date(e.instante).toLocaleString("pt-BR") + " · " + (e.autor ?? "Sistema");

export function Procedencia({
  produtos,
}: {
  produtos: { id: string; nome?: string | null; codigo?: string | null }[];
}) {
  const [produto, selecionar] = useState("");
  const [dados, mostrar] = useState<Dados>();
  const [ocupado, aguardar] = useState(false);
  const [mensagem, avisar] = useState("");
  async function executar(id: string, acao?: string, parametros?: Record<string, unknown>) {
    aguardar(true);
    avisar("");
    try {
      const db = createClient();
      if (acao) {
        const { error } = await db.rpc(acao, parametros);
        if (error) return avisar(error.message);
      }
      mostrar(undefined);
      if (!id) return;
      const { data, error } = await db.rpc("consultar_procedencia", { p_produto: id });
      if (error) return avisar(error.message);
      mostrar(data);
      if (acao) avisar("Registro salvo. Confira o histórico abaixo.");
    } catch {
      avisar("Falha de comunicação. Atualize a consulta antes de tentar novamente.");
    } finally {
      aguardar(false);
    }
  }
  function alocar(e: FormEvent<HTMLFormElement>, s: Saida) {
    e.preventDefault();
    const itens = Array.from(new FormData(e.currentTarget))
      .filter(([, v]) => v !== "")
      .map(([lote, v]) => ({ lote, quantidade: Number(v) }));
    if (
      !itens.length ||
      itens.reduce((sum, i) => sum + Math.round(i.quantidade * 1000), 0) !== Math.round(s.coberta * 1000)
    )
      return avisar("As quantidades devem somar " + s.coberta + ".");
    if (window.confirm("Confirmar lotes da saída? A conciliação ficará registrada no histórico."))
      void executar(produto, "alocar_procedencia", { p_saida: s.movimento, p_lotes: itens });
  }
  const proxima = dados?.saidas.find((s) => !s.estorno && !s.alocacoes.length && s.coberta > 0);
  return (
    <details className="my-4 rounded-xl border border-slate-200 bg-white p-4 text-sm break-words">
      <summary className="cursor-pointer font-bold text-blue-800">
        Procedência comercial por lote
      </summary>
      <p className="my-3">
        Confira as entradas antes de conciliar as saídas em ordem. A quantidade não alocada inclui saídas
        pendentes de revisão. A origem fiscal da NF-e permanece independente.
      </p>
      <fieldset disabled={ocupado} className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Produto para rastrear"
            className={campo}
            value={produto}
            onChange={(e) => {
              selecionar(e.target.value);
              void executar(e.target.value);
            }}
          >
            <option value="">Selecione um produto</option>
            {produtos.map((p) => (
              <option value={p.id} key={p.id}>
                {p.codigo} · {p.nome}
              </option>
            ))}
          </select>
          <button type="button" className="btn" disabled={!produto} onClick={() => executar(produto)}>
            Atualizar consulta
          </button>
        </div>
        <p role="status" className="font-medium text-blue-900">
          {ocupado ? "Consultando…" : mensagem}
        </p>
        {dados && (
          <>
            <h3 className="font-bold">Lotes de entrada</h3>
            {!dados.lotes.length && <p>Nenhum lote registrado.</p>}
            <div className="grid gap-3 lg:grid-cols-2">
              {dados.lotes.map((l) => (
                <article className="min-w-0 rounded-xl border border-slate-200 p-3" key={l.id}>
                  <strong>
                    Lote {l.ordem} · {nomes[l.procedencia]}
                  </strong>
                  <p>
                    {l.data ?? "Saldo inicial"} · {l.quantidade} de entrada · {l.nao_alocada} sem
                    alocação
                  </p>
                  {l.compra && (
                    <p>
                      {l.nome_fornecedor} · {l.documento ?? "Documento pendente"}
                    </p>
                  )}
                  {l.producao && <p>Produção {l.producao.registro}</p>}
                  <details className="my-2 text-xs text-slate-600">
                    <summary className="cursor-pointer">Vínculos e autoria</summary>
                    Lote {l.id} · {evento(l)}
                    {l.entrada && <p>Entrada {l.entrada}</p>}
                    {l.compra && <p>Compra {l.compra}</p>}
                    {l.producao && (
                      <p>
                        {l.producao.operacional} · {evento(l.producao)}
                      </p>
                    )}
                  </details>
                  {l.pode_registrar && (
                    <form
                      className="flex flex-wrap gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        if (
                          window.confirm("Confirmar produção própria documentada para toda a entrada?")
                        )
                          void executar(produto, "registrar_producao_comercial", {
                            p_lote: l.id,
                            p_registro: f.get("registro"),
                            p_operacional: f.get("op") || null,
                          });
                      }}
                    >
                      <input
                        className={campo}
                        name="registro"
                        required
                        maxLength={100}
                        placeholder="Registro de produção"
                        aria-label="Registro de produção"
                      />
                      <select className={campo} name="op" aria-label="Lote operacional">
                        <option value="">Sem lote operacional</option>
                        {dados.operacionais.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.nome} · {o.viveiro}
                          </option>
                        ))}
                      </select>
                      <button className="btn">Vincular produção</button>
                    </form>
                  )}
                </article>
              ))}
            </div>
            <h3 className="font-bold">Saídas por item</h3>
            {!dados.saidas.length && <p>Nenhuma saída registrada.</p>}
            {dados.saidas.map((s) => (
              <article key={s.movimento} className="rounded-xl bg-slate-50 p-3">
                <strong>
                  {s.numero ? "Venda " + s.numero : s.origem || "Saída"} · {s.data} · Quantidade{" "}
                  {s.quantidade}
                </strong>
                <p>
                  {s.estorno
                    ? "Estornada"
                    : s.alocacoes.length
                      ? "Alocação registrada"
                      : "Alocação pendente"}
                </p>
                {s.quantidade > s.coberta && (
                  <p>
                    Sem cobertura na saída · {Number((s.quantidade - s.coberta).toFixed(3))} pendente
                  </p>
                )}
                {s.alocacoes.map((a) => {
                  const l = dados.lotes.find((l) => l.id === a.lote)!;
                  return (
                    <p key={a.lote}>
                      Lote {l.ordem} · {nomes[l.procedencia]} · {a.quantidade}
                    </p>
                  );
                })}
                <details className="my-2 text-xs text-slate-600">
                  <summary className="cursor-pointer">Item e histórico</summary>
                  {s.item && <p>Item {s.item}</p>}
                  <p>
                    Saída {s.movimento} · {evento(s)}
                  </p>
                  {s.alocacoes.map((a) => (
                    <p key={a.lote}>
                      Lote {a.lote} · {evento(a)}
                    </p>
                  ))}
                  {s.estorno && (
                    <p>
                      Retorno {s.estorno.retorno} · {evento(s.estorno)}
                    </p>
                  )}
                </details>
                {s === proxima && (
                  <form className="space-y-2" onSubmit={(e) => alocar(e, s)}>
                    <p>Distribua {s.coberta} entre os lotes usados. Deixe os demais em branco.</p>
                    {dados.lotes
                      .filter((l) => l.ordem < s.ordem && l.nao_alocada > 0)
                      .map((l) => (
                        <label className="flex flex-wrap items-center gap-2" key={l.id}>
                          <input
                            name={l.id}
                            className={campo + " w-28"}
                            type="number"
                            min="0.001"
                            max={Math.min(l.nao_alocada, s.coberta)}
                            step="0.001"
                          />
                          Lote {l.ordem} · {nomes[l.procedencia]}
                        </label>
                      ))}
                    <button className="btn">Confirmar alocação</button>
                  </form>
                )}
              </article>
            ))}
          </>
        )}
      </fieldset>
    </details>
  );
}
