"use client";
import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

type Produto = {
  id: string;
  codigo: string;
  nome: string;
  un: string;
  ncm: string | null;
  gtin: string | null;
};
type Item = {
  item: string;
  nome: string;
  codigo: string;
  gtin: string | null;
  ncm: string | null;
  unidade: string;
  quantidade: string;
  unitario: string;
  valor: string;
  tributavel: (string | null)[];
  xml: string;
  erro: string | null;
  vinculo: { produto: Produto; fator: string } | null;
  rateio: Record<string, string | null> | null;
  convertida: string | null;
  custo: string | null;
  por_unidade: string | null;
  credito_hipotetico: { valor: string } | null;
};
type Estado = {
  token: string;
  fornecedor: string;
  parceiros: { nome: string }[];
  empresa: string | null;
  bloqueio: string | null;
  estrutura: string;
  xsd: string;
  autenticidade: string;
  avisos: string[];
  itens: Item[];
  cobertos: number;
  catalogo: Produto[];
  parcelas: { numero: string; vencimento: string; valor: string }[];
  pagamentos: string[];
  totais: string[];
  calculado: string | null;
  total: string | null;
  aprovado: boolean;
  completo: boolean;
  historico: {
    seq: number;
    instante: string;
    autor: string;
    acao: string;
    motivo: string;
    vinculo: Item["vinculo"];
    chave: string[] | null;
  }[];
};
const button =
  "rounded-lg bg-teal-900 px-3 py-2 font-semibold text-white disabled:opacity-40";
const input =
  "max-w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2";
