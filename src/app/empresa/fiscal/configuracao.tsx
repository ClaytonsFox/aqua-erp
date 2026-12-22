"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Simulador, opcoesMatriz } from "./matriz";
import { Rentabilidade } from "./rentabilidade";
import { Precos } from "./precos";
import { Custos } from "./custos";
import { Bases } from "./bases";
import { Motor } from "./motor";
import { Prontidao } from "./prontidao";
import { Grupos } from "./grupos";
import { Procedencia } from "./procedencia";
import { pendenciasFiscais } from "./pendencias";
import { createClient } from "@/lib/supabase/client";

const abas = {
  fiscal_perfis: "Perfis",
  fiscal_classificacoes: "Produtos",
  fiscal_tributos: "Tributos",
  fiscal_regras: "Regras",
  fiscal_matriz: "Matriz tributária",
};
type Tabela = keyof typeof abas;
type Linha = Record<string, string | null> & { id: string };
type Dados = Record<Tabela | "produtos" | "fiscal_grupos", Linha[]>;
type Campo = [string, string, ("codigo" | "date" | keyof Dados)?, boolean?];
const periodo: Campo[] = [
  ["inicio", "Início", "date", true],
  ["fim", "Fim inclusivo", "date"],
  ["fonte", "Fonte ou documento de referência"],
];
const campos: Record<Tabela, Campo[]> = {
  fiscal_perfis: [
    ["estabelecimento", "Código do estabelecimento", "codigo", true],
    ["uf", "UF", "codigo"],
    ["inscricao_estadual", "Inscrição estadual"],
    ["inscricao_municipal", "Inscrição municipal"],
    ["regime", "Regime principal"],
    ["modalidade_ibs_cbs", "Modalidade IBS/CBS, se aplicável"],
    ...periodo,
  ],
  fiscal_classificacoes: [
    ["produto_id", "Produto", "produtos", true],
    ["grupo_id", "Grupo ou subgrupo fiscal", "fiscal_grupos"],
    ["justificativa", "Justificativa da classificação"],
    ["ncm", "NCM (8 dígitos)"],
    ["origem", "Origem (1 dígito)"],
    ["cest", "CEST (7 dígitos)"],
    ["gtin", "GTIN"],
    ...periodo,
  ],
  fiscal_tributos: [
    ["codigo", "Código", "codigo", true],
    ["nome", "Nome", undefined, true],
  ],
  fiscal_matriz: [
    ["perfil_id", "Estabelecimento, regime e modalidade IBS/CBS", "fiscal_perfis", true],
    ["tributo_id", "Tributo para o CST", "fiscal_tributos", true],
    ["grupo_id", "Grupo ou subgrupo", "fiscal_grupos"],
    ["classificacao_id", "Ou classificação específica", "fiscal_classificacoes"],
    ["procedencia", "Procedência comercial", undefined, true],
    ["operacao", "Tipo de operação", undefined, true],
    ["finalidade", "Finalidade", undefined, true],
    ["destinatario", "Perfil tributário do destinatário", undefined, true],
    ["uf_origem", "UF de origem", "codigo", true],
    ["uf_destino", "UF de destino", "codigo", true],
    ["municipio_origem", "Município de origem (7 dígitos)"],
    ["municipio_destino", "Município de destino (7 dígitos)"],
    ["condicao", "Código da condição legal", "codigo", true],
    ["beneficio", "Código do cenário de benefício", "codigo", true],
    ["fundamento", "Fundamento legal"],
    ["cfop", "CFOP"],
    ["csosn", "CSOSN"],
    ["cst", "CST deste tributo"],
    ["cbenef", "cBenef", "codigo"],
    ["cclasstrib", "cClassTrib"],
    ["aliquota", "Alíquota documental (%)"],
    ["reducao", "Redução (%)"],
    ["diferimento", "Diferimento (%)"],
    ["tratamento", "Outro tratamento"],
    ...periodo,
  ],
  fiscal_regras: [
    ["perfil_id", "Versão do perfil", "fiscal_perfis", true],
    ["classificacao_id", "Versão do produto", "fiscal_classificacoes", true],
    ["tributo_id", "Tributo", "fiscal_tributos", true],
    ["operacao", "Operação", "codigo", true],
    ["destinatario", "Tipo de destinatário", "codigo", true],
    ["uf_destino", "UF de destino", "codigo", true],
    ["condicao", "Código da condição legal", "codigo", true],
    ["fundamento", "Tratamento e condições legais"],
    ["cfop", "CFOP"],
    ["csosn", "CSOSN"],
    ["cbenef", "cBenef", "codigo"],
    ["cst", "CST"],
    ["cclasstrib", "cClassTrib"],
    ...periodo,
  ],
};

