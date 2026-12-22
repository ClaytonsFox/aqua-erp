"use client";

import { useState, type FormEvent } from "react";
import { finalidades } from "./matriz";
import { createClient } from "@/lib/supabase/client";

const nomes = {
  propria: "Produção própria",
  terceiros: "Aquisição de terceiros",
  pendente: "Não identificada · pendente",
};
type Evento = { autor: string | null; instante: string };
type Revisao = Evento & { id: number; antes: unknown; depois: unknown; justificativa: string };
type Lote = Evento & {
  ajuste_direto: boolean;
  revisoes: Revisao[];
  retorno_pendente: boolean;
  venda_retorno: string | null;
  item_retorno: string | null;
  fornecedor: string | null;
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
  revisoes: Revisao[];
  motivo: string | null;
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
type Contexto = Evento & {
  id: number;
  saida: string;
  lote: string;
  finalidade: string;
  finalidade_padrao: keyof typeof finalidades | null;
  fonte: string;
  procedencia: keyof typeof nomes;
  vigente: boolean;
};
type Dados = {
  contextos: Contexto[];
  fornecedores: { id: string; nome: string }[];
  lotes: Lote[];
  saidas: Saida[];
  operacionais: { id: string; nome: string; viveiro: string }[];
};
const campo = "rounded-lg border border-slate-300 bg-white p-2 min-w-0 max-w-full";
const evento = (e: Evento) =>
  new Date(e.instante).toLocaleString("pt-BR") + " · " + (e.autor ?? "Sistema");

function Historico({ lista }: { lista: Revisao[] }) {
  return lista.map((r) => (
    <details key={r.id} className="my-2 text-xs">
      <summary className="cursor-pointer">
        Revisão {r.id} · {r.justificativa}
      </summary>
      <p>{evento(r)}</p>
      <p>Antes</p>
      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(r.antes, null, 2)}</pre>
      <p>Depois</p>
      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(r.depois, null, 2)}</pre>
    </details>
  ));
}
const limite = (l: Lote, s: Saida) =>
  Math.min(
    s.coberta,
    Number((l.nao_alocada + (s.alocacoes.find((a) => a.lote === l.id)?.quantidade ?? 0)).toFixed(3)),
  );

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
      const ctx = await db.rpc("contextos_fiscais_produto", { p_produto: id });
      if (ctx.error) return avisar(ctx.error.message);
      mostrar({ ...data, contextos: ctx.data });
      if (acao) avisar("Registro salvo. Confira o histórico abaixo.");
    } catch {
      avisar("Falha de comunicação. Atualize a consulta antes de tentar novamente.");
    } finally {
      aguardar(false);
    }
  }
  function alocar(e: FormEvent<HTMLFormElement>, s: Saida) {
    e.preventDefault();
    const formulario = new FormData(e.currentTarget);
    const itens = Array.from(formulario)
      .filter(([k, v]) => k !== "motivo" && v !== "")
      .map(([lote, v]) => ({ lote, quantidade: Number(v) }));
    if (
      !itens.length ||
      itens.reduce((sum, i) => sum + Math.round(i.quantidade * 1000), 0) !== Math.round(s.coberta * 1000)
    )
      return avisar("As quantidades devem somar " + s.coberta + ".");
    if (window.confirm("Confirmar lotes da saída? A conciliação ficará registrada no histórico."))
      void (s.alocacoes.length
        ? executar(produto, "retificar_alocacao_comercial", {
            p_saida: s.movimento,
            p_lotes: itens,
            p_versao: s.revisoes.at(-1)?.id ?? 0,
            p_motivo: formulario.get("motivo"),
          })
        : executar(produto, "alocar_procedencia", { p_saida: s.movimento, p_lotes: itens }));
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
                    {l.ajuste_direto ? "Ajuste direto" : (l.data ?? "Saldo inicial")} · {l.quantidade} de
                    entrada · {l.nao_alocada} sem alocação
                  </p>
                  {(l.compra || l.fornecedor) && (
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
                  <Historico lista={l.revisoes} />
                  {l.retorno_pendente ? (
                    <p className="bg-amber-50 p-2">
                      Devolução pendente de identificação por item e lote. Nenhuma alocação original foi
                      liberada. {l.venda_retorno} {l.item_retorno}
                    </p>
                  ) : (
                    <details key={l.revisoes.length} className="my-3">
                      <summary className="cursor-pointer text-blue-800">
                        {l.procedencia === "pendente"
                          ? "Regularizar documentação"
                          : "Retificar procedência"}
                      </summary>
                      <form
                        className="mt-2 grid min-w-0 gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          if (
                            window.confirm(
                              "Revisar a procedência de todo o lote, inclusive nas saídas vinculadas?",
                            )
                          )
                            void executar(produto, "revisar_lote_comercial", {
                              p_lote: l.id,
                              p_versao: l.revisoes.at(-1)?.id ?? 0,
                              p_tipo: f.get("tipo"),
                              p_referencia: f.get("ref"),
                              p_fornecedor: f.get("fornecedor") || null,
                              p_motivo: f.get("motivo"),
                              p_origem_unica: f.has("unica"),
                            });
                        }}
                      >
                        <select
                          className={campo}
                          name="tipo"
                          aria-label="Procedência revisada"
                          defaultValue={l.procedencia}
                        >
                          {Object.entries(nomes)
                            .filter(([v]) => v !== "propria" || !l.compra)
                            .map(([v, n]) => (
                              <option value={v} key={v}>
                                {n}
                              </option>
                            ))}
                        </select>
                        <select
                          className={campo}
                          name="fornecedor"
                          aria-label="Fornecedor da aquisição"
                          disabled={!!l.compra}
                          defaultValue={l.fornecedor ?? ""}
                        >
                          <option value="">Fornecedor para aquisição de terceiros</option>
                          {dados.fornecedores.map((f) => (
                            <option value={f.id} key={f.id}>
                              {f.nome}
                            </option>
                          ))}
                        </select>
                        <input
                          className={campo}
                          name="ref"
                          aria-label="Documento ou registro de produção"
                          placeholder="Documento ou registro de produção"
                          maxLength={100}
                          defaultValue={l.documento ?? l.producao?.registro ?? ""}
                        />
                        <input
                          className={campo}
                          name="motivo"
                          placeholder="Justificativa documental"
                          aria-label="Justificativa documental"
                          required
                          minLength={5}
                          maxLength={470}
                        />
                        {!l.entrada && (
                          <label>
                            <input type="checkbox" name="unica" /> Comprovei uma única procedência para
                            toda a quantidade. Se houver mistura ou falta de prova por fração, mantenha o
                            lote pendente.
                          </label>
                        )}
                        <button className="btn">Salvar revisão documental</button>
                      </form>
                    </details>
                  )}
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
                  const atual = dados.contextos.find(
                    (c) => c.saida === s.movimento && c.lote === l.id && c.vigente,
                  );
                  return (
                    <div key={a.lote} className="my-2 rounded-lg bg-white p-2">
                      <p>
                        Lote {l.ordem} · {nomes[l.procedencia]} · {a.quantidade}
                      </p>
                      {!s.estorno && (
                        <details>
                          <summary className="cursor-pointer text-blue-800">
                            {atual?.finalidade_padrao
                              ? "Finalidade · " + finalidades[atual.finalidade_padrao]
                              : atual
                                ? "Finalidade antiga · revise para a matriz"
                                : "Finalidade pendente"}
                          </summary>
                          <form
                            className="mt-2 flex flex-wrap gap-2"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const f = new FormData(e.currentTarget);
                              void executar(produto, "finalidade_fiscal", {
                                p_saida: s.movimento,
                                p_lote: l.id,
                                p_finalidade: f.get("finalidade"),
                                p_fonte: f.get("fonte"),
                                p_alocacao: a.instante,
                                p_revisao: l.revisoes.at(-1)?.id ?? 0,
                              });
                            }}
                          >
                            <select
                              className={campo}
                              name="finalidade"
                              required
                              aria-label="Finalidade da operação"
                            >
                              <option value="">Selecione a finalidade</option>
                              {Object.entries(finalidades).map(([key, label]) => (
                                <option value={key} key={key}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <input
                              className={campo}
                              name="fonte"
                              required
                              minLength={3}
                              maxLength={300}
                              placeholder="Fonte documental"
                              aria-label="Fonte da finalidade"
                            />
                            <button className="btn">Registrar finalidade</button>
                          </form>
                        </details>
                      )}
                    </div>
                  );
                })}
                <details className="my-2 text-xs text-slate-600">
                  <summary className="cursor-pointer">Item e histórico</summary>
                  {dados.contextos
                    .filter((c) => c.saida === s.movimento)
                    .map((c) => (
                      <p key={c.id}>
                        {c.vigente ? "Atual" : "Histórico"} · Lote {c.lote} · {nomes[c.procedencia]} ·{" "}
                        {c.finalidade} · {c.fonte} · {evento(c)}
                      </p>
                    ))}
                  {s.motivo && <p>Motivo · {s.motivo}</p>}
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
                <Historico lista={s.revisoes} />
                {(s === proxima || (!s.estorno && s.alocacoes.length > 0)) && (
                  <details open={s === proxima} key={s.revisoes.length}>
                    <summary className="cursor-pointer text-blue-800">
                      {s.alocacoes.length ? "Retificar alocação" : "Conciliar saída"}
                    </summary>
                    <form className="space-y-2" onSubmit={(e) => alocar(e, s)}>
                      <p>Distribua {s.coberta} entre os lotes usados. Deixe os demais em branco.</p>
                      {dados.lotes
                        .filter((l) => l.ordem < s.ordem && limite(l, s) > 0)
                        .map((l) => (
                          <label className="flex flex-wrap items-center gap-2" key={l.id}>
                            <input
                              name={l.id}
                              className={campo + " w-28"}
                              type="number"
                              min="0.001"
                              defaultValue={s.alocacoes.find((a) => a.lote === l.id)?.quantidade}
                              max={limite(l, s)}
                              step="0.001"
                            />
                            Lote {l.ordem} · {nomes[l.procedencia]}
                          </label>
                        ))}
                      {s.alocacoes.length > 0 && (
                        <input
                          name="motivo"
                          className={campo}
                          required
                          minLength={5}
                          maxLength={500}
                          aria-label="Justificativa da alocação"
                          placeholder="Justificativa da alocação"
                        />
                      )}
                      <button className="btn">
                        {s.alocacoes.length ? "Salvar retificação" : "Confirmar alocação"}
                      </button>
                    </form>
                  </details>
                )}
              </article>
            ))}
          </>
        )}
      </fieldset>
    </details>
  );
}