const br = (v?: string | null) => (v == null ? "—" : v.replace(".", ","));
const texto = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
function sugestoes(x: Item, p: Produto) {
  const m = [];
  if (x.codigo === p.codigo) m.push("código");
  if (p.gtin && [x.gtin, x.tributavel[3]].includes(p.gtin)) m.push("GTIN");
  if (texto(x.nome || "") === texto(p.nome)) m.push("descrição");
  if (x.ncm && x.ncm === p.ncm) m.push("NCM");
  return m.join(" + ");
}
async function consultar(
  hash: string,
  taxa: string,
  d?: Record<string, string>,
): Promise<Estado> {
  const { data, error } = await createClient().rpc("conciliar52", {
    p_hash: hash,
    p_decisao: d ?? null,
    p_taxa: taxa || null,
  });
  if (error) throw Error(error.message);
  return data;
}
export function Conciliacao({ hash }: { hash: string }) {
  const [aberto, abrir] = useState<number | null>(null);
  const [e, set] = useState<Estado>(),
    [erro, msg] = useState(""),
    [motivo, just] = useState(""),
    [busy, B] = useState(false),
    [taxa, T] = useState("");
  useEffect(() => {
    let vivo = true;
    consultar(hash, "")
      .then((x) => {
        if (vivo) set(x);
      })
      .catch(() => {
        if (vivo)
          msg("Não foi possível carregar a conciliação. Reabra o documento.");
      });
    return () => {
      vivo = false;
    };
  }, [hash]);
  if (!e) return <p role="status">{erro || "Conferindo evidências…"}</p>;
  const token = e.token;
  async function enviar(
    acao: string,
    campos: Record<string, string> = {},
    percentual = taxa,
  ) {
    if (busy) return;
    B(true);
    msg("");
    try {
      set(
        await consultar(
          hash,
          percentual,
          acao ? { acao, token, motivo, ...campos } : undefined,
        ),
      );
      abrir(null);
      T(percentual);
      just("");
    } catch (err) {
      msg(
        err instanceof Error
          ? err.message
          : "Reabra o documento para confirmar a decisão.",
      );
    } finally {
      B(false);
    }
  }
  const ok = !busy && motivo.trim().length >= 5 && !taxa;
  return (
    <section
      aria-label="Conciliação administrativa"
      className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-slate-900 [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl font-bold">Conciliação de compras</h3>
        <b className="rounded-full bg-amber-100 px-3 py-1 text-amber-950">
          Homologação · lançamento real bloqueado
        </b>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Fornecedor", e.fornecedor],
          ["Itens conciliados", e.cobertos + " de " + e.itens.length],
          [
            "Revisão administrativa",
            e.aprovado
              ? "Aprovada"
              : e.completo
                ? "Pronta para revisão"
                : "Pendente",
          ],
        ].map(([k, v]) => (
          <div className="rounded-lg bg-white p-3" key={k}>
            <p>{k}</p>
            <strong className="text-lg">{v}</strong>
          </div>
        ))}
      </div>
      <p>
        Empresa · {e.empresa ?? "Documento ausente"} | Cadastro ·{" "}
        {e.parceiros.map((p) => p.nome).join(" / ") || "Sem correspondência"}
      </p>
      {e.bloqueio && (
        <p className="rounded-lg bg-rose-100 p-3 font-bold text-rose-900">
          {e.bloqueio} · somente revisão documentada
        </p>
      )}
      <p>
        {e.estrutura}
        <br />
        XSD · {e.xsd}
        <br />
        Autenticidade · {e.autenticidade}
      </p>
      <p className="font-semibold">
        Consistência documental ·{" "}
        {e.avisos.length
          ? e.avisos.join(" • ")
          : "Sem divergência nos campos conferidos"}
      </p>
      <p>
        Nota R$ {br(e.total)} · Composição simples R$ {br(e.calculado)} ·
        Duplicatas {e.parcelas.length || "não informadas"}
      </p>
      {e.parcelas.map((p, n) => (
        <p key={n}>
          #{p.numero} · {p.vencimento} · R$ {br(p.valor)}
        </p>
      ))}
      <details>
        <summary>Tributos, totais e condições de pagamento do XML</summary>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all">
          {[...e.totais, ...e.pagamentos].join("\n")}
        </pre>
      </details>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(ev) => {
          ev.preventDefault();
          void enviar(
            "",
            {},
            String(new FormData(ev.currentTarget).get("taxa")).replace(
              ",",
              ".",
            ),
          );
        }}
      >
        <label>
          Crédito hipotético (%){" "}
          <input
            className={input + " w-28"}
            name="taxa"
            inputMode="decimal"
            placeholder="Opcional"
          />
        </label>
        <button className={button} disabled={busy}>
          Simular
        </button>
        <button
          type="reset"
          className="underline"
          disabled={busy}
          onClick={() => enviar("", {}, "")}
        >
          Atualizar sem hipótese
        </button>
      </form>
      <p>
        Estimativa pelo valor das mercadorias e maiores restos. Sem redução por
        créditos. A classificação da entrada exige análise própria.{" "}
        {taxa &&
          "Simulação de " +
            br(taxa) +
            "% ativa. Limpe a hipótese para decidir."}
      </p>
      <label className="block font-semibold">
        Justificativa para cada decisão
        <input
          className={input + " mt-1 block w-full font-normal"}
          value={motivo}
          onChange={(ev) => just(ev.target.value)}
          maxLength={500}
          placeholder="Informe a evidência ou o motivo da revisão (mínimo 5 caracteres)"
        />
      </label>
      {erro && (
        <p role="alert" className="text-rose-900">
          {erro}
        </p>
      )}
      {e.itens.map((x, n) => (
        <article
          key={n + token}
          className="min-w-0 space-y-2 rounded-lg bg-white p-3"
        >
          <h4 className="font-bold">
            {x.item} · {x.codigo} · {x.nome}
          </h4>
          <p>
            {br(x.quantidade)} {x.unidade} × R$ {br(x.unitario)} = R${" "}
            {br(x.valor)} · GTIN {x.gtin || "—"} · NCM {x.ncm || "—"}
          </p>
          <p>
            Tributável (unidade, quantidade, preço, GTIN) ·{" "}
            {x.tributavel.map((y) => y ?? "—").join(" / ")}
          </p>
          {x.vinculo && (
            <p>
              Interno · {x.vinculo.produto.codigo} · {x.vinculo.produto.nome} ·
              fator {br(x.vinculo.fator)} · {br(x.convertida)}{" "}
              {x.vinculo.produto.un}
            </p>
          )}
          {x.erro ? (
            <p className="font-semibold text-amber-900">{x.erro}</p>
          ) : (
            <p className="font-semibold text-teal-900">
              Estimativa R$ {br(x.custo)} · R$ {br(x.por_unidade)} por{" "}
              {x.vinculo?.produto.un} · Crédito hipotético{" "}
              {br(x.credito_hipotetico?.valor)}
            </p>
          )}
          {x.rateio && (
            <p>
              Rateio ·{" "}
              {Object.entries(x.rateio)
                .filter(([k]) => !k.startsWith("fonte_"))
                .map(
                  ([k, v]) =>
                    k + " " + br(v) + " (" + x.rateio?.["fonte_" + k] + ")",
                )
                .join(" / ")}
            </p>
          )}
          {!e.bloqueio && (
            <details
              open={aberto === n}
              onToggle={(ev) => {
                if (ev.currentTarget.open) abrir(n);
                else abrir((v) => (v === n ? null : v));
              }}
            >
              <summary className="cursor-pointer font-semibold text-teal-800">
                {x.vinculo
                  ? "Retificar associação"
                  : "Revisar sugestões e associar"}
              </summary>
              <p>
                As sugestões não selecionam produtos. Informe quantas unidades
                internas correspondem a uma unidade comercial.
              </p>
              <form
                className="mt-2 flex flex-wrap gap-2"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  const f = new FormData(ev.currentTarget);
                  void enviar("vincular", {
                    item: x.item,
                    produto: String(f.get("produto")),
                    fator: String(f.get("fator")).replace(",", "."),
                  });
                }}
              >
                <select
                  className={input + " w-full"}
                  name="produto"
                  aria-label="Produto interno"
                  required
                  defaultValue=""
                >
                  <option value="">Escolha o produto interno</option>
                  {aberto === n &&
                    e.catalogo
                      .map((p) => ({ p, s: sugestoes(x, p) }))
                      .sort((a, b) => b.s.length - a.s.length)
                      .map(({ p, s }) => (
                        <option key={p.id} value={p.id}>
                          {s ? "Sugestão por " + s + " · " : ""}
                          {p.codigo} · {p.nome} ({p.un}) ·{" "}
                          {p.ncm || "NCM pendente"}
                        </option>
                      ))}
                </select>
                <input
                  className={input}
                  inputMode="decimal"
                  name="fator"
                  aria-label="Fator"
                  required
                  placeholder="Fator por unidade do XML"
                />
                <button className={button} disabled={!ok}>
                  Registrar versão
                </button>
              </form>
            </details>
          )}
          <details>
            <summary>Árvore XML do item</summary>
            <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all">
              {x.xml}
            </pre>
          </details>
        </article>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          disabled={!ok || !e.completo || e.aprovado}
          onClick={() => enviar("aprovar")}
        >
          Aprovar conciliação
        </button>
        <button
          className={button}
          disabled={!ok}
          onClick={() => enviar("anotar")}
        >
          Registrar revisão e reabrir
        </button>
      </div>
      {e.aprovado &&
        !taxa &&
        !busy &&
        typeof window !== "undefined" &&
        ["localhost", "127.0.0.1"].includes(window.location.hostname) && (
          <Receber key={hash + e.token} hash={hash} estado={e} />
        )}
      <h4 className="font-bold">Histórico de decisões</h4>
      {e.historico.map((h) => (
        <div className="border-t border-slate-200 py-2" key={h.seq}>
          <b>
            #{h.seq} · {h.acao}
          </b>{" "}
          {h.chave?.slice(1).join(" / ")}{" "}
          {h.vinculo &&
            " → " + h.vinculo.produto.codigo + " × " + br(h.vinculo.fator)}{" "}
          · {h.motivo}
          <p className="text-sm">
            {h.instante} · {h.autor}
          </p>
        </div>
      ))}
    </section>
  );
}