function resumo(l: Linha, dados: Dados): string {
  const produto = dados.produtos.find((p) => p.id === l.produto_id);
  return [
    l.estabelecimento,
    l.regime,
    l.modalidade_ibs_cbs,
    l.procedencia,
    l.finalidade,
    l.uf_origem,
    l.codigo,
    l.pai_id && dados.fiscal_grupos.find((g) => g.id === l.pai_id)?.nome,
    l.nome,
    l.produto_id && (produto?.nome ?? "Produto removido"),
    l.ncm,
    dados.fiscal_tributos.find((t) => t.id === l.tributo_id)?.codigo,
    l.operacao,
    l.destinatario,
    l.uf_destino,
    l.condicao,
    l.inicio && l.inicio + " até " + (l.fim ?? "em aberto"),
    l.estado,
  ]
    .filter(Boolean)
    .join(" · ");
}

async function carregar() {
  const db = createClient();
  async function listar(tabela: keyof Dados): Promise<Linha[]> {
    const linhas: Linha[] = [];
    for (;;) {
      const { data, error } = await db
        .from(tabela)
        .select(tabela === "produtos" ? "id,nome,codigo" : "*")
        .order("id")
        .range(linhas.length, linhas.length + 499)
        .overrideTypes<Linha[], { merge: false }>();
      if (error) throw new Error("Confira a instalação da migração fiscal e seu acesso.");
      if (!data.length) return linhas;
      linhas.push(...data);
      if (data.length < 500) return linhas;
    }
  }
  const [
    produtos,
    fiscal_perfis,
    fiscal_classificacoes,
    fiscal_tributos,
    fiscal_regras,
    fiscal_grupos,
    fiscal_matriz,
  ] = await Promise.all([
    listar("produtos"),
    listar("fiscal_perfis"),
    listar("fiscal_classificacoes"),
    listar("fiscal_tributos"),
    listar("fiscal_regras"),
    listar("fiscal_grupos"),
    listar("fiscal_matriz"),
  ]);
  return {
    produtos,
    fiscal_perfis,
    fiscal_classificacoes,
    fiscal_tributos,
    fiscal_regras,
    fiscal_grupos,
    fiscal_matriz,
  };
}

export function ConfiguracaoFiscal({ empresa }: { empresa: string }) {
  const [tabela, selecionar] = useState<Tabela>("fiscal_perfis");
  const [dados, definir] = useState<Dados>();
  const [erro, avisar] = useState("");
  const [revisao, reler] = useState(0);
  useEffect(() => {
    let ativo = true;
    carregar()
      .then((d) => {
        if (ativo) definir(d);
      })
      .catch((e) => {
        if (ativo) avisar(e.message);
      });
    return () => {
      ativo = false;
    };
  }, [revisao]);
  function atualizar() {
    definir(undefined);
    avisar("");
    reler((v) => v + 1);
  }
  return (
    <>
      <h2 className="font-bold">{empresa}</h2>
      {dados && <Precos />}
      {dados && <Rentabilidade />}
      {dados && <Custos />}
      {dados && <Bases />}
      {dados && <Motor />}
      {dados && <Prontidao />}
      {dados && <Procedencia produtos={dados.produtos} />}
      <nav className="my-4 flex flex-wrap gap-2" aria-label="Cadastros fiscais">
        {(Object.keys(abas) as Tabela[]).map((k) => (
          <button key={k} className="btn" aria-pressed={k === tabela} onClick={() => selecionar(k)}>
            {abas[k]}
          </button>
        ))}
      </nav>
      {erro ? (
        <p role="alert">
          {erro}{" "}
          <button className="btn" onClick={atualizar}>
            Tentar novamente
          </button>
        </p>
      ) : dados ? (
        <Cadastro key={tabela} dados={dados} tabela={tabela} atualizar={atualizar} />
      ) : (
        <p role="status">Carregando cadastros…</p>
      )}
    </>
  );
}

