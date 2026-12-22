"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const componentes: Record<string, string> = {
  racao: "Ração",
  mao_de_obra: "Mão de obra",
  energia: "Energia elétrica",
  medicamentos: "Medicamentos",
  insumos: "Insumos",
  manutencao: "Manutenção",
  depreciacao: "Depreciação",
  indiretas: "Despesas indiretas",
};
const etapas: Record<string, string> = {
  alevino: "Alevino",
  juvenil: "Juvenil",
  adulto: "Adulto",
  nao_aplicavel: "Não aplicável",
  pendente: "Pendente",
};
const origens: Record<string, string> = {
  propria: "Produção própria",
  terceiros: "Revenda",
  conjunto: "Conjunto dos lotes",
  pendente: "Origem pendente",
};
const medidas: Record<string, string> = {
  unidade: "Unidade",
  kg: "Kg",
  centena: "Centena",
  milheiro: "Milheiro",
  embalagem: "Embalagem",
};
type Produto = { id: string; codigo: string; nome: string; unidade: string; classe: string };
type Valores = Record<string, string>;
type Config = {
  classe: string;
  fonte: string;
  perdas: string;
  fatores: Valores;
  producao: Record<string, { valor: string; criterio: string; fonte: string }>;
};
type Lote = {
  id: string;
  ordem: number;
  origem: string;
  quantidade: string;
  perdida: string;
  util: string;
  total: string;
  atribuido: string;
  segregado: string;
  medidas: Valores;
  producao: Valores;
  valor_movimento: string;
  perdas: { tipo: string; causa: string; quantidade: string }[];
  aquisicao?: {
    pendencia: string;
    rateio: Valores;
    residuo: string;
    tributos?: { tributo: string; simulado: string; credito: string; recuperacao: string }[];
  };
};
type Registro = {
  id: string;
  versao: number;
  instante: string;
  justificativa: string;
  memoria: {
    produto: string;
    codigo: string;
    unidade: string;
    categoria: string;
    medio: string;
    config: Config;
    pendencias: string[];
    resumo?: { origem: string; quantidade: string; custo: string; medidas: Valores }[];
    lotes: Lote[];
  };
};
type Painel = { lotes: Lote[]; historico: Registro[] };
const fmt = (s?: string | null) => (s == null ? "—" : s.replace(/(\.\d\d)0+$/, "$1").replace(".", ","));
const botao = "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white";
function Conversao({ valores }: { valores?: Valores }) {
  return (
    <div className="grid grid-cols-2 gap-2 text-xs md:grid-cols-5">
      {Object.entries(medidas).map(([k, v]) => (
        <div key={k}>
          {v}
          <b className="block text-sm">{fmt(valores?.[k])}</b>
        </div>
      ))}
    </div>
  );
}
function Relatorio({ r }: { r: Registro }) {
  const m = r.memoria;
  return (
    <article
      id="relatorio-custos"
      className="grid min-w-0 gap-3 rounded-xl border bg-white p-4 text-sm tabular-nums text-slate-800"
    >
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
          Comparativo gerencial · v{r.versao} · {new Date(r.instante).toLocaleString("pt-BR")}
        </p>
        <h3 className="mt-1 text-lg font-bold">
          {m.produto} · {etapas[m.config.classe]}
        </h3>
        <p>
          {m.codigo} · Cadastro em {m.unidade} · Custo médio operacional de referência R$ {fmt(m.medio)}
        </p>
        <p className="mt-1 text-xs">
          Histórico dos lotes de entrada · Perdas{" "}
          {m.config.perdas === "absorver"
            ? "absorvidas pelas unidades aproveitáveis"
            : "segregadas pelo custo proporcional"}{" "}
          · Valores em reais
        </p>
      </header>
      {m.pendencias.map((p, i) => (
        <b key={i} className="break-words rounded bg-amber-50 p-2 text-amber-900">
          {p}
        </b>
      ))}
      {m.resumo && (
        <div className="grid gap-2 rounded-lg bg-teal-50 p-3 text-teal-950">
          {m.resumo.map((x) => (
            <div className="border-b border-teal-100 pb-2 last:border-0" key={x.origem}>
              <p className="mb-1 font-semibold">
                {origens[x.origem]} · {fmt(x.quantidade)} aproveitáveis · R$ {fmt(x.custo)} atribuídos
              </p>
              <Conversao valores={x.medidas} />
            </div>
          ))}
        </div>
      )}
      <p className="text-xs">
        — indica dado ausente ou conversão sem fator. Os valores são históricos e não substituem o custo
        do estoque atual.
      </p>
      {m.lotes.map((l) => (
        <section key={l.id} className="grid gap-2 rounded-lg border p-3">
          <h4 className="font-bold">
            Lote {l.ordem} · {origens[l.origem]} ·{" "}
            {l.origem === "propria"
              ? "Estimativa"
              : l.total
                ? "Aquisição registrada"
                : "Validação pendente"}
          </h4>
          <p>
            Entrada {fmt(l.quantidade)} · Perdas {fmt(l.perdida)} · Aproveitável {fmt(l.util)} ·
            Movimento registrado R$ {fmt(l.valor_movimento)}
          </p>
          {l.perdas.map((x, i) => (
            <p key={i} className="text-amber-800">
              {x.tipo} · {x.causa} · {fmt(x.quantidade)}
            </p>
          ))}
          {l.producao && (
            <p className="text-xs">
              {Object.entries(l.producao)
                .map(([k, v]) => componentes[k] + " " + fmt(v))
                .join(" · ")}
            </p>
          )}
          {l.aquisicao && (
            <div className="rounded-lg bg-slate-50 p-2">
              {l.aquisicao.pendencia ? (
                <p>{l.aquisicao.pendencia}</p>
              ) : (
                <>
                  <p>
                    Composição explicativa ·{" "}
                    {Object.entries(l.aquisicao.rateio)
                      .map(([k, v]) => k + " " + fmt(v))
                      .join(" · ")}{" "}
                    · Diferença de rateio {fmt(l.aquisicao.residuo)}
                  </p>
                  {l.aquisicao.tributos?.map((t) => (
                    <p key={t.tributo}>
                      {t.tributo} · Simulado {fmt(t.simulado)} · Crédito potencial {fmt(t.credito)} ·{" "}
                      {t.recuperacao.replaceAll("_", " ")}
                    </p>
                  )) ?? (
                    <p className="text-amber-800">Tratamento tributário pendente de simulação válida</p>
                  )}
                  <p className="text-xs">Tributos e créditos apresentados à parte, sem compensação.</p>
                </>
              )}
            </div>
          )}
          <p className="font-medium">
            Composto {fmt(l.total)} · Segregado {fmt(l.segregado)} · Atribuído {fmt(l.atribuido)} · Por{" "}
            {m.unidade} {fmt(l.medidas?.cadastro)}
          </p>
          <details>
            <summary>Conversões e origem do lote</summary>
            <Conversao valores={l.medidas} />
            <p>{l.id}</p>
          </details>
        </section>
      ))}
      <p>
        Fonte · {m.config.fonte} · Justificativa · {r.justificativa}
      </p>
      <details>
        <summary>Memória completa, referências e critérios</summary>
        <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(r, null, 2)}</pre>
      </details>
    </article>
  );
}

