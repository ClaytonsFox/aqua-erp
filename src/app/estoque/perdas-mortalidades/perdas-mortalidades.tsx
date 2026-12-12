"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { gerarCsv } from "@/app/financeiro/relatorios/dados";
import type { CabecalhoEmpresa } from "@/lib/empresa";
import { dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";
import { createClient } from "@/lib/supabase/client";
import { categoriasEstoque, dataHoraEstoque } from "../relatorios/dados";
import { abas, montarRelatorio, tipos, type Aba, type Resultado, type Secao } from "./dados";

const button = "btn";
const primary = "btn btn-primary";
const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const stamp = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

const filtrosIniciais = () => {
  const hoje = hojeFinanceiro();
  return { inicio: hoje.slice(0, 7) + "-01", fim: hoje, tipo: "", produto: "", categoria: "", viveiro: "", causa: "", responsavel: "" };
};
type Filtros = ReturnType<typeof filtrosIniciais>;
type Opcao = readonly [string, string];

function Campo({ nome, children }: { nome: string; children: ReactNode }) {
  return <label className="block text-sm font-semibold">{nome}{children}</label>;
}

function Seletor({ nome, opcoes, vazio, value, change, required }: {
  nome: string; opcoes: readonly Opcao[]; vazio: string; value: string; change: (value: string) => void; required?: boolean;
}) {
  return <Campo nome={nome}><select className="input mt-1" value={value} onChange={e => change(e.target.value)} required={required}>
    <option value="">{vazio}</option>{opcoes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
  </select></Campo>;
}

function opcoes(unicas: (string | null)[]): Opcao[] {
  return [...new Set(unicas.filter((item): item is string => Boolean(item)))].sort((a, b) => a.localeCompare(b, "pt-BR"))
    .map(item => [item, item]);
}

export function PerdasMortalidades({ company, novaOcorrencia = false }: { company: CabecalhoEmpresa; novaOcorrencia?: boolean }) {
  const [filtros, setFiltros] = useState(filtrosIniciais);
  const [ativos, setAtivos] = useState(filtros);
  const [rotulos, setRotulos] = useState<Partial<Record<keyof Filtros, string>>>({});
  const [aba, setAba] = useState<Aba>("resumo");
  const [mensal, setMensal] = useState(false);
  const [revisao, setRevisao] = useState(0);
  const [retorno, setRetorno] = useState<{ chave: string; dados?: Resultado; emitido?: string; erro?: string }>();
  const [modal, setModal] = useState<"perda" | "lote" | undefined>(novaOcorrencia ? "perda" : undefined);
  const [aviso, setAviso] = useState("");
  const chave = JSON.stringify([ativos.inicio, ativos.fim, revisao]);
  const atual = retorno?.chave === chave ? retorno : undefined;

  useEffect(() => {
    let vigente = true;
    async function carregar() {
      try {
        const { data, error } = await createClient().rpc("dados_perdas_operacionais", {
          p_inicio: ativos.inicio, p_fim: ativos.fim,
        });
        if (!vigente) return;
        setRetorno(error || !data ? { chave, erro: error?.message ?? "O banco não retornou o relatório." }
          : { chave, dados: data, emitido: new Date().toISOString() });
      } catch {
        if (vigente) setRetorno({ chave, erro: "Não foi possível carregar o relatório." });
      }
    }
    void carregar();
    return () => { vigente = false; };
  }, [chave, ativos.inicio, ativos.fim]);

  const dados = atual?.dados;
  const ocorrencias = dados?.ocorrencias ?? [];
  const produtos = new Map<string, string>();
  for (const p of ocorrencias) produtos.set(p.produto_id, p.produto);
  for (const p of dados?.produtos ?? []) produtos.set(p.id, p.nome);
  const usuarios = new Map(ocorrencias.map(p => [p.criado_por, p.responsavel]));
  const selects: { id: Exclude<keyof Filtros, "inicio" | "fim">; label: string; values: readonly Opcao[] }[] = [
    { id: "tipo", label: "Tipo de ocorrência", values: Object.entries(tipos) },
    { id: "produto", label: "Produto", values: [...produtos].sort((a, b) => a[1].localeCompare(b[1])) },
    { id: "categoria", label: "Categoria", values: Object.entries(categoriasEstoque) },
    { id: "viveiro", label: "Viveiro / tanque", values: opcoes(ocorrencias.map(p => p.viveiro)) },
    { id: "causa", label: "Causa / motivo", values: opcoes(ocorrencias.map(p => p.causa)) },
    { id: "responsavel", label: "Responsável", values: [...usuarios] },
  ];
  const filtradas = ocorrencias.filter(p =>
    (!ativos.tipo || ativos.tipo === p.tipo) && (!ativos.produto || ativos.produto === p.produto_id)
    && (!ativos.categoria || ativos.categoria === p.categoria) && (!ativos.viveiro || ativos.viveiro === p.viveiro)
    && (!ativos.causa || ativos.causa === p.causa) && (!ativos.responsavel || ativos.responsavel === p.criado_por));
  const secoes = dados ? montarRelatorio(aba, filtradas, dados.receitas, mensal) : [];
  const periodo = dataBr(ativos.inicio) + " a " + dataBr(ativos.fim);
  const descricao = selects.filter(s => ativos[s.id]).map(s => s.label + " — " +
    (rotulos[s.id] ?? ativos[s.id])).join(" · ") || "Todas as ocorrências";
  const emitido = atual?.emitido ? dataHoraEstoque(atual.emitido) : "";
  const detalhes = [company.document, company.address, company.city, company.phone, company.email].filter(Boolean).join(" · ");

  function aplicar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRotulos(Object.fromEntries(selects.filter(s => filtros[s.id]).map(s => [
      s.id, s.values.find(([id]) => id === filtros[s.id])?.[1] ?? rotulos[s.id] ?? filtros[s.id],
    ])));
    setAtivos(filtros);
    setRevisao(r => r + 1);
  }

  function exportar() {
    const conteudo = gerarCsv(company.name, abas[aba], periodo, descricao, secoes.map(s => ({
      ...s, linhas: s.total ? [...s.linhas, s.total] : s.linhas,
    })), { decimals: 3, filterLabel: "Filtros", emittedAt: emitido });
    const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "aquaerp-perdas-" + aba + "-" + ativos.fim + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
      <h1 className="text-3xl font-bold">Perdas &amp; Mortalidades</h1>
      <div className="flex flex-wrap gap-2">
        <Link className={button} href="/estoque">Voltar ao estoque</Link>
        <button className={button} disabled={!dados} onClick={() => setModal("lote")}>Gerenciar lote</button>
        <button className={primary} disabled={!dados} onClick={() => setModal("perda")}>Registrar ocorrência</button>
      </div>
    </header>
    <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm print:hidden">
      <form onSubmit={aplicar} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(["inicio", "fim"] as const).map((id, i) => <Campo key={id} nome={i === 0 ? "Data inicial" : "Data final"}>
          <input type="date" required className="input mt-1" value={filtros[id]}
            onChange={e => setFiltros(f => ({ ...f, [id]: e.target.value }))} />
        </Campo>)}
        {selects.map(s => {
          const value = filtros[s.id];
          const values: readonly Opcao[] = value && !s.values.some(([id]) => id === value)
            ? [[value, rotulos[s.id] ?? value], ...s.values] : s.values;
          return <Seletor key={s.id} nome={s.label} opcoes={values} vazio="Todos"
            value={value} change={v => setFiltros(f => ({ ...f, [s.id]: v }))} />;
        })}
        <button className={primary}>Aplicar filtros</button>
      </form>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Relatórios de perdas">
        {(Object.keys(abas) as Aba[]).map(item => <button key={item} aria-pressed={aba === item}
          className={aba === item ? primary : button} onClick={() => setAba(item)}>{abas[item]}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        {aba === "resumo" && <button className={button} onClick={() => setMensal(!mensal)}>
          {mensal ? "Ver evolução diária" : "Ver evolução mensal"}
        </button>}
        <button className={button} disabled={!dados} onClick={exportar}>Exportar Excel / CSV</button>
        <button className={button} disabled={!dados} onClick={() => window.print()}>Imprimir / Salvar PDF</button>
      </div>
    </section>
    {aviso && <p role="status" className="mt-4 rounded-xl bg-teal-50 p-3 text-teal-900 print:hidden">{aviso}</p>}
    {atual?.erro && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-red-800">{atual.erro}</p>}
    {!atual && <p role="status" className="mt-4">Carregando relatório…</p>}
    {dados && <article className="mt-5 space-y-5 rounded-2xl bg-white p-5 shadow-sm print:mt-0 print:p-0 print:shadow-none">
      <header className="border-b border-slate-200 pb-4">
        <p className="text-lg font-bold">{company.name}</p>
        {detalhes && <p className="text-xs text-slate-600">{detalhes}</p>}
        <h2 className="mt-2 text-xl font-semibold">Perdas &amp; Mortalidades — {abas[aba]}</h2>
        <p className="text-sm">Período {periodo} · Emissão {emitido}</p>
        <p className="text-sm">{descricao}</p>
      </header>
      {aba === "resumo" && <p className="text-sm text-slate-600">
        Cada taxa divide o volume perdido pela soma dos saldos imediatamente anteriores às ocorrências, por unidade de medida.
        Esse indicador operacional usa as ocorrências registradas e não representa a mortalidade acumulada do ciclo de produção.
      </p>}
      {aba === "produtos" && <p className="text-sm text-slate-600">
        A perda sobre a receita estima a redução da margem em pontos percentuais. A receita usa os itens de pedidos
        confirmados no período para cada produto, independentemente dos filtros específicos das ocorrências.
      </p>}
      {secoes.map((secao, i) => <section key={secao.titulo}>
        {aba === "resumo" && i === 0
          ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5 print:grid-cols-2">{secao.linhas.map(([label, valor]) =>
            <div key={label} className="rounded-xl border border-slate-200 p-3"><p className="text-sm">{label}</p>
              <p className="mt-1 text-lg font-semibold">{valor}</p></div>)}</div>
          : <>
            {aba === "resumo" && i < 4 && <Grafico secao={secao} coluna={i === 1 ? 1 : 3} />}
            <Tabela secao={secao} />
          </>}
      </section>)}
    </article>}
    {modal && dados && <Lancamento tipo={modal} dados={dados} fechar={() => setModal(undefined)} salvo={() => {
      setAviso(modal === "perda" ? "Ocorrência registrada e estoque atualizado." : "Saldo do lote atualizado.");
      setModal(undefined);
      setRevisao(r => r + 1);
    }} />}
  </>;
}

function Grafico({ secao, coluna }: { secao: Secao; coluna: number }) {
  const maximo = secao.linhas.reduce((max, row) => Math.max(max, Number(row[coluna])), 0);
  if (!maximo) return null;
  return <ul aria-label={secao.titulo} className="mb-4 grid gap-2 print:hidden">
    {secao.linhas.slice(0, 31).map((linha, i) => <li key={i} className="grid grid-cols-[minmax(5rem,1fr)_4fr_auto] items-center gap-2 text-sm">
      <span>{linha[0]}</span><div className="h-3 rounded bg-teal-50">
        <div className="h-full rounded bg-[#087f6a]" style={{ width: (Number(linha[coluna]) / maximo * 100) + "%" }} />
      </div><span>{reais(Number(linha[coluna]))}</span>
    </li>)}
    {secao.linhas.length > 31 && <li className="text-xs text-slate-600">Gráfico com 31 linhas. A tabela contém todos os dados.</li>}
  </ul>;
}

function Tabela({ secao }: { secao: Secao }) {
  const [pagina, setPagina] = useState(0);
  const ultima = Math.max(0, Math.ceil(secao.linhas.length / 40) - 1);
  const atual = Math.min(pagina, ultima);
  const celula = (valor: string | number, coluna: number) =>
    typeof valor === "number" ? secao.colunas[coluna].includes("(R$)") ? reais(valor) : format.format(valor) : valor;
  return <>
    <h3 className="mb-2 font-semibold">{secao.titulo}</h3>
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full border-collapse text-left text-sm print:text-[8pt]">
        <thead className="bg-slate-50"><tr>{secao.colunas.map(c => <th key={c} scope="col" className="p-2">{c}</th>)}</tr></thead>
        <tbody>{secao.linhas.map((linha, i) => <tr key={i}
          className={"border-b print:break-inside-avoid " + (Math.floor(i / 40) === atual ? "" : "hidden print:table-row")}>
          {linha.map((v, c) => <td key={c} className="break-words p-2">{celula(v, c)}</td>)}
        </tr>)}
          {!secao.linhas.length && <tr><td className="p-4 text-slate-500" colSpan={secao.colunas.length}>Sem dados no período filtrado.</td></tr>}
        </tbody>
        {secao.total && <tfoot><tr className="bg-slate-50 font-semibold">{secao.total.map((v, c) =>
          <td key={c} className="p-2">{celula(v, c)}</td>)}</tr></tfoot>}
      </table>
    </div>
    {ultima > 0 && <div className="mt-3 flex items-center gap-3 print:hidden">
      <button className={button} disabled={atual === 0} onClick={() => setPagina(atual - 1)}>Anterior</button>
      <span className="text-sm">Página {atual + 1} de {ultima + 1}</span>
      <button className={button} disabled={atual === ultima} onClick={() => setPagina(atual + 1)}>Próxima</button>
    </div>}
  </>;
}

function Lancamento({ tipo, dados, fechar, salvo }: {
  tipo: "perda" | "lote"; dados: Resultado; fechar: () => void; salvo: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [produto, setProduto] = useState("");
  const [lote, setLote] = useState("");
  const [custo, setCusto] = useState("");
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState(false);
  const cadastro = dados.produtos.find(p => p.id === produto);
  const lotes = dados.lotes.filter(l => l.produto_id === produto);
  const selecionado = lotes.find(l => l.id === lote);
  const saldoLivre = Math.round(((cadastro?.saldo ?? 0) - lotes.reduce((sum, l) => sum + l.saldo, 0)) * 1000) / 1000;
  const saldo = selecionado?.saldo ?? saldoLivre;
  const custoBase = selecionado?.custo_unitario ?? cadastro?.custo ?? 0;

  async function registrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const campo = (name: string) => String(form.get(name) ?? "").trim();
    setBusy(true);
    setErro("");
    try {
      const client = createClient();
      const { error } = tipo === "lote"
        ? await client.rpc("definir_saldo_lote_operacional", {
          p_produto: produto, p_nome: selecionado?.nome ?? campo("nome"), p_viveiro: selecionado?.viveiro ?? campo("viveiro"),
          p_saldo: Number(campo("quantidade")), p_custo: custo === "" ? null : Number(custo),
        })
        : await client.rpc("registrar_perda_operacional", {
          p_id: id, p_produto: produto, p_lote: lote || null, p_tipo: campo("ocorrencia"), p_causa: campo("causa"),
          p_viveiro: campo("viveiro") || null, p_data: campo("data") + ":00-03:00", p_quantidade: Number(campo("quantidade")),
          p_custo: custo === "" ? null : Number(custo), p_observacoes: campo("observacoes") || null,
        });
      if (error) setErro(error.message);
      else salvo();
    } catch {
      setErro("Não foi possível confirmar a gravação. Tente novamente com os mesmos dados.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 print:hidden">
    <form onSubmit={registrar} role="dialog" aria-modal="true" aria-labelledby="perdas-modal"
      className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl bg-white p-5 shadow-xl"
      onKeyDown={e => { if (e.key === "Escape" && !busy) fechar(); }}>
      <h2 id="perdas-modal" className="mb-3 text-xl font-bold">{tipo === "lote" ? "Reserva de saldo por lote" : "Registrar ocorrência"}</h2>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <Seletor nome="Produto / espécie / insumo" opcoes={dados.produtos.map(p => [p.id, p.nome])} vazio="Selecione"
          value={produto} required change={v => { setProduto(v); setLote(""); setCusto(""); }} />
        <Seletor nome="Lote" opcoes={lotes.map(l => [l.id, l.nome + " · " + l.viveiro])}
          vazio={tipo === "lote" ? "Novo lote" : "Estoque geral"} value={lote}
          change={v => { setLote(v); setCusto(tipo === "lote" ? String(lotes.find(l => l.id === v)?.custo_unitario ?? "") : ""); }} />
        {tipo === "lote" && !selecionado && <Campo nome="Identificação do lote">
          <input name="nome" required maxLength={120} className="input mt-1" />
        </Campo>}
        {!selecionado && <Campo nome="Viveiro / tanque">
          <input name="viveiro" required={tipo === "lote"} maxLength={120} className="input mt-1" />
        </Campo>}
        {tipo === "perda" && <>
          <Campo nome="Tipo de ocorrência"><select className="input mt-1" name="ocorrencia" required>
            <option value="">Selecione</option>{Object.entries(tipos).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></Campo>
          <Campo nome="Causa / motivo"><input name="causa" required maxLength={160} className="input mt-1" placeholder="Ex. Hipóxia" /></Campo>
          <Campo nome="Data e hora (Brasília)"><input name="data" type="datetime-local" required className="input mt-1"
            defaultValue={stamp.format(new Date()).replace(" ", "T")} /></Campo>
        </>}
        <Campo nome={tipo === "lote" ? "Saldo reservado" : "Quantidade perdida"}>
          <input key={produto + lote} name="quantidade" type="number" min={tipo === "lote" ? 0 : .001}
            defaultValue={tipo === "lote" ? selecionado?.saldo : undefined} step=".001" required className="input mt-1" />
        </Campo>
        <Campo nome="Custo unitário (R$)">
          <input type="number" step=".01" min="0" className="input mt-1"
            value={custo}
            onChange={e => setCusto(e.target.value)} placeholder={cadastro ? custoBase.toLocaleString("pt-BR",{maximumFractionDigits:6}) : ""} />
          {tipo==="perda" && cadastro && <small>Em branco, usa o custo do lote ou a média do produto com precisão integral.</small>}
        </Campo>
        {tipo === "perda" && <div className="sm:col-span-2"><Campo nome="Observações">
          <textarea name="observacoes" maxLength={1000} className="input mt-1" />
        </Campo></div>}
      </fieldset>
      {cadastro && <p className="mt-3 text-sm text-slate-600">{tipo === "lote"
        ? "Saldo disponível para esta reserva: " + format.format(saldoLivre + (selecionado?.saldo ?? 0)) + " " + cadastro.unidade + ". Informe zero para liberar o saldo reservado."
        : "Saldo disponível: " + format.format(saldo) + " " + cadastro.unidade + "."}</p>}
      {erro && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={button} disabled={busy} onClick={fechar}>Cancelar</button>
        <button className={primary} disabled={busy || !produto}>{busy ? "Salvando…" : "Salvar"}</button>
      </div>
    </form>
  </div>;
}
