"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

export const finalidades = {
  REVENDA: "Revenda",
  PRODUCAO: "Produção",
  USO_CONSUMO: "Uso e consumo",
  ATIVO: "Ativo",
  CONSUMO_FINAL: "Consumo final",
  REMESSA: "Remessa",
  RETORNO: "Retorno",
  OUTRA: "Outra",
};
export const opcoesMatriz: Record<string, Record<string, string>> = {
  operacao: {
    COMPRA: "Compra",
    VENDA: "Venda",
    DEVOLUCAO: "Devolução",
    TRANSFERENCIA: "Transferência",
    OUTRA: "Outra",
  },
  finalidade: finalidades,
  procedencia: { propria: "Produção própria", terceiros: "Aquisição de terceiros" },
  destinatario: {
    CONTRIBUINTE: "Contribuinte",
    NAO_CONTRIBUINTE: "Não contribuinte",
    ISENTO: "Isento",
    EXTERIOR: "Exterior",
    OUTRO: "Outro",
  },
};
type Linha = Record<string, string | null> & { id: string };
type Historico = {
  lotes: { id: string; ordem: number; procedencia: string; retorno_pendente: boolean }[];
  saidas: {
    movimento: string;
    numero: number | null;
    ordem: number;
    data: string;
    estorno: unknown;
    quantidade: number;
  }[];
};
type Resposta = {
  registro: {
    modo: string;
    versao: number;
    data_operacao: string | null;
    data_referencia: string;
    simulado_em: string;
  };
  situacao: string;
  motivo: string | null;
  regime: string;
  modalidade: string;
  fracoes: {
    ordem: number;
    quantidade: number | null;
    procedencia: string | null;
    finalidade: string | null;
    motivo: string | null;
    situacao: string;
    regras: Linha[];
  }[];
};
const estados: Record<string, string> = {
  aplicavel: "Referência encontrada",
  ausente: "Regra ausente",
  conflitante: "Conflito entre regras",
  pendente: "Pendente",
};
const motivos: Record<string, string> = {
  devolucao_pendente: "Devolução sem identificação suficiente.",
  abertura_sem_comprovacao:
    "Abertura sem comprovação estruturada de procedência única. Mantenha frações mistas pendentes.",
  procedencia_pendente: "Falta comprovação da procedência comercial.",
  finalidade_pendente: "Registre a finalidade padronizada desta fração em Procedência comercial.",
  municipio_pendente: "Informe o município para distinguir as regras.",
  saida_invalida: "Confira a saída selecionada.",
  saida_estornada: "Saída estornada. O histórico foi preservado.",
  operacao_incompativel: "A saída está ligada a uma venda.",
  alocacao_incompleta: "Faltam quantidades comprovadas na saída.",
  lote_pendente: "Selecione o lote.",
  contexto_incompleto: "Confira tributo, operação, destinatário, data, locais, condição e benefício.",
  perfil_pendente: "Confira vigência, UF, regime validado e modalidade IBS/CBS.",
  classificacao_pendente: "Classificação incompleta, ausente ou sem vigência na data.",
};
const camposResultado: Record<string, string> = {
  cfop: "CFOP",
  csosn: "CSOSN",
  cst: "CST",
  cbenef: "cBenef",
  cclasstrib: "cClassTrib",
  aliquota: "Alíquota (%)",
  reducao: "Redução (%)",
  diferimento: "Diferimento (%)",
  tratamento: "Tratamento",
  fundamento: "Fundamento",
  fonte: "Referência legal",
};
const input = "input w-full min-w-0";
export function Simulador({
  dados,
}: {
  dados: { produtos: Linha[]; fiscal_perfis: Linha[]; fiscal_tributos: Linha[] };
}) {
  const [historico, mostrar] = useState<Historico>();
  const [modo, alternar] = useState("lote");
  const [resposta, definir] = useState<Resposta>();
  const [erro, avisar] = useState("");
  const [ocupado, bloquear] = useState(false);
  async function carregar(id: string) {
    mostrar(undefined);
    if (!id) return;
    bloquear(true);
    try {
      const { data, error } = await createClient().rpc("consultar_procedencia", { p_produto: id });
      if (error) avisar(error.message);
      else mostrar(data);
    } catch {
      avisar("Falha ao carregar lotes.");
    } finally {
      bloquear(false);
    }
  }
  async function simular(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const p = Object.fromEntries(new FormData(e.currentTarget));
    for (const k of ["uf_origem", "uf_destino", "condicao", "beneficio"])
      p[k] = String(p[k] ?? "")
        .trim()
        .toUpperCase();
    definir(undefined);
    avisar("");
    bloquear(true);
    try {
      const { data, error } = await createClient().rpc("registrar_consulta_fiscal", {
        p,
        p_modo: modo === "venda" ? "venda" : "hipotese",
      });
      if (error) avisar(error.message);
      else definir(data);
    } catch {
      avisar("Não foi possível simular.");
    } finally {
      bloquear(false);
    }
  }
  const tributo = dados.fiscal_tributos.find(
    (t) => t.id === resposta?.fracoes.find((f) => f.regras.length)?.regras[0]?.tributo_id,
  );
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-sm">
      <h3 className="text-lg font-bold">Simulação documental</h3>
      <p>
        Selecione uma versão do estabelecimento e um tributo. Apenas regras aprovadas nesta matriz
        participam da consulta. Cada consulta cria uma versão documental. Não há cálculo nem alteração da
        operação. Os parâmetros informados são hipóteses de enquadramento, inclusive quando ligados a
        vendas fictícias registradas no ERP.
      </p>
      <form
        onSubmit={simular}
        onChange={() => {
          definir(undefined);
          avisar("");
        }}
      >
        <fieldset disabled={ocupado} className="grid min-w-0 gap-3 md:grid-cols-2">
          <label>
            Estabelecimento e regime
            <select className={input} name="perfil_id" required>
              <option value="">Selecione</option>
              {dados.fiscal_perfis.map((x) => (
                <option value={x.id} key={x.id}>
                  {[x.estabelecimento, x.regime, x.modalidade_ibs_cbs, x.inicio, x.estado].join(" · ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tributo simulado
            <select className={input} name="tributo_id" required>
              <option value="">Selecione</option>
              {dados.fiscal_tributos.map((x) => (
                <option value={x.id} key={x.id}>
                  {x.codigo} · {x.nome}
                </option>
              ))}
            </select>
          </label>
          {modo === "venda" ? (
            <p>A data efetiva vem da venda. As evidências são as disponíveis no instante da consulta.</p>
          ) : (
            <label>
              Data simulada
              <input className={input} required type="date" name="data" />
            </label>
          )}
          <label>
            Produto simulado
            <select className={input} required onChange={(e) => carregar(e.target.value)}>
              <option value="">Selecione</option>
              {dados.produtos.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.codigo} · {x.nome}
                </option>
              ))}
            </select>
          </label>
          <label>
            Base da consulta
            <select className={input} value={modo} onChange={(e) => alternar(e.target.value)}>
              <option value="lote">Hipótese por lote</option>
              <option value="saida">Hipótese sobre uma saída</option>
              <option value="venda">Venda registrada · data efetiva do ERP</option>
            </select>
          </label>
          <label>
            {modo === "lote" ? "Lote comercial" : "Saída e quantidade"}
            <select className={input} key={modo} name={modo === "lote" ? "lote" : "saida"} required>
              <option value="">Selecione</option>
              {modo === "lote"
                ? historico?.lotes.map((l) => (
                    <option key={l.id} value={l.id}>
                      Lote {l.ordem} ·{" "}
                      {l.retorno_pendente
                        ? "Devolução pendente"
                        : (opcoesMatriz.procedencia[l.procedencia] ?? "Pendente")}
                    </option>
                  ))
                : historico?.saidas
                    .filter((s) => modo !== "venda" || s.numero !== null)
                    .map((s) => (
                      <option key={s.movimento} value={s.movimento}>
                        Saída {s.ordem} · {s.numero ? "Venda " + s.numero : "Movimento"} · {s.data} ·{" "}
                        {s.quantidade} {s.estorno ? "· Estornada" : ""}
                      </option>
                    ))}
            </select>
          </label>
          {Object.entries({
            operacao: "Operação",
            destinatario: "Perfil do destinatário",
            finalidade: "Finalidade simulada",
          }).map(([k, label]) =>
            k === "operacao" && modo === "venda" ? (
              <label key={k}>
                Operação
                <input className={input} readOnly name="operacao" value="VENDA" />
              </label>
            ) : k === "finalidade" && modo !== "lote" ? (
              <p key={k}>
                A finalidade é lida de cada alocação vigente. A comprovação comercial é verificada
                separadamente.
              </p>
            ) : (
              <label key={k}>
                {label}
                <select name={k} className={input} required>
                  <option value="">Selecione</option>
                  {Object.entries(opcoesMatriz[k]).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            ),
          )}
          {Object.entries({
            uf_origem: "UF de origem",
            uf_destino: "UF de destino",
            municipio_origem: "Município de origem",
            municipio_destino: "Município de destino",
            condicao: "Condição legal",
            beneficio: "Cenário de benefício",
          }).map(([k, label]) => {
            const municipio = k.startsWith("municipio");
            return (
              <label key={k}>
                {label}
                <input
                  name={k}
                  className={input}
                  required={!municipio}
                  maxLength={municipio ? 7 : k.startsWith("uf") ? 2 : 64}
                  placeholder={municipio ? "7 dígitos, se pertinente" : ""}
                />
              </label>
            );
          })}
          <button className="btn btn-primary">
            {ocupado
              ? "Consultando…"
              : modo === "venda"
                ? "Registrar consulta da venda"
                : "Registrar hipótese"}
          </button>
        </fieldset>
      </form>
      {erro && <p role="alert">{erro}</p>}
      {resposta && (
        <div role="status" className="space-y-2 rounded-xl bg-slate-50 p-4 break-words">
          <p className="font-bold">
            {resposta.registro.modo === "venda"
              ? "Venda registrada · análise documental"
              : "Hipótese · sem efeito na operação"}{" "}
            · Versão {resposta.registro.versao}
          </p>
          <p>
            Data efetiva {resposta.registro.data_operacao ?? "sem vínculo"} · Referência{" "}
            {resposta.registro.data_referencia} · Simulação{" "}
            {new Date(resposta.registro.simulado_em).toLocaleString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            })}{" "}
            (São Paulo)
          </p>
          <p>Referência para revisão. Não certifica enquadramento ou valor de tributo.</p>
          <h4 className="font-bold">
            {estados[resposta.situacao]} · {resposta.regime} · {resposta.modalidade} {tributo?.codigo}
          </h4>
          {resposta.motivo && <p>{motivos[resposta.motivo]}</p>}
          {resposta.fracoes.map((f) => (
            <article className="space-y-2 rounded-lg border border-slate-200 bg-white p-3" key={f.ordem}>
              <strong>
                Lote {f.ordem} · {estados[f.situacao]}{" "}
                {f.quantidade !== null && "· Quantidade " + f.quantidade}
              </strong>
              <p>
                {opcoesMatriz.procedencia[f.procedencia ?? ""] ?? "Procedência pendente"} ·{" "}
                {opcoesMatriz.finalidade[f.finalidade ?? ""] ?? "Finalidade pendente"}
              </p>
              {f.motivo && <p>{motivos[f.motivo]}</p>}
              {f.regras.length > 1 && (
                <p className="text-amber-900">
                  Nenhuma regra foi escolhida. Revise os escopos e as vigências.
                </p>
              )}
              {f.regras.map((r) => (
                <div key={r.id} className="border-t border-slate-200 pt-2">
                  <p>
                    Regra {r.id.slice(0, 8)} · {r.inicio} até {r.fim ?? "vigência aberta"}
                  </p>
                  <dl className="grid gap-2 sm:grid-cols-3">
                    {Object.entries(camposResultado).map(([k, n]) => (
                      <div key={k}>
                        <dt className="text-xs text-slate-500">{n}</dt>
                        <dd>{r[k] ?? "Não informado"}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