export function Custos() {
  const [produtos, listar] = useState<Produto[]>(),
    [id, selecionar] = useState(""),
    [p, set] = useState<Painel>(),
    [r, ver] = useState<Registro>(),
    [erro, avisar] = useState(""),
    [busy, travar] = useState(false);
  const produto = produtos?.find((x) => x.id === id),
    anterior = p?.historico[0],
    cfg = anterior?.memoria.config,
    propria = p?.lotes.some((l) => l.origem === "propria");
  async function executar(prod: string, f?: FormData) {
    travar(true);
    avisar("");
    ver(undefined);
    try {
      const db = createClient();
      if (f) {
        const ler = (k: string) => String(f.get(k) ?? "").trim(),
          numero = (k: string) => ler(k).replace(",", ".");
        const config = {
          classe: ler("classe"),
          fonte: ler("fonte"),
          perdas: ler("perdas"),
          fatores: Object.fromEntries(
            ["unidades", "kg", "embalagens"].filter((k) => ler(k)).map((k) => [k, numero(k)]),
          ),
          producao: propria
            ? Object.fromEntries(
                Object.keys(componentes).map((k) => [
                  k,
                  { valor: numero(k) || null, criterio: ler(k + "_criterio"), fonte: ler(k + "_fonte") },
                ]),
              )
            : {},
        };
        const { data, error } = await db.rpc("registrar_custo_gerencial", {
          p_produto: prod,
          p_config: config,
          p_justificativa: ler("motivo"),
          p_anterior: anterior?.id ?? null,
        });
        if (error) throw error;
        ver(data);
        if (produtos) listar(produtos.map((x) => (x.id === prod ? { ...x, classe: config.classe } : x)));
      } else {
        set(undefined);
        selecionar(prod);
      }
      const { data, error } = await db.rpc("painel_custos_gerenciais", { p_produto: prod || null });
      if (error) throw error;
      if (!prod) listar(data.produtos);
      else set(data);
    } catch (e) {
      avisar(
        e && typeof e === "object" && "message" in e ? String(e.message) : "Erro ao consultar custos.",
      );
    } finally {
      travar(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      id="custos-gerenciais"
      className="my-3 grid min-w-0 gap-3 rounded-xl border bg-slate-50 p-4 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Custos por procedência</h2>
        <button type="button" className={botao} onClick={() => executar("")}>
          {produtos ? "Atualizar produtos" : "Abrir custos gerenciais"}
        </button>
      </div>
      <p>
        Homologação · Todos os lotes de entrada do produto. Simule sem movimentar estoque ou modificar o
        custo médio.
      </p>
      {erro && (
        <p role="alert" className="text-red-700">
          {erro}
        </p>
      )}
      {produtos && (
        <select
          className="input"
          aria-label="Produto para custos"
          value={id}
          onChange={(e) => executar(e.target.value)}
        >
          <option value="">Escolha um produto</option>
          {produtos.map((x) => (
            <option key={x.id} value={x.id}>
              {x.codigo} · {x.nome} · {etapas[x.classe] ?? "Sem classificação"}
            </option>
          ))}
        </select>
      )}
      {p && produto && (
        <>
          <select
            className="input"
            aria-label="Histórico de custos"
            value={r?.id ?? ""}
            onChange={(e) => ver(p.historico.find((x) => x.id === e.target.value))}
          >
            <option value="">Versões preservadas</option>
            {p.historico.map((x) => (
              <option value={x.id} key={x.id}>
                v{x.versao} · {new Date(x.instante).toLocaleString("pt-BR")} · {x.justificativa}
              </option>
            ))}
          </select>
          <details key={id + anterior?.id} open={!anterior}>
            <summary className="cursor-pointer font-semibold">
              Compor nova versão · {p.lotes.length} lotes · {produto.unidade}
            </summary>
            <form
              className="mt-3 grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void executar(id, new FormData(e.currentTarget));
              }}
            >
              <div className="grid gap-2 md:grid-cols-2">
                <label>
                  Fase biológica
                  <select className="input" name="classe" required defaultValue={cfg?.classe ?? ""}>
                    <option value="">Selecionar</option>
                    {Object.entries(etapas).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Perdas registradas
                  <select className="input" name="perdas" required defaultValue={cfg?.perdas ?? ""}>
                    <option value="">Selecionar</option>
                    <option value="absorver">Absorver nas unidades aproveitáveis</option>
                    <option value="segregar">Segregar valor proporcional</option>
                  </select>
                </label>
              </div>
              <input
                className="input"
                required
                name="fonte"
                placeholder="Fonte da classificação e das conversões"
                defaultValue={cfg?.fonte}
              />
              <p>
                Conversões opcionais por uma medida cadastrada ({produto.unidade}). Exemplo para 100
                unidades por embalagem, informe 0,01 embalagem por unidade. Deixe em branco se
                desconhecido.
              </p>
              <div className="grid gap-2 md:grid-cols-3">
                {[
                  ["unidades", "Unidades físicas"],
                  ["kg", "Quilogramas"],
                  ["embalagens", "Embalagens"],
                ].map(([k, v]) =>
                  (k === "unidades" && ["unidade", "milheiro"].includes(produto.unidade)) ||
                  (k === "kg" && produto.unidade === "kg") ||
                  (k === "embalagens" && produto.unidade === "saco") ? null : (
                    <label key={k}>
                      {v}
                      <input
                        className="input"
                        inputMode="decimal"
                        name={k}
                        defaultValue={cfg?.fatores[k]}
                      />
                    </label>
                  ),
                )}
              </div>
              {propria && (
                <>
                  <h3 className="font-semibold">Estimativas dos lotes próprios</h3>
                  <p>
                    Informe totais em reais para todo o conjunto próprio e uma referência única por
                    parcela. Não repita valores do movimento, da compra ou do prejuízo. Campo vazio gera
                    pendência. Informe zero apenas quando confirmado.
                  </p>
                  {Object.entries(componentes).map(([k, v]) => (
                    <div className="grid items-center gap-2 md:grid-cols-4" key={k}>
                      <b>{v}</b>
                      <input
                        className="input"
                        inputMode="decimal"
                        name={k}
                        aria-label={v}
                        placeholder="Valor"
                        defaultValue={cfg?.producao[k]?.valor ?? ""}
                      />
                      <select
                        name={k + "_criterio"}
                        className="input"
                        aria-label={"Rateio " + v}
                        defaultValue={cfg?.producao[k]?.criterio ?? ""}
                      >
                        <option value="">Ratear por</option>
                        <option value="quantidade">Quantidade inicial</option>
                        <option value="igual">Partes iguais</option>
                      </select>
                      <input
                        name={k + "_fonte"}
                        className="input"
                        placeholder="Fonte da parcela"
                        aria-label={"Fonte " + v}
                        defaultValue={cfg?.producao[k]?.fonte}
                      />
                    </div>
                  ))}
                </>
              )}
              <input
                className="input"
                name="motivo"
                required
                minLength={5}
                placeholder="Justificativa da versão"
              />
              <button className={botao}>Registrar versão gerencial</button>
            </form>
          </details>
          {r && <Relatorio r={r} />}
        </>
      )}
    </fieldset>
  );
}
