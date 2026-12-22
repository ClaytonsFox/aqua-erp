"use client";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const referencias: Record<string, string> = {
  historico: "Histórico por lote",
  periodo: "Histórico por período",
  medio: "Média operacional",
  reposicao: "Reposição documentada",
  producao: "Produção estimada",
  projetado: "Custo projetado",
};
const metodos: Record<string, string> = {
  markup: "Markup sobre custo",
  margem: "Margem sobre receita",
  contribuicao: "Margem de contribuição",
};
const unidades: Record<string, string> = {
  unidade: "Unidade",
  centena: "Centena",
  milheiro: "Milheiro",
  kg: "Quilograma",
  embalagem: "Embalagem",
};
const despesas: Record<string, string> = {
  comissao: "Comissão por pedido (R$)",
  comissao_pct: "Comissão (%)",
  milheiro: "Comissão por milheiro (R$)",
  comercial: "Despesas por pedido (R$)",
  comercial_pct: "Despesas comerciais (%)",
  logistica: "Entrega por pedido (R$)",
  fixas: "Fixas comerciais alocadas (R$)",
  tributos_pct: "Tributos simulados (%)",
};
const campos: Record<string, string> = {
  min: "De",
  max: "Até",
  volume: "Volume",
  alvo: "Meta (%)",
  desconto: "Desconto (%)",
};
const br = (x?: string | null) => (x == null ? "—" : x.replace(/(\.\d{2,}?)0+$/, "$1").replace(".", ","));
const botao = "rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white";
type Produto = { id: string; codigo: string; nome: string; unidade: string; classe: string };
type Valores = Record<string, string>;
type Faixa = {
  entrada: Valores;
  pendencias: string[];
  sugerido: string;
  zero: string;
  equilibrio: string;
  limite: string;
  promocional: string;
  margem: string;
  margem_contribuicao: string;
  abaixo_zero: boolean;
  abaixo_equilibrio: boolean;
  tabela: Valores;
  variaveis: string;
  fixas: string;
  taxas: string;
  resultado: string;
};
type Cenario = {
  id: string;
  versao: number;
  instante: string;
  memoria: {
    config: Valores;
    versao_custo: number;
    nome: string;
    unidade: string;
    custo: string;
    saldo: string;
    pendencias: string[];
    linhas: Faixa[];
    completo: boolean;
  };
};
type Painel = {
  custo: string;
  versao: number;
  medio: string;
  lotes: {
    id: string;
    ordem: number;
    origem: string;
    disponivel: string;
    data: string;
    inseguro: boolean;
  }[];
  historico: Cenario[];
};
function Resultado({ r, atual }: { r: Cenario; atual: boolean }) {
  const m = r.memoria,
    c = m.config;
  return (
    <article className="grid min-w-0 gap-3 rounded-xl border bg-white p-4 text-sm text-slate-800 tabular-nums">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
          {c.canal} · {metodos[c.metodo]} · Simulação v{r.versao}
        </p>
        <h3 className="my-1 text-lg font-bold">
          {c.nome} · {m.nome}
        </h3>
        <p>
          {referencias[c.referencia]} v{m.versao_custo} · R$ {br(m.custo)} por {m.unidade} · Saldo
          selecionado {br(m.saldo)}
        </p>
        <p className="text-xs">
          Vigência {c.inicio} a {c.fim} · {c.fonte} · {c.fonte_tributos}
        </p>
      </header>
      {!atual && (
        <b className="rounded bg-amber-50 p-2 text-amber-900">
          Memória histórica desatualizada. Faça nova simulação.
        </b>
      )}
      {!m.completo && (
        <b className="text-amber-900">Cenário incompleto · sem recomendação consolidada</b>
      )}
      {m.pendencias.map((x) => (
        <p className="text-amber-800" key={x}>
          {x}
        </p>
      ))}
      {atual &&
        m.linhas.map((l, i) => (
          <section key={i} className="grid gap-2 rounded-lg border p-3">
            <h4 className="font-bold">
              {unidades[c.medida]} · Faixa {br(l.entrada.min)} a {br(l.entrada.max)} · Volume{" "}
              {br(l.entrada.volume)} · Meta {br(l.entrada.alvo)}%
            </h4>
            {l.pendencias.length ? (
              <p className="text-amber-800">{l.pendencias.join(" · ")}</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-teal-50 p-3 text-teal-950">
                  {[
                    ["Sugerido", l.sugerido],
                    ["Com desconto de " + br(l.entrada.desconto) + "%", l.promocional],
                    ["Contribuição zero", l.zero],
                    ["Equilíbrio com fixas", l.equilibrio],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <div className="text-xs">{k}</div>
                      <b className="text-lg">R$ {br(v)}</b>
                    </div>
                  ))}
                </div>
                <div>
                  Margem estimada <b>{br(l.margem)}%</b> · Contribuição{" "}
                  <b>{br(l.margem_contribuicao)}%</b> · Resultado <b>R$ {br(l.resultado)}</b>
                </div>
                <p>Desconto máximo até contribuição zero · {br(l.limite)}%</p>
                {l.abaixo_equilibrio && (
                  <b className="text-amber-800">
                    {l.abaixo_zero
                      ? "O desconto gera contribuição negativa."
                      : "O preço não cobre todas as despesas fixas alocadas."}
                  </b>
                )}
                <p className="mt-1 text-xs font-semibold">
                  Equivalências do sugerido no mesmo volume físico (R$)
                </p>
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                  {Object.entries(unidades).map(([k, v]) => (
                    <div key={k} className="break-all rounded bg-slate-50 p-2 text-xs">
                      {v}
                      <b className="block text-sm">{br(l.tabela[k])}</b>
                    </div>
                  ))}
                </div>
                <p className="text-xs">
                  Variáveis em reais {br(l.variaveis)} · Fixas {br(l.fixas)} · Fração da receita{" "}
                  {br(l.taxas)}
                </p>
              </>
            )}
          </section>
        ))}
      <p className="text-xs">
        Simulação sem atualização de preço comercial. Traço indica conversão indisponível.
      </p>
      <details>
        <summary>Fontes, lotes e memória numérica</summary>
        <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(r, null, 2)}</pre>
      </details>
    </article>
  );
}