type Previa53 = {
  identidade: { modelo: number; serie: number; emitente: string };
  previa: string;
  operacao?: string;
  lotes?: { id: string }[];
  linhas: {
    item: string;
    unitario_nota: string;
    unitario_lote: string;
    produto: string;
    lote: string;
    antes: number;
    depois: number;
    un: string;
    aquisicao: number;
    medio_anterior: number;
    medio_previsto: number;
  }[];
  compra: {
    total: number;
    documento: string;
    entrada: string;
    boletos: Estado["parcelas"];
  };
};
const reais = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const unitario = (valor: string) =>
  "R$ " + valor.replace(/(\.\d{2,}?)0+$/, "$1").replace(".", ",");
function Receber({ hash, estado }: { hash: string; estado: Estado }) {
  const [contagem, definir] = useState<Record<string, number>>({});
  const [plano, setPlano] = useState<Previa53>();
  const [erro, avisar] = useState("");
  const [busy, aguarde] = useState(false);
  const [pedido, guardar] = useState<Record<string, unknown>>();
  async function executar(
    recebimento: Record<string, unknown>,
    previa: string | null,
  ) {
    aguarde(true);
    avisar("");
    try {
      const { data, error } = await createClient().rpc("receber53", {
        p_hash: hash,
        p_recebimento: recebimento,
        p_previa: previa,
      });
      if (error) throw new Error(error.message);
      guardar(recebimento);
      setPlano(data);
    } catch (ex) {
      setPlano(undefined);
      avisar(
        ex instanceof Error
          ? ex.message
          : "Confira a conexão e consulte a compra antes de repetir.",
      );
    } finally {
      aguarde(false);
    }
  }
  return (
    <section className="rounded-xl border border-teal-200 bg-white p-4 space-y-3">
      <h4 className="font-bold text-teal-900">
        Recebimento físico · laboratório descartável
      </h4>
      <p>
        Somente revenda integral de terceiros. Confira os lotes e as duplicatas.
        XSD e autenticidade pendentes.
      </p>
      {erro && (
        <p role="alert" className="text-red-800">
          {erro}
        </p>
      )}
      {!plano ? (
        <form
          className="space-y-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            const f = new FormData(ev.currentTarget);
            void executar(
              {
                token: estado.token,
                entrada: f.get("entrada"),
                situacao: f.get("situacao"),
                destino: f.get("destino"),
                motivo: f.get("motivo"),
                parcelas_aprovadas: f.has("aceite"),
                itens: estado.itens.map((i) => ({
                  item: i.item,
                  lotes: f.getAll("lote" + i.item).map((lote, n) => ({
                    lote,
                    quantidade: String(f.getAll("q" + i.item)[n]).replace(
                      ",",
                      ".",
                    ),
                  })),
                })),
              },
              null,
            );
          }}
        >
          <fieldset disabled={busy} className="flex flex-wrap gap-3">
            <label>
              Entrada{" "}
              <input required name="entrada" type="date" className={input} />
            </label>
            <select
              required
              aria-label="Situação"
              name="situacao"
              className={input}
            >
              <option value="">Situação</option>
              <option value="integral">Integral</option>
              <option>Parcial</option>
              <option>Cancelamento</option>
              <option>Devolução</option>
            </select>
            <select
              required
              aria-label="Destino"
              name="destino"
              className={input}
            >
              <option value="">Destino</option>
              <option value="revenda">Revenda</option>
              <option>Imobilizado</option>
              <option>Consumo na produção</option>
            </select>
            {estado.itens.map((i) => (
              <div key={i.item} className="flex flex-wrap gap-3 w-full">
                <b>
                  Item {i.item} · {i.vinculo?.produto.nome} · Esperado{" "}
                  {br(i.convertida)} {i.vinculo?.produto.un}
                </b>
                {Array.from({ length: contagem[i.item] ?? 1 }, (_, n) => (
                  <div key={n} className="flex flex-wrap gap-3 w-full">
                    <label>
                      Recebido{" "}
                      <input
                        required
                        inputMode="decimal"
                        name={"q" + i.item}
                        className={input}
                      />
                    </label>
                    <label>
                      Lote físico{" "}
                      <input
                        required
                        name={"lote" + i.item}
                        className={input}
                      />
                    </label>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={(contagem[i.item] ?? 1) >= 100}
                  onClick={() =>
                    definir({
                      ...contagem,
                      [i.item]: (contagem[i.item] ?? 1) + 1,
                    })
                  }
                >
                  Adicionar lote
                </button>
                {contagem[i.item] > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      definir({ ...contagem, [i.item]: contagem[i.item] - 1 })
                    }
                  >
                    Remover último lote
                  </button>
                )}
              </div>
            ))}
            <label>
              Registro da conferência{" "}
              <input required name="motivo" minLength={5} className={input} />
            </label>
            <label>
              <input required name="aceite" type="checkbox" /> Aprovo as
              duplicatas documentadas e confirmo que não houve pagamento ou
              evento posterior
            </label>
            <button className={button}>Conferir impactos</button>
          </fieldset>
        </form>
      ) : (
        <div className="space-y-2">
          <b>
            {plano.operacao
              ? "Compra registrada no laboratório"
              : "Prévia de entrada"}{" "}
            · NF {plano.compra.documento} · Modelo {plano.identidade.modelo} ·
            Série {plano.identidade.serie} · {estado.parceiros[0]?.nome} ·{" "}
            {plano.identidade.emitente}
          </b>
          {plano.linhas.map((l) => (
            <p key={l.item + "/" + l.lote}>
              Item {l.item} · Unitário da nota {unitario(l.unitario_nota)} ·
              Unitário do lote {unitario(l.unitario_lote)} · {l.produto} · Lote{" "}
              {l.lote} · Saldo {l.antes} → {l.depois} {l.un} · Aquisição{" "}
              {reais.format(l.aquisicao)} · Custo médio{" "}
              {unitario(String(l.medio_anterior))} →{" "}
              {unitario(String(l.medio_previsto))}
            </p>
          ))}
          <p>
            Estoque e obrigação com fornecedor ·{" "}
            {reais.format(plano.compra.total)} · Sem baixa ou crédito fiscal
          </p>
          {plano.compra.boletos.map((b) => (
            <p key={b.numero}>
              Parcela {b.numero} · {b.vencimento} · R$ {br(b.valor)}
            </p>
          ))}
          {plano.operacao ? (
            <p>
              Compra {plano.operacao} · Lotes internos{" "}
              {plano.lotes?.map((l) => l.id).join(", ")}
            </p>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPlano(undefined)}
              >
                Voltar à conferência
              </button>{" "}
              <button
                type="button"
                className={button}
                disabled={busy || !pedido}
                onClick={() => pedido && executar(pedido, plano.previa)}
              >
                Confirmar compra fictícia
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