function Cadastro({
  dados,
  tabela,
  atualizar,
}: {
  dados: Dados;
  tabela: Tabela;
  atualizar: () => void;
}) {
  const [produto, escolher] = useState("");
  const [dia, definirDia] = useState(() =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()),
  );
  const [termo, pesquisar] = useState("");
  const [pagina, paginar] = useState(0);
  const pendencias =
    tabela === "fiscal_classificacoes" && dia
      ? pendenciasFiscais(dados.produtos, dados.fiscal_classificacoes, dia)
      : [];
  const filtradas = pendencias.filter(({ produto: p }) =>
    [p.codigo, p.nome].join(" ").toLowerCase().includes(termo.trim().toLowerCase()),
  );
  const [edicao, editar] = useState<Linha>();
  const [erro, avisar] = useState("");
  const [ocupado, bloquear] = useState(false);
  const [busca, filtrar] = useState("");
  const catalogo = tabela === "fiscal_tributos";
  const matriz = tabela === "fiscal_matriz";
  const regras = matriz || tabela === "fiscal_regras";
  const encerrar = edicao && edicao.estado !== "pendente";
  const registros = dados[tabela]
    .filter((l) => resumo(l, dados).toLowerCase().includes(busca.toLowerCase()))
    .sort((a, b) => (b.inicio ?? b.codigo ?? "").localeCompare(a.inicio ?? a.codigo ?? ""));

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ocupado) return;
    const form = new FormData(event.currentTarget);
    const valores: Record<string, string | number | null> = {};
    for (const [k, , tipo] of campos[tabela]) {
      const v = String(form.get(k) ?? "").trim();
      valores[k] =
        matriz && ["aliquota", "reducao", "diferimento"].includes(k)
          ? v.replace(",", ".") || null
          : tipo === "codigo"
            ? v.toUpperCase() || null
            : v || null;
    }
    if (!catalogo) valores.estado = String(form.get("estado"));
    if (tabela === "fiscal_perfis") valores.empresa_id = 1;
    if (
      tabela === "fiscal_classificacoes" &&
      valores.estado === "validado" &&
      !encerrar &&
      (!edicao || Object.entries(valores).some(([k, v]) => k !== "estado" && edicao[k] !== v))
    )
      return avisar("Salve primeiro as alterações como pendentes e revise o rascunho antes de validar.");
    if (matriz && !encerrar && Boolean(valores.grupo_id) === Boolean(valores.classificacao_id))
      return avisar("Selecione um grupo ou uma classificação específica, apenas um dos dois.");
    const definitivo = encerrar || catalogo || valores.estado !== "pendente";
    if (
      definitivo &&
      !window.confirm(
        "Confirmar registro protegido? Depois de validado, só é possível encerrar uma vigência aberta.",
      )
    )
      return;
    bloquear(true);
    avisar("");
    try {
      const db = createClient();
      const base = db.from(tabela);
      const operacao = edicao
        ? base
            .update(encerrar ? { fim: valores.fim } : valores)
            .eq("id", edicao.id)
            .eq("estado", edicao.estado)
        : base.insert(valores);
      const { error } = await operacao.select("id").single();
      if (error) {
        avisar(
          error.code === "23P01"
            ? "Já existe uma versão validada neste intervalo."
            : error.code === "23514"
              ? "Confira formatos, datas, fonte, dados de validação e fundamento."
              : error.message,
        );
        return;
      }
      atualizar();
    } catch {
      avisar("Falha de conexão. Confira o histórico antes de repetir.");
    } finally {
      bloquear(false);
    }
  }

  return (
    <div className="space-y-5">
      {tabela === "fiscal_classificacoes" && (
        <Grupos
          produtos={dados.produtos}
          grupos={dados.fiscal_grupos}
          versoes={dados.fiscal_classificacoes}
          dia={dia}
          atualizar={atualizar}
          revisar={(p, v) => {
            escolher(p);
            editar(v);
            avisar("");
            requestAnimationFrame(() => document.getElementById("cadastro-fiscal")?.scrollIntoView());
          }}
        />
      )}
      {matriz ? <Simulador dados={dados} /> : regras && <Consulta dados={dados} />}
      {tabela === "fiscal_classificacoes" && (
        <section
          className="rounded-xl border border-slate-200 bg-white p-5"
          aria-label="Pendências fiscais"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Produtos sem classificação validada</h3>
            {dia && (
              <span className="rounded-full bg-amber-50 px-3 py-1 text-sm text-amber-900">
                {pendencias.length} de {dados.produtos.length} produtos
              </span>
            )}
          </div>
          <div className="my-3 grid gap-3 text-sm sm:grid-cols-2">
            <label>
              Data de referência
              <input
                className="input"
                type="date"
                value={dia}
                onChange={(e) => {
                  definirDia(e.target.value);
                  paginar(0);
                }}
              />
            </label>
            <label>
              Buscar por código ou nome
              <input
                className="input"
                value={termo}
                onChange={(e) => {
                  pesquisar(e.target.value);
                  paginar(0);
                }}
              />
            </label>
          </div>
          {!dia ? (
            <p>Selecione uma data.</p>
          ) : !filtradas.length ? (
            <p>
              {pendencias.length ? "Nenhum produto corresponde à busca." : "Sem pendências nesta data."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {filtradas.slice(pagina * 8, pagina * 8 + 8).map(({ produto: p, motivo, rascunho }) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1 basis-48 break-words">
                    <span className="mr-2 text-slate-500">{p.codigo}</span>
                    {p.nome}
                  </div>
                  <span className="text-slate-600">{motivo}</span>
                  <button
                    disabled={ocupado}
                    className="btn"
                    onClick={() => {
                      escolher(p.id);
                      editar(rascunho);
                      avisar("");
                      requestAnimationFrame(() =>
                        document.getElementById("cadastro-fiscal")?.scrollIntoView(),
                      );
                    }}
                  >
                    {rascunho ? "Revisar" : "Classificar"}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {filtradas.length > 8 && (
            <div className="flex items-center justify-end gap-3 text-sm">
              <button className="btn" disabled={!pagina} onClick={() => paginar(pagina - 1)}>
                Anterior
              </button>
              {pagina + 1} / {Math.ceil(filtradas.length / 8)}
              <button
                className="btn"
                disabled={(pagina + 1) * 8 >= filtradas.length}
                onClick={() => paginar(pagina + 1)}
              >
                Próxima
              </button>
            </div>
          )}
        </section>
      )}
      <form
        id="cadastro-fiscal"
        key={edicao?.id ?? "nova" + produto}
        onSubmit={salvar}
        className="rounded-xl border border-slate-200 bg-white p-5"
      >
        <h3 className="font-semibold">
          {encerrar ? "Encerrar vigência" : edicao ? "Revisar pendência" : "Novo registro"} ·{" "}
          {abas[tabela]}
        </h3>
        {edicao && <p className="text-sm">{resumo(edicao, dados)}</p>}
        <p className="my-3 text-sm text-slate-600">
          {catalogo
            ? "Códigos permanentes. Cadastre somente tributos identificados."
            : encerrar
              ? "Mantenha a data final igual ou posterior a hoje. Cadastre a próxima versão separadamente."
              : "Use letras sem acento, números, hífen ou sublinhado nos códigos. Informe a fonte para validar."}
          {matriz &&
            !encerrar &&
            " Escolha apenas um escopo. Um grupo inclui seus subgrupos. Use códigos de cenário documentados, inclusive para ausência de benefício. Deixe percentuais desconhecidos vazios. Salve como pendente e aprove em revisão separada."}
          {regras &&
            !matriz &&
            !encerrar &&
            " Selecione as versões correspondentes ao período. Registre a base legal na fonte e descreva o tratamento no fundamento."}
          {tabela === "fiscal_perfis" && !encerrar && " Para validar, informe UF e regime."}
          {tabela === "fiscal_classificacoes" &&
            !encerrar &&
            " Salve um rascunho com grupo, justificativa, fonte, NCM e origem. Depois confira os dados e selecione Validado sem mudar os campos. CEST e GTIN quando aplicáveis."}
        </p>
        <fieldset disabled={ocupado} className="grid gap-4 md:grid-cols-2">
          {campos[tabela]
            .filter(([k]) => !encerrar || k === "fim")
            .map(([k, label, tipo, obrigatorio]) => {
              const enumOp = matriz ? opcoesMatriz[k] : undefined;
              const opcoes = tipo && tipo !== "codigo" && tipo !== "date" ? dados[tipo] : null;
              const props = {
                name: k,
                required: !!obrigatorio || !!encerrar,
                defaultValue: edicao?.[k] ?? (k === "produto_id" ? produto : ""),
                className: "input w-full",
              };
              return (
                <label key={k} className="min-w-0 text-sm">
                  {label}
                  {props.required && " *"}
                  {enumOp ? (
                    <select {...props}>
                      <option value="">Selecione</option>
                      {Object.entries(enumOp).map(([key, nome]) => (
                        <option key={key} value={key}>
                          {nome}
                        </option>
                      ))}
                    </select>
                  ) : opcoes ? (
                    <select {...props}>
                      <option value="">Selecione</option>
                      {opcoes.map((o) => (
                        <option key={o.id} value={o.id}>
                          {resumo(o, dados)} · {o.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input {...props} type={tipo === "date" ? "date" : "text"} />
                  )}
                </label>
              );
            })}
          {!catalogo && !encerrar && (
            <label className="text-sm">
              Situação
              <select name="estado" className="input w-full">
                <option value="pendente">Pendente</option>
                <option
                  disabled={(matriz || tabela === "fiscal_classificacoes") && !edicao}
                  value={regras ? "aprovada" : "validado"}
                >
                  {regras ? "Aprovada" : "Validado"}
                </option>
              </select>
            </label>
          )}
        </fieldset>
        {erro && (
          <p role="alert" className="mt-3 text-red-800">
            {erro}
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <button className="btn btn-primary" disabled={ocupado}>
            {encerrar ? "Encerrar vigência" : "Salvar"}
          </button>
          {edicao && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                editar(undefined);
                escolher("");
                avisar("");
              }}
            >
              Cancelar
            </button>
          )}
        </div>
      </form>
      <label className="block text-sm">
        Pesquisar no histórico
        <input className="input" value={busca} onChange={(e) => filtrar(e.target.value)} />
      </label>
      {!registros.length && <p>Nenhum registro encontrado.</p>}
      {registros.map((l) => (
        <details key={l.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-semibold">
            {resumo(l, dados)} · {l.id.slice(0, 8)}
          </summary>
          <dl className="my-3 grid gap-2 md:grid-cols-2">
            {campos[tabela].map(([k, label, tipo]) => {
              const ref =
                tipo && tipo !== "codigo" && tipo !== "date"
                  ? dados[tipo].find((x) => x.id === l[k])
                  : null;
              return (
                <div key={k}>
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="break-words">{ref ? resumo(ref, dados) : (l[k] ?? "—")}</dd>
                </div>
              );
            })}
          </dl>
          {!catalogo && (l.estado === "pendente" || !l.fim) && (
            <button
              className="btn"
              disabled={ocupado}
              onClick={() => {
                editar(l);
                avisar("");
                document.getElementById("cadastro-fiscal")?.scrollIntoView();
              }}
            >
              {l.estado === "pendente" ? "Revisar pendência" : "Encerrar vigência"}
            </button>
          )}
          <Historico id={l.id} tabela={tabela} />
        </details>
      ))}
    </div>
  );
}

function Historico({ id, tabela }: { id: string; tabela: Tabela }) {
  const [linhas, mostrar] = useState<string[]>([]);
  async function consultar() {
    const { data, error } = await createClient()
      .from("fiscal_auditoria")
      .select("instante,autor,anterior,atual")
      .eq("versao", id)
      .eq("tabela", tabela)
      .order("sequencia", { ascending: false })
      .limit(20);
    mostrar(
      error
        ? ["Falha ao consultar histórico."]
        : data.map(
            (l) =>
              new Date(l.instante).toLocaleString("pt-BR") +
              " · " +
              l.autor +
              " · " +
              (l.anterior ? "Alteração" : "Cadastro") +
              " · " +
              [...campos[tabela], ["estado", "Situação"]]
                .filter(([k]) => (l.anterior ? l.anterior[k!] !== l.atual[k!] : l.atual[k!] != null))
                .map(
                  ([k, label]) =>
                    label +
                    ": " +
                    (l.anterior ? (l.anterior[k!] ?? "—") + " → " : "") +
                    (l.atual[k!] ?? "—"),
                )
                .join(" · "),
          ),
    );
  }
  return (
    <>
      <button className="btn ml-2" onClick={consultar}>
        Últimos 20 registros de auditoria
      </button>
      {linhas.map((l, i) => (
        <p key={i} className="mt-2 rounded-lg bg-slate-50 p-3 break-words text-sm">
          {l}
        </p>
      ))}
    </>
  );
}

function Consulta({ dados }: { dados: Dados }) {
  const [resultado, informar] = useState("");
  const [consultando, aguardar] = useState(false);
  async function consultar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const valor = (campo: string) =>
      String(form.get(campo) ?? "")
        .trim()
        .toUpperCase();
    aguardar(true);
    informar("");
    try {
      const { data, error } = await createClient().rpc("consultar_fiscal_fase1", {
        p_empresa: 1,
        p_estabelecimento: valor("estabelecimento"),
        p_produto: form.get("produto"),
        p_tributo: form.get("tributo"),
        p_data: form.get("data"),
        p_operacao: valor("operacao"),
        p_destinatario: valor("destinatario"),
        p_uf_destino: valor("uf_destino"),
        p_condicao: valor("condicao"),
      });
      if (error || !data) throw new Error();
      const mensagens: Record<string, string> = {
        perfil_pendente: "Sem perfil validado nesta data.",
        classificacao_pendente: "Sem classificação validada nesta data.",
        regra_pendente: "Sem regra aprovada para este contexto.",
        referencia_encontrada: "Referência encontrada. Confira a versão no histórico.",
      };
      const versoes = [
        ["Perfil", data.perfil],
        ["Produto", data.classificacao],
        ["Regra", data.regra],
      ]
        .filter(([, id]) => id)
        .map(([nome, id]) => nome + " " + id.slice(0, 8));
      informar([mensagens[data.situacao], ...versoes, "Sem cálculo de imposto."].join(" · "));
    } catch {
      informar("Consulta indisponível. Confira o acesso e tente novamente.");
    } finally {
      aguardar(false);
    }
  }
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer font-semibold">Consultar vigência por operação</summary>
      <form onSubmit={consultar} onChange={() => informar("")}>
        <fieldset disabled={consultando} className="my-3 grid gap-3 md:grid-cols-2">
          <label>
            Data da operação
            <input className="input" required type="date" name="data" />
          </label>
          <label>
            Estabelecimento
            <input className="input" required name="estabelecimento" />
          </label>
          <label>
            Produto
            <select className="input" required name="produto">
              <option value="">Selecione</option>
              {dados.produtos.map((p) => (
                <option key={p.id} value={p.id}>
                  {resumo(p, dados)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tributo
            <select className="input" required name="tributo">
              <option value="">Selecione</option>
              {dados.fiscal_tributos.map((t) => (
                <option key={t.id} value={t.id}>
                  {resumo(t, dados)}
                </option>
              ))}
            </select>
          </label>
          {campos.fiscal_regras
            .filter(([k, , tipo]) => tipo === "codigo" && k !== "cbenef")
            .map(([k, label]) => (
              <label key={k}>
                {label}
                <input className="input" required name={k} />
              </label>
            ))}
        </fieldset>
        <button className="btn" disabled={consultando}>
          Consultar referências
        </button>
        <p className="mt-2 text-sm" role="status">
          {resultado}
        </p>
      </form>
    </details>
  );
}
