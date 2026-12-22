"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Linha = Record<string, string | number | boolean | null>;
type Consulta = {
  id: string;
  versao: number;
  modo: "venda" | "hipotese";
  data_operacao: string | null;
  data_referencia: string;
  simulado_em: string;
  ultima: boolean;
  alterada: boolean | null;
  parametros: Linha;
  evidencia: {
    produto: Linha | null;
    perfil: Linha | null;
    classificacao: Linha | null;
    venda: Linha | null;
    tributo: Linha | null;
    resultado: {
      situacao: string;
      motivo: string | null;
      fracoes: { ordem: number; situacao: string; motivo: string | null; regras: Linha[] }[];
    };
  };
};
type Relatorio = {
  gerado_em: string;
  data: string;
  produtos: Linha[];
  perfis: Linha[];
  regras: Linha[];
  grupos: Linha[];
  consultas: Consulta[];
  sem_consulta: Linha[];
  lotes_pendentes: Linha[];
  tributos: Linha[];
  classificacoes: Linha[];
  pareceres: Linha[];
};
const situacoes: Record<string, string> = {
  aplicavel: "Referência encontrada",
  ausente: "Regra ausente",
  conflitante: "Conflito",
  pendente: "Pendente",
};
const horario = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
const texto = (v: unknown) =>
  v == null ? "Não informado" : typeof v === "boolean" ? (v ? "Sim" : "Não") : String(v);
