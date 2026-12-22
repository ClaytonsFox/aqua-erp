"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
type Config = {
  metodo: string;
  arredondamento: string;
  recuperacao: string;
  credito: string | null;
  tributo: string;
  codigo: string;
  componentes: Record<string, string>;
  condicao: string;
  beneficio: string;
};
type Modelo = {
  id: string;
  serie: string;
  versao: number;
  inicio: string;
  fim: string;
  contexto: Record<string, string>;
  tributos: Config[];
};
type Captura = {
  id: string;
  produto: string;
  tributo: string;
  modo: string;
  venda: string;
  versao: number;
  parametros: Record<string, string>;
};
type Linha = {
  produto: string;
  procedencia: string;
  lote: string;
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
};
type Registro = {
  id: string;
  criado: string;
  versao: number;
  memoria: {
    modelo: Modelo;
    modo: string;
    data: string;
    linhas: Linha[];
    bloqueios: string[];
    atendidos: number;
    esperados: number;
    soma_simulada: string | null;
    creditos_simulados: string | null;
  };
};
type Painel = {
  modelos: Modelo[];
  capturas: Captura[];
  pareceres: { id: string; modelo: string; aprovado: boolean }[];
  historico: Registro[];
};
const botao = "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white";
const br = (x: string | null) => (x == null ? "—" : x.replace(/(\.\d\d)0+$/, "$1").replace(".", ","));
function rotulo(c: Captura) {
  const p = c.parametros;
  return [
    c.produto,
    c.modo === "venda" ? "Venda " + c.venda : "Hipótese",
    p.operacao,
    p.uf_origem + " → " + p.uf_destino,
    c.tributo,
    p.data,
    "v" + c.versao,
    c.id.slice(0, 8),
  ].join(" · ");
}
function Memoria({ r }: { r: Registro }) {
  const m = r.memoria;
  return (
    <article id="memoria-bases" className="grid gap-3 rounded-xl border bg-white p-4 text-sm">
      <div>
        <p className="font-semibold uppercase tracking-wider text-blue-700">
          Composição de bases · {m.modo === "venda" ? "Venda documentada" : "Hipótese"} · {m.data}
        </p>
        <h3 className="mt-1 text-lg font-bold">
          {m.modelo.contexto.operacao} · {m.modelo.contexto.uf_origem} → {m.modelo.contexto.uf_destino} ·
          Modelo v{m.modelo.versao} · Memória v{r.versao}
        </h3>
        <p>Exercício fictício · Sem apuração de imposto devido ou apropriação de crédito</p>
      </div>
      <div
        className={
          "flex flex-wrap justify-between gap-2 rounded-lg p-3 font-semibold " +
          (m.bloqueios.length ? "bg-amber-50 text-amber-900" : "bg-teal-50 text-teal-900")
        }
      >
        <span>
          Itens × tributos · {m.atendidos} de {m.esperados}
        </span>
        {m.bloqueios.length ? (
          <span>Totalizações bloqueadas</span>
        ) : (
          <>
            <span>Soma simulada · {br(m.soma_simulada)}</span>
            <span>Créditos simulados · {br(m.creditos_simulados)}</span>
          </>
        )}
      </div>
      {m.bloqueios.map((b, i) => (
        <p key={i} className="break-words text-amber-800">
          {b.replaceAll("_", " ")}
        </p>
      ))}
      {m.linhas.map((l, i) => (
        <div key={i} className="rounded-lg border p-3">
          <b>
            {l.produto} · {l.tributo} ·{" "}
            {l.procedencia === "propria"
              ? "Produção própria"
              : l.procedencia === "terceiros"
                ? "Terceiros"
                : "Pendente"}
          </b>
          <p className="mb-2 break-all text-xs text-slate-600">
            Lote {l.lote} · {l.recuperacao.replaceAll("_", " ")}
          </p>
          <div className="grid grid-cols-2 gap-2 tabular-nums md:grid-cols-4 lg:grid-cols-7">
            {[
              ["Original", l.original],
              ["Redução", l.reducao_valor],
              ["Ajustada", l.ajustada],
              ["Bruto", l.bruto],
              ["Diferido", l.diferido],
              ["Simulado", l.simulado],
              ["Crédito", l.credito],
            ].map(([k, v]) => (
              <div key={k} className="break-all">
                <p className="text-xs text-slate-600">{k}</p>
                <b>{br(v)}</b>
              </div>
            ))}
          </div>
          <p className="text-amber-800">{l.motivos.join(" · ").replaceAll("_", " ")}</p>
        </div>
      ))}
      <p>— indica valor não calculado. Créditos são apresentados separadamente, sem compensação.</p>
      <details>
        <summary>Conciliação, fórmulas, parâmetros e pareceres</summary>
        <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(r, null, 2)}</pre>
      </details>
    </article>
  );
}
export function Bases() {
  const [painel, set] = useState<Painel>(),
    [id, selecionar] = useState(""),
    [resultado, ver] = useState<Registro>(),
    [erro, avisar] = useState(""),
    [busy, esperar] = useState(false),
    [ancora, escolher] = useState("");
  const modelo = painel?.modelos.find((x) => x.id === id);
  const rev = painel?.pareceres.find((x) => x.modelo === id);
  const capturas = painel?.capturas ?? [];
  const [avancado, alterar] = useState(false);
  const catalogo = new Map(capturas.map((c) => [c.parametros.tributo_id, c.tributo]));
  for (const t of modelo?.tributos ?? []) catalogo.set(t.tributo, t.codigo);
  const campos = Object.keys(
    modelo?.tributos[0].componentes ?? {
      mercadoria: "",
      desconto: "",
      frete: "",
      seguro: "",
      despesas: "",
    },
  );
  const a = capturas.find((x) => x.id === ancora);
  async function executar(nome?: string, args?: Record<string, unknown>) {
    esperar(true);
    avisar("");
    ver(undefined);
    try {
      const db = createClient();
      if (nome) {
        const { data, error } = await db.rpc(nome, args);
        if (error) throw error;

        if (nome === "modelo_base") selecionar(data);
      }
      const { data, error } = await db.rpc("painel_bases");
      if (error) throw error;
      set(data);
    } catch (e) {
      avisar(
        e && typeof e === "object" && "message" in e
          ? String(e.message)
          : "Falha ao consultar as bases.",
      );
    } finally {
      esperar(false);
    }
  }
  const exemplo = a
    ? [
        {
          tributo: a.parametros.tributo_id,
          metodo: "",
          arredondamento: "",
          condicao: a.parametros.condicao,
          beneficio: a.parametros.beneficio,
          recuperacao: "",
          credito: null,
          componentes: { mercadoria: "", desconto: "", frete: "", seguro: "", despesas: "" },
        },
      ]
    : [];
  return (
    <fieldset
      disabled={busy}
      className="grid min-w-0 gap-3 rounded-xl border bg-slate-50 p-4 text-sm"
      id="bases"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Composição de bases e créditos</h2>
        <button className={botao} type="button" onClick={() => executar()}>
          {painel ? "Atualizar bases" : "Abrir bases"}
        </button>
      </div>
      <p>
        Homologação · Use apenas valores fictícios. A soma dos tributos simulados não representa carga
        tributária definitiva.
      </p>
      {erro && (
        <p role="alert" className="text-red-700">
          {erro}
        </p>
      )}
      {painel && (
        <>
          <select
            className="input w-full"
            aria-label="Modelo de composição"
            value={id}
            onChange={(e) => {
              selecionar(e.target.value);
              ver(undefined);
              avisar("");
            }}
          >
            <option value="">Selecione o modelo para simular, revisar ou versionar</option>
            {painel.modelos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.contexto.operacao} · {m.contexto.uf_origem} → {m.contexto.uf_destino} · {m.inicio} a{" "}
                {m.fim} · v{m.versao} · {m.id.slice(0, 8)}
              </option>
            ))}
          </select>
          <details key={"cfg" + id}>
            <summary className="font-semibold">Configurar tributos e componentes</summary>
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                try {
                  void executar("modelo_base", {
                    p_captura: ancora,
                    p_inicio: f.get("inicio"),
                    p_fim: f.get("fim"),
                    p_motivo: f.get("motivo"),
                    p_anterior: f.get("anterior") ? id : null,
                    p_tributos: avancado
                      ? JSON.parse(String(f.get("cfg")))
                      : f.getAll("tributo").map((tributo) => {
                          const ler = (k: string) => String(f.get(tributo + "." + k) ?? "").trim();
                          return {
                            tributo,
                            metodo: ler("metodo"),
                            arredondamento: ler("arredondamento"),
                            recuperacao: ler("recuperacao"),
                            credito: ler("credito").replace(",", ".") || null,
                            condicao: ler("condicao"),
                            beneficio: ler("beneficio"),
                            componentes: Object.fromEntries(campos.map((k) => [k, ler("comp." + k)])),
                          };
                        }),
                  });
                } catch {
                  avisar("Confira a sintaxe JSON dos tributos.");
                }
              }}
            >
              <select
                required
                className="input"
                aria-label="Contexto comercial"
                value={ancora}
                onChange={(e) => escolher(e.target.value)}
              >
                <option value="">Herdar contexto de uma captura</option>
                {capturas.map((c) => (
                  <option value={c.id} key={c.id}>
                    {rotulo(c)}
                  </option>
                ))}
              </select>
              {a && (
                <pre className="whitespace-pre-wrap break-all text-xs">
                  {JSON.stringify(a.parametros, null, 2)}
                </pre>
              )}
              <label>
                Início
                <input
                  className="input"
                  required
                  type="date"
                  name="inicio"
                  defaultValue={modelo?.inicio}
                />
              </label>
              <label>
                Fim
                <input required className="input" type="date" name="fim" defaultValue={modelo?.fim} />
              </label>
              <label>
                <input type="checkbox" checked={avancado} onChange={(e) => alterar(e.target.checked)} />{" "}
                Usar editor avançado JSON
              </label>
              {avancado ? (
                <>
                  <p>
                    Inclua um objeto por tributo esperado. Para cada componente use +, - ou excluir.
                    Adicione outros componentes em todos os objetos. Métodos DIRETO, REDUCAO, DIFERIMENTO
                    ou AMBOS. Arredondamento MEIO_PAR, MEIO_ACIMA ou TRUNCAR. Recuperação PENDENTE,
                    NAO_RECUPERAVEL ou POTENCIAL. Somente POTENCIAL admite percentual de crédito em texto
                    sobre o simulado arredondado.
                  </p>
                  <details>
                    <summary>Identificadores dos tributos capturados</summary>
                    {Array.from(new Map(capturas.map((c) => [c.parametros.tributo_id, c.tributo]))).map(
                      ([k, v]) => (
                        <p key={k}>
                          {v} · {k}
                        </p>
                      ),
                    )}
                  </details>
                  <textarea
                    key={ancora}
                    className="input min-h-64 font-mono text-xs"
                    aria-label="Tributos e componentes"
                    name="cfg"
                    required
                    defaultValue={JSON.stringify(modelo?.tributos ?? exemplo, null, 2)}
                  />
                </>
              ) : (
                <div className="grid gap-3" key={ancora}>
                  <p>
                    Marque os tributos esperados. Preencha todos os critérios de cada tributo
                    selecionado. Para componentes ausentes na operação, a inclusão bloqueia a simulação.
                  </p>
                  {Array.from(catalogo).map(([key, codigo]) => {
                    const t = modelo?.tributos.find((x) => x.tributo === key);
                    const campo = (
                      nome: string,
                      label: string,
                      v: string | undefined,
                      opcoes: Record<string, string>,
                    ) => (
                      <label key={nome}>
                        {label}
                        <select name={key + "." + nome} className="input" defaultValue={v ?? ""}>
                          <option value="">Selecionar</option>
                          {Object.entries(opcoes).map(([k, x]) => (
                            <option key={k} value={k}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                    return (
                      <details
                        className="rounded-lg border bg-white p-3"
                        key={key}
                        open={!!t || key === a?.parametros.tributo_id}
                      >
                        <summary>{codigo}</summary>
                        <label>
                          <input type="checkbox" name="tributo" value={key} defaultChecked={!!t} />{" "}
                          Incluir {codigo} na cobertura
                        </label>
                        <div className="grid gap-2 md:grid-cols-3">
                          {campo("metodo", "Método", t?.metodo, {
                            DIRETO: "Direto",
                            REDUCAO: "Redução",
                            DIFERIMENTO: "Diferimento",
                            AMBOS: "Redução e diferimento",
                          })}
                          {campo("arredondamento", "Arredondamento", t?.arredondamento, {
                            MEIO_ACIMA: "Empate para cima",
                            MEIO_PAR: "Empate para o par",
                            TRUNCAR: "Truncar",
                          })}
                          {campo("recuperacao", "Recuperação", t?.recuperacao, {
                            PENDENTE: "Pendente",
                            POTENCIAL: "Potencial",
                            NAO_RECUPERAVEL: "Não recuperável",
                          })}
                          <label>
                            Crédito potencial (%)
                            <input
                              className="input"
                              name={key + ".credito"}
                              defaultValue={t?.credito ?? ""}
                            />
                          </label>
                          <label>
                            Condição
                            <input
                              className="input"
                              name={key + ".condicao"}
                              defaultValue={
                                t?.condicao ??
                                (key === a?.parametros.tributo_id ? a.parametros.condicao : "")
                              }
                            />
                          </label>
                          <label>
                            Benefício
                            <input
                              className="input"
                              name={key + ".beneficio"}
                              defaultValue={
                                t?.beneficio ??
                                (key === a?.parametros.tributo_id ? a.parametros.beneficio : "")
                              }
                            />
                          </label>
                          {campos.map((k) =>
                            campo("comp." + k, k, t?.componentes[k], {
                              "+": "Somar",
                              "-": "Subtrair",
                              excluir: "Excluir",
                            }),
                          )}
                        </div>
                      </details>
                    );
                  })}
                </div>
              )}
              {modelo && (
                <label>
                  <input type="checkbox" name="anterior" /> Substituir modelo selecionado na mesma
                  vigência
                </label>
              )}
              <input required name="motivo" className="input" placeholder="Justificativa da versão" />
              <button className={botao}>Salvar modelo para revisão</button>
            </form>
          </details>
          {modelo && (
            <div key={id} className="grid gap-3">
              <details>
                <summary className="font-semibold">
                  Revisão do modelo · {rev?.aprovado ? "Parecer favorável" : "Validação pendente"}
                </summary>
                <pre className="whitespace-pre-wrap break-all text-xs">
                  {JSON.stringify({ modelo, parecer: rev }, null, 2)}
                </pre>
                <form
                  key={rev?.id}
                  className="grid gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void executar("revisar_base", {
                      p_modelo: id,
                      p_anterior: rev?.id ?? null,
                      p_aprovado: f.get("estado") === "sim",
                      p_fonte: f.get("fonte"),
                    });
                  }}
                >
                  <select name="estado" required className="input" aria-label="Parecer do modelo">
                    <option value="">Resultado recebido</option>
                    <option value="sim">Favorável</option>
                    <option value="nao">Não aprovado</option>
                  </select>
                  <input
                    className="input"
                    required
                    placeholder="Referência fictícia do parecer"
                    name="fonte"
                  />
                  <button className={botao}>Registrar parecer do modelo</button>
                </form>
              </details>
              <p>
                Simule diretamente em Compras ou Vendas. As memórias anteriores permanecem disponíveis
                para consulta.
              </p>
            </div>
          )}
          <select
            className="input"
            aria-label="Histórico de bases"
            value={resultado?.id ?? ""}
            onChange={(e) => ver(painel.historico.find((x) => x.id === e.target.value))}
          >
            <option value="">Consultar memória histórica</option>
            {painel.historico.map((r) => (
              <option key={r.id} value={r.id}>
                {new Date(r.criado).toLocaleString("pt-BR")} · {r.memoria.modelo.contexto.operacao} · v
                {r.versao} · {r.id.slice(0, 8)}
              </option>
            ))}
          </select>
          {resultado && <Memoria r={resultado} />}
        </>
      )}
    </fieldset>
  );
}