export function Precos() {
  const editor = useRef<HTMLDetailsElement>(null);
  const [lista, listar] = useState<Produto[]>(),
    [p, set] = useState<Painel>(),
    [id, escolher] = useState(""),
    [ref, trocar] = useState(""),
    [n, quantidade] = useState(1),
    [ids, comparar] = useState<string[]>([]),
    [validos, validar] = useState<boolean[]>([]),
    [busy, travar] = useState(false),
    [erro, avisar] = useState("");
  const produto = lista?.find((x) => x.id === id);
  async function executar(prod: string, f?: FormData, selecao?: string[]) {
    travar(true);
    avisar("");
    try {
      const db = createClient();
      async function rpc(nome: string, args: Record<string, unknown>) {
        const { data, error } = await db.rpc(nome, args);
        if (error) throw error;
        return data;
      }
      if (!prod) {
        listar((await rpc("painel_custos_gerenciais", { p_produto: null })).produtos);
        set(undefined);
        escolher("");
        comparar([]);
        return;
      }
      let escolha = selecao ?? [];
      if (f) {
        const ler = (k: string) => String(f.get(k) ?? "").trim();
        const numeros = (obj: Valores, prefixo = "") =>
          Object.fromEntries(Object.keys(obj).map((k) => [k, ler(prefixo + k).replace(",", ".")]));
        const config = {
          ...Object.fromEntries(f.entries()),
          ...numeros(despesas),
          informado: ler("informado").replace(",", "."),
          lotes: f.getAll("lotes"),
          validado: f.has("validado"),
          tributos_validados: f.has("tributos_validados"),
          sem_duplicidade: f.has("sem_duplicidade"),
          faixas: Array.from({ length: n }, (_, i) => numeros(campos, i + "-")),
        };
        const r = await rpc("simular_preco", {
          p_custo: p?.custo,
          p_config: config,
          p_anterior: p?.historico[0]?.id ?? null,
        });
        escolha = [r.id];
      }
      const painel: Painel = await rpc("painel_precos", { p_produto: prod });
      const atual = await Promise.all(
        escolha.map((x) => (x ? rpc("conferir_preco", { p_id: x }) : false)),
      );
      if (prod !== id) {
        trocar("");
        quantidade(1);
      }
      escolher(prod);
      set(painel);
      comparar(escolha);
      if (f && editor.current) editor.current.open = false;
      validar(atual);
    } catch (e) {
      avisar(
        e && typeof e === "object" && "message" in e
          ? String(e.message)
          : "Falha ao consultar simulações.",
      );
      comparar([]);
    } finally {
      travar(false);
    }
  }
  return (
    <fieldset
      id="precificacao"
      disabled={busy}
      className="my-3 grid min-w-0 gap-3 rounded-xl border bg-slate-50 p-4 text-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Formação de preços</h2>
        <button type="button" className={botao} onClick={() => executar("")}>
          {lista ? "Atualizar produtos" : "Abrir precificação"}
        </button>
      </header>
      <p>
        Homologação · Somente valores fictícios. O preço é calculado para o volume indicado em cada
        faixa.
      </p>
      {erro && (
        <p role="alert" className="text-red-700">
          {erro}
        </p>
      )}
      {lista && (
        <select
          className="input"
          aria-label="Produto para preço"
          value={id}
          onChange={(e) => executar(e.target.value)}
        >
          <option value="">Selecione o produto</option>
          {lista.map((x) => (
            <option key={x.id} value={x.id}>
              {x.codigo} · {x.nome} · {x.unidade}
            </option>
          ))}
        </select>
      )}
      {p && !p.custo && <p>Registre primeiro uma versão em Custos por procedência.</p>}
      {p?.custo && produto && (
        <>
          <details ref={editor} key={id} open={!ids.length}>
            <summary className="cursor-pointer font-bold">
              Simular cenário · Composição v{p.versao}
            </summary>
            <form
              className="mt-3 grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void executar(id, new FormData(e.currentTarget));
              }}
            >
              <div className="grid gap-2 md:grid-cols-3">
                <label>
                  Cenário
                  <input required className="input" name="nome" placeholder="Nome da simulação" />
                </label>
                <label>
                  Canal
                  <select required className="input" name="canal">
                    <option value="">Selecionar</option>
                    <option value="varejo">Varejo</option>
                    <option value="atacado">Atacado</option>
                  </select>
                </label>
                <label>
                  Medida de venda
                  <select className="input" name="medida" required>
                    <option value="">Selecionar</option>
                    {Object.entries(unidades).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Referência
                  <select
                    name="referencia"
                    className="input"
                    required
                    value={ref}
                    onChange={(e) => trocar(e.target.value)}
                  >
                    <option value="">Selecionar</option>
                    {Object.entries(referencias).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Vigência inicial
                  <input required type="date" name="inicio" className="input" />
                </label>
                <label>
                  Vigência final
                  <input required name="fim" type="date" className="input" />
                </label>
                {["reposicao", "projetado"].includes(ref) && (
                  <label>
                    Custo por {produto.unidade} (R$)
                    <input name="informado" inputMode="decimal" className="input" />
                  </label>
                )}
                {ref === "periodo" && (
                  <>
                    <label>
                      Entradas desde
                      <input required className="input" type="date" name="de" />
                    </label>
                    <label>
                      Entradas até
                      <input required className="input" type="date" name="ate" />
                    </label>
                  </>
                )}
              </div>
              {ref !== "periodo" ? (
                <div>
                  <b>Selecione os lotes disponíveis</b>
                  {p.lotes.map((l) => (
                    <label className="my-1 block" key={l.id}>
                      <input type="checkbox" name="lotes" value={l.id} disabled={l.inseguro} /> Lote{" "}
                      {l.ordem} ·{" "}
                      {l.origem === "propria"
                        ? "Produção própria"
                        : l.origem === "terceiros"
                          ? "Revenda"
                          : "Pendente"}{" "}
                      · {l.data} · Saldo {br(l.disponivel)} {produto.unidade}
                    </label>
                  ))}
                </div>
              ) : (
                <p>Serão considerados somente lotes disponíveis com entrada no período indicado.</p>
              )}
              <input
                className="input"
                name="fonte"
                placeholder="Documento, data e justificativa do custo"
              />
              <h3 className="font-semibold">Despesas adicionais de venda</h3>
              <p>
                Use zero somente quando confirmado. Não repita frete de compra, custos de produção ou
                outras parcelas já incorporadas. Valores por pedido são distribuídos pelo volume.
              </p>
              <div className="grid gap-2 md:grid-cols-4">
                {Object.entries(despesas).map(([k, v]) => (
                  <label key={k}>
                    {v}
                    <input className="input" name={k} inputMode="decimal" />
                  </label>
                ))}
              </div>
              <label>
                <input type="checkbox" name="logistica_tipo" value="entrega" /> A logística refere-se
                apenas à entrega ao cliente.
              </label>
              <label>
                <input type="checkbox" name="fixas_tipo" value="comerciais" /> As fixas são despesas
                comerciais adicionais alocadas ao pedido.
              </label>
              <input
                name="fonte_tributos"
                className="input"
                placeholder="Referência de validação dos tributos simulados"
              />
              <label>
                Método de formação
                <select className="input" name="metodo" required>
                  <option value="">Selecionar</option>
                  {Object.entries(metodos).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                Markup acrescenta a meta ao custo com fixas antes de cobrir taxas. Margem sobre receita
                inclui fixas. Contribuição considera apenas variáveis. O desconto incide depois da
                definição do sugerido.
              </p>
              {Array.from({ length: n }, (_, i) => (
                <div
                  key={i}
                  className="grid grid-cols-2 gap-2 rounded-lg border bg-white p-3 md:grid-cols-5"
                >
                  {Object.entries(campos).map(([k, v]) => (
                    <label key={k}>
                      {v}
                      <input className="input" inputMode="decimal" name={i + "-" + k} />
                    </label>
                  ))}
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className="btn"
                  disabled={n >= 40}
                  onClick={() => quantidade(n + 1)}
                >
                  Adicionar faixa
                </button>
                {n > 1 && (
                  <button className="btn" type="button" onClick={() => quantidade(n - 1)}>
                    Remover última
                  </button>
                )}
              </div>
              <label>
                <input type="checkbox" name="validado" /> Conferi os custos, a vigência, os lotes e as
                conversões.
              </label>
              <label>
                <input type="checkbox" name="sem_duplicidade" /> Conferi que as despesas de venda não
                duplicam custos.
              </label>
              <label>
                <input type="checkbox" name="tributos_validados" /> Validei a referência tributária
                fictícia para este cenário.
              </label>
              <button className={botao}>Simular e preservar cenário</button>
            </form>
          </details>
          {p.historico.length > 0 && (
            <>
              <div className="grid gap-2 md:grid-cols-2">
                {[0, 1].map((i) => (
                  <select
                    key={i}
                    className="input"
                    aria-label={"Cenário " + (i + 1)}
                    value={ids[i] ?? ""}
                    onChange={(e) =>
                      executar(
                        id,
                        undefined,
                        i ? [ids[0] ?? "", e.target.value] : [e.target.value, ids[1] ?? ""],
                      )
                    }
                  >
                    <option value="">{i ? "Comparar com outra versão" : "Abrir histórico"}</option>
                    {p.historico.map((x) => (
                      <option key={x.id} value={x.id}>
                        v{x.versao} · {x.memoria.config.nome} ·{" "}
                        {new Date(x.instante).toLocaleString("pt-BR")}
                      </option>
                    ))}
                  </select>
                ))}
              </div>
              <div
                id="comparacao-precos"
                className={
                  "grid min-w-0 gap-3 " + (ids.filter(Boolean).length === 2 ? "xl:grid-cols-2" : "")
                }
              >
                {ids.map((x, i) => {
                  const r = p.historico.find((h) => h.id === x);
                  return r ? <Resultado key={i} r={r} atual={validos[i]} /> : null;
                })}
              </div>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