const escapar = (v: unknown) =>
  texto(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function tabela(titulo: string, colunas: string[], linhas: unknown[][]) {
  return (
    "<h2>" +
    escapar(titulo) +
    "</h2>" +
    (linhas.length
      ? "<table><thead><tr>" +
        colunas.map((x) => "<th>" + escapar(x) + "</th>").join("") +
        "</tr></thead><tbody>" +
        linhas
          .map((l) => "<tr>" + l.map((x) => "<td>" + escapar(x) + "</td>").join("") + "</tr>")
          .join("") +
        "</tbody></table>"
      : "<p>Nenhum registro.</p>")
  );
}
const tipo = (c: Consulta) => (c.modo === "venda" ? "Venda registrada" : "Hipótese");
const estado = (c: Consulta) => (!c.ultima ? "Histórico" : c.alterada ? "Reavaliar" : "Última versão");
const vigencia = (l: Linha) => texto(l.inicio) + " até " + (l.fim ?? "em aberto");
const codigos = (l: Linha) =>
  ["cfop", "csosn", "cst", "cbenef", "cclasstrib"].map((k) => texto(l[k])).join(" / ");
function exportar(r: Relatorio, json: boolean) {
  const nome = (lista: Linha[], id: unknown, k = "nome") => lista.find((x) => x.id === id)?.[k];
  const html =
    `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>XICOTTI Fiscal · Revisão contábil</title>
 <style>body{font:14px Arial;color:#182f4c;margin:3%}h2{color:#00685d;margin-top:28px}table{border-collapse:collapse;width:100%;font-size:12px}td,th{border:1px solid #cad5db;padding:6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#edf6f6}tr{break-inside:avoid} @page{size:A4 landscape;margin:12mm}</style>
 <h1>XICOTTI Fiscal 1.0 · Revisão contábil</h1>
 <p>Homologação · ${horario(r.gerado_em)} (São Paulo). Dados fictícios. Referências documentais sem certificação ou cálculo. Campo não informado não representa zero.</p>` +
    tabela(
      "Perfis atuais",
      ["Estabelecimento", "Regime", "IBS/CBS", "UF", "Vigência", "Fonte", "Completo"],
      r.perfis.map((p) => [
        p.estabelecimento,
        p.regime,
        p.modalidade_ibs_cbs,
        p.uf,
        vigencia(p),
        p.fonte,
        p.completo,
      ]),
    ) +
    tabela(
      "Produtos sem classificação vigente",
      ["Produto", "Código"],
      r.produtos.filter((p) => !p.classificado).map((p) => [p.nome, p.codigo]),
    ) +
    tabela(
      "Versões de classificação",
      [
        "Produto",
        "Grupo",
        "NCM",
        "CEST",
        "GTIN",
        "Origem fiscal",
        "Vigência",
        "Estado",
        "Fonte",
        "Justificativa",
      ],
      r.classificacoes.map((c) => [
        nome(r.produtos, c.produto_id) ?? c.produto_id,
        nome(r.grupos, c.grupo_id),
        c.ncm,
        c.cest,
        c.gtin,
        c.origem,
        vigencia(c),
        c.estado,
        c.fonte,
        c.justificativa,
      ]),
    ) +
    tabela(
      "Pendências de procedência",
      ["Lote", "Produto", "Motivo"],
      r.lotes_pendentes.map((l) => [l.ordem, l.nome, l.motivo]),
    ) +
    tabela(
      "Itens de venda sem consulta registrada",
      ["Venda", "Produto", "Saída"],
      r.sem_consulta.map((l) => [l.numero, l.produto, l.saida]),
    ) +
    tabela(
      "Matriz e revisão contábil",
      [
        "Regra",
        "Estabelecimento / Tributo",
        "Operação / Finalidade / Procedência",
        "Condição / Benefício",
        "Vigência",
        "Fundamento / Fonte",
        "CFOP / CSOSN / CST / cBenef / cClassTrib",
        "Alíquota / Redução / Diferimento (%)",
        "Estado / Parecer",
      ],
      r.regras.map((m) => [
        m.id,
        [nome(r.perfis, m.perfil_id, "estabelecimento"), nome(r.tributos, m.tributo_id)]
          .map(texto)
          .join(" / "),
        [m.operacao, m.finalidade, m.procedencia].join(" / "),
        [m.condicao, m.beneficio].join(" / "),
        vigencia(m),
        [m.fundamento, m.fonte].map(texto).join(" / "),
        codigos(m),
        [m.aliquota, m.reducao, m.diferimento].map(texto).join(" / "),
        [m.estado, m.confirmada ? "Confirmação registrada" : "Pendente", m.parecer]
          .map(texto)
          .join(" / "),
      ]),
    ) +
    tabela(
      "Consultas preservadas · horários de São Paulo",
      [
        "Base e versão",
        "Produto / operação",
        "Regime / IBS e CBS",
        "Data efetiva",
        "Referência",
        "Simulação",
        "Resultado",
        "Evidências por lote e regras na captura",
      ],
      r.consultas.map((c) => {
        const e = c.evidencia;
        return [
          tipo(c) + " v" + c.versao + " · " + estado(c) + " · " + c.id,
          [e.produto?.nome, c.parametros.operacao, e.venda?.numero].map(texto).join(" / "),
          [e.perfil?.regime, e.perfil?.modalidade_ibs_cbs].map(texto).join(" / "),
          c.data_operacao,
          c.data_referencia,
          horario(c.simulado_em),
          situacoes[e.resultado.situacao] + " " + (e.resultado.motivo ?? ""),
          e.resultado.fracoes
            .map(
              (f) =>
                "Lote " +
                f.ordem +
                " · " +
                situacoes[f.situacao] +
                " " +
                (f.motivo ?? "") +
                " " +
                f.regras
                  .map((m) => [m.id, m.fundamento, m.fonte, vigencia(m), codigos(m)].join(" · "))
                  .join(" | "),
            )
            .join("; "),
        ];
      }),
    ) +
    "</html>";
  const url = URL.createObjectURL(
    new Blob([json ? JSON.stringify(r, null, 2) : html], {
      type: json ? "application/json" : "text/html;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "Xicotti-revisao-" + r.data + (json ? ".json" : ".html");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function Prontidao() {
  const [r, mostrar] = useState<Relatorio>();
  const [erro, avisar] = useState("");
  const [ocupado, bloquear] = useState(false);
  const [busca, buscar] = useState("");
  const [historico, alternar] = useState(false);
  const [idRegra, selecionar] = useState("");
  const revisada = r?.regras.find((x) => x.id === idRegra);
  async function carregar(parecer?: FormData) {
    bloquear(true);
    avisar("");
    try {
      const db = createClient();
      if (parecer) {
        const { error } = await db.rpc("registrar_parecer_fiscal", {
          p_regra: revisada?.id,
          p_revisao: revisada?.revisao,
          p_anterior: revisada?.parecer_id,
          p_referencia: parecer.get("fonte"),
          p_confirmado: parecer.get("estado") === "sim",
        });
        if (error) throw error;
      }
      const { data, error } = await db.rpc("prontidao_fiscal");
      if (error) throw error;
      selecionar("");
      mostrar(data);
    } catch {
      mostrar(undefined);
      avisar("Não foi possível completar a solicitação. Atualize o painel antes de repetir.");
    } finally {
      bloquear(false);
    }
  }
  const finais = r?.consultas.filter((x) => x.ultima && x.modo === "venda") ?? [];
  const diagnostico = (s: string) =>
    finais.filter((x) => !x.alterada && x.evidencia.resultado.fracoes.some((f) => f.situacao === s));
  const titulo = (c: Consulta) =>
    [
      c.evidencia.produto?.nome,
      c.evidencia.venda?.numero ? "Venda " + c.evidencia.venda.numero : tipo(c),
      c.evidencia.tributo?.codigo,
      "v" + c.versao,
      situacoes[c.evidencia.resultado.situacao],
      estado(c),
    ].join(" · ");
  const caixas: [string, string[]][] = r
    ? [
        ["Sem classificação", r.produtos.filter((x) => !x.classificado).map((x) => String(x.nome))],
        [
          "Lotes sem comprovação",
          r.lotes_pendentes.map((l) => l.ordem + " · " + l.nome + " · " + l.motivo),
        ],
        [
          "Perfis incompletos",
          r.perfis.filter((p) => !p.completo).map((p) => String(p.estabelecimento)),
        ],
        ["Itens sem consulta", r.sem_consulta.map((s) => "Venda " + s.numero + " · " + s.produto)],
        ["Regra ausente", diagnostico("ausente").map(titulo)],
        ["Conflitos", diagnostico("conflitante").map(titulo)],
        ["Reavaliar evidências", finais.filter((x) => x.alterada).map(titulo)],
        [
          "Consultas pendentes",
          finais.filter((x) => !x.alterada && x.evidencia.resultado.situacao === "pendente").map(titulo),
        ],
        [
          "Aprovação interna",
          r.regras.filter((m) => m.estado === "pendente").map((m) => m.operacao + " · " + m.id),
        ],
        [
          "Parecer contábil pendente",
          r.regras
            .filter((m) => m.estado === "aprovada" && !m.confirmada)
            .map((m) => m.operacao + " · " + m.id),
        ],
      ]
    : [];
  return (
    <details
      className="my-4 rounded-xl border border-slate-200 bg-white p-4 text-sm"
      onToggle={(e) => {
        if (e.currentTarget.open) void carregar();
      }}
    >
      <summary className="cursor-pointer font-bold text-blue-800">
        Prontidão fiscal e revisão contábil
      </summary>
      {erro && <p role="alert">{erro}</p>}
      <fieldset disabled={ocupado} className="min-w-0 space-y-4">
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn" onClick={() => carregar()}>
            {ocupado ? "Consultando…" : "Atualizar painel"}
          </button>
          {r && (
            <>
              <button className="btn btn-primary" onClick={() => exportar(r, false)}>
                Exportar relatório HTML
              </button>
              <button className="btn" onClick={() => exportar(r, true)}>
                Exportar histórico JSON
              </button>
            </>
          )}
        </div>
        {r && (
          <>
            <p>
              Posição em {horario(r.gerado_em)} · São Paulo. Regras e conflitos consideram a última
              consulta por saída e tributo, sem hipóteses. Expanda cada indicador para conferir.
            </p>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {caixas.map(([nome, itens]) => (
                <details
                  className="min-w-0 rounded-lg border border-slate-200 p-3 break-words"
                  key={nome}
                >
                  <summary className="cursor-pointer">
                    {nome}
                    <strong
                      className={"block text-2xl " + (itens.length ? "text-amber-800" : "text-teal-700")}
                    >
                      {itens.length}
                    </strong>
                  </summary>
                  <ul className="max-h-60 overflow-auto">
                    {itens.map((v, i) => (
                      <li className="border-t py-2" key={i}>
                        {v}
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
            <p className="rounded-lg bg-amber-50 p-3">
              Uma referência encontrada não certifica o enquadramento. A conferência contábil é
              independente da aprovação interna. Não há cálculo de imposto.
            </p>
            <details>
              <summary className="cursor-pointer font-semibold">
                Registrar referência de parecer recebido
              </summary>
              <form
                key={r.gerado_em}
                className="mt-2 grid min-w-0 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  if (window.confirm("Registrar esta referência no histórico?")) void carregar(f);
                }}
              >
                <select
                  className="input w-full"
                  name="regra"
                  value={idRegra}
                  onChange={(e) => selecionar(e.target.value)}
                  required
                  aria-label="Regra revisada"
                >
                  <option value="">Selecione a regra aprovada</option>
                  {r.regras
                    .filter((m) => m.estado === "aprovada")
                    .map((m) => (
                      <option key={String(m.id)} value={String(m.id)}>
                        {m.operacao} · {m.procedencia} · {m.uf_origem} → {m.uf_destino} · {m.id}
                      </option>
                    ))}
                </select>
                {revisada && (
                  <details open>
                    <summary>
                      Revisão {revisada.revisao} · Confira os parâmetros antes de confirmar
                    </summary>
                    <pre className="whitespace-pre-wrap break-all text-xs">
                      {JSON.stringify(revisada, null, 2)}
                    </pre>
                  </details>
                )}
                <select className="input" name="estado" required aria-label="Resultado do parecer">
                  <option value="">Selecione o resultado</option>
                  <option value="sim">Confirmação recebida</option>
                  <option value="nao">Reabrir pendência</option>
                </select>
                <input
                  className="input"
                  name="fonte"
                  placeholder="Referência do parecer, sem dados pessoais"
                  required
                  minLength={5}
                  maxLength={300}
                />
                <button className="btn">Registrar referência</button>
              </form>
            </details>
            <h3 className="font-bold">Consultas e versões preservadas</h3>
            <input
              className="input w-full"
              aria-label="Pesquisar consultas"
              placeholder="Produto, venda, tributo ou situação"
              value={busca}
              onChange={(e) => buscar(e.target.value)}
            />
            <label className="block">
              <input type="checkbox" checked={historico} onChange={(e) => alternar(e.target.checked)} />{" "}
              Exibir também versões anteriores
            </label>
            <div className="max-h-96 overflow-auto">
              {r.consultas
                .filter(
                  (c) =>
                    (historico || c.ultima) && titulo(c).toLowerCase().includes(busca.toLowerCase()),
                )
                .map((c) => (
                  <details className="border-t py-3" key={c.id}>
                    <summary className="cursor-pointer">
                      {tipo(c)} · {titulo(c)}
                    </summary>
                    <p>
                      Operação {c.data_operacao ?? "sem vínculo"} · Referência {c.data_referencia} ·
                      Simulação {horario(c.simulado_em)}
                    </p>
                    {c.alterada && (
                      <p className="text-amber-900">
                        O contexto atual difere da captura. Registre nova versão sem substituir a
                        anterior.
                      </p>
                    )}
                    <pre className="whitespace-pre-wrap break-all text-xs">
                      {JSON.stringify(c, null, 2)}
                    </pre>
                  </details>
                ))}
            </div>
          </>
        )}
      </fieldset>
    </details>
  );
}
