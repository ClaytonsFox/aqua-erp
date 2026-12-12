"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CampoRecibo, ReciboImpressao } from "@/components/recibo-impressao";
import { carregarReciboVenda, ReciboVenda, type DadosRecibo } from "@/app/vendas/recibo-venda";
import { createClient } from "@/lib/supabase/client";
import type { CabecalhoEmpresa } from "@/lib/empresa";
import { centavos, dataBr, hojeFinanceiro, reais, type GrupoDre, type TipoTitulo } from "@/lib/financeiro";
import type { CatalogosContabeis } from "@/lib/contabilidade";
import { Parcelas } from "@/components/parcelas";
import { RecebimentosCartao } from "./recebimentos-cartao";

type Account = { id: string; nome: string; ativo: boolean };
type Partner = { id: string; nome_razao_social: string; tipo: string; ativo: boolean };
export type Title = {
  id: string; tipo: TipoTitulo; descricao: string; status: "aberto" | "parcial" | "quitado" | "cancelado" | "vencido";
  parceiro_id: string | null; conta_financeira_id: string | null; categoria: string | null; centro_custo: string | null;
  grupo_dre: GrupoDre | null; venda_id: string | null; competencia: string; vencimento: string; pagamento: string | null;
  categoria_id: string | null; centro_custo_id: string | null; classificacao_dre_id: string | null;
  forma_pagamento: string | null;
  valor_original: number; valor_pago: number; valor_bruto: number | null; valor_taxa: number;
  adquirente_id: string | null; conciliado: boolean; recorrencia_parcela: number | null; recorrencia_total: number | null;
  parcelamento_id?: string | null;
  compra_id?: string | null;
  compras_codigos?: {codigo:string}|null;
};
type Payment = {
  id: string; data_baixa: string; principal: number; juros: number; multa: number; desconto: number;
  forma_pagamento: string; valor_efetivo: number; conta_financeira_id: string | null;
  data_estorno?: string | null; motivo_estorno?: string | null;
};
type Dialog = { mode: "edit"; title?: Title; immediate?: boolean } | { mode: "payment" | "cancel"; title: Title }
  | { mode: "history"; title: Title; paymentId?: string };

const primary = "btn btn-primary";
const quiet = "btn";
const pageSize = 30;
const saldo = (item: Title) => Math.max(0, (centavos(item.valor_original) - centavos(item.valor_pago)) / 100);
const editable = (item: Title) => !item.venda_id && !item.conciliado && item.valor_pago === 0
  && (item.status === "aberto" || item.status === "vencido");
const payable = (item: Title) => !(item.venda_id && item.adquirente_id)
  && saldo(item) > 0 && !item.conciliado && !["quitado", "cancelado"].includes(item.status);

export function Financeiro({ partners, accounts, company, catalogos, podeConsultarCompra, podeConsultarVenda, initialTitle, newExpense, requestedPayment }: {
  partners: Partner[]; accounts: Account[]; company: CabecalhoEmpresa; podeConsultarCompra: boolean; podeConsultarVenda: boolean;
  catalogos: CatalogosContabeis;
  initialTitle?: Title | null; newExpense?: boolean; requestedPayment?: boolean;
}) {
  const [today] = useState(hojeFinanceiro);
  const [type, setType] = useState("todos");
  const [state, setState] = useState("ativos");
  const [account, setAccount] = useState("");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("");
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; rows: Title[]; more: boolean; error?: string }>();
  const [dialog, setDialog] = useState<Dialog | undefined>(() => initialTitle && payable(initialTitle)
    ? { mode: "payment", title: initialTitle }
    : newExpense ? { mode: "edit" } : undefined);
  const [message, setMessage] = useState(() => requestedPayment && (!initialTitle || !payable(initialTitle))
    ? "Este título não está disponível para baixa." : "");
  const [latestReceipt, setLatestReceipt] = useState<{ title: Title; paymentId: string }>();
  const queryKey = JSON.stringify([type, state, account, search, period, page, revision]);
  const current = result?.key === queryKey ? result : undefined;

  useEffect(() => {
    let live = true;
    const timeout = setTimeout(async () => {
      try {
        const codigo = search.trim().toUpperCase().match(/^CMP[- ]?([0-9]+)$/)?.[1];
        const colunas = codigo ? "*,compras_codigos!inner(codigo)" : "*,compras_codigos(codigo)";
        let query = createClient().from("financeiro").select(colunas).or("venda_id.is.null,adquirente_id.is.null");
        if (codigo) query=query.eq("compras_codigos.codigo","CMP-"+codigo.padStart(6,"0"));
        if (type !== "todos") query = query.eq("tipo", type);
        if (account) query = query.eq("conta_financeira_id", account);
        if (!codigo && search.trim()) query = query.ilike("descricao", `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`);
        if (state === "ativos") query = query.in("status", ["aberto", "parcial", "vencido"]);
        else if (state !== "todos") query = query.eq("status", state);
        if (period) {
          const [year, month] = period.split("-").map(Number);
          const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
          query = query.gte("vencimento", `${period}-01`).lt("vencimento", next);
        }
        const { data, error } = await query.order("vencimento").order("id")
          .range(page * pageSize, (page + 1) * pageSize).overrideTypes<Title[],{merge:false}>();
        if (!live) return;
        setResult({ key: queryKey, rows: (data ?? []).slice(0, pageSize), more: (data?.length ?? 0) > pageSize, error: error?.message });
      } catch (failure) {
        if (live) setResult({ key: queryKey, rows: [], more: false, error: falha(failure) });
      }
    }, 180);
    return () => { live = false; clearTimeout(timeout); };
  }, [account, page, period, queryKey, search, state, type]);

  function finish(text: string, receipt?: { title: Title; paymentId: string }) {
    setDialog(undefined);
    setMessage(text);
    setLatestReceipt(receipt);
    setRevision(value => value + 1);
    setPage(0);
  }

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-bold">Contas a pagar e a receber</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/financeiro/painel" className={quiet}>Painel gerencial</Link>
          <Link href="/financeiro/relatorios" className={quiet}>Relatórios</Link>
          <Link href="/financeiro/adquirentes" className={quiet}>Adquirentes</Link>
          <Link href="/financeiro/caixa" className={quiet}>Transferências</Link>
          <Link href="/financeiro/conciliacao?aba=repasses" className={quiet}>Repasses de cartão</Link>
          <button className={quiet} onClick={() => setDialog({ mode: "edit", immediate: true })}>Lançamento à vista</button>
          <button className={primary} onClick={() => setDialog({ mode: "edit" })}>Novo título</button>
        </div>
      </header>
      <RecebimentosCartao onReceived={()=>finish("")} />
      <section className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm md:grid-cols-3 xl:grid-cols-5">
        <Field label="Descrição ou CMP-…"><input className="input" placeholder="Ex.: CMP-000001" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} /></Field>
        <Field label="Tipo"><select className="input" value={type} onChange={e => { setType(e.target.value); setPage(0); }}>
          <option value="todos">Todos</option><option value="pagar">A pagar</option><option value="receber">A receber</option>
        </select></Field>
        <Field label="Situação"><select className="input" value={state} onChange={e => { setState(e.target.value); setPage(0); }}>
          <option value="ativos">Em aberto</option><option value="todos">Todas</option><option value="parcial">Parcial</option>
          <option value="quitado">Quitado</option><option value="cancelado">Cancelado</option>
        </select></Field>
        <Field label="Conta"><select className="input" value={account} onChange={e => { setAccount(e.target.value); setPage(0); }}>
          <option value="">Todas</option>{accounts.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
        </select></Field>
        <Field label="Mês de vencimento"><input type="month" className="input" value={period} onChange={e => { setPeriod(e.target.value); setPage(0); }} /></Field>
      </section>
      {message && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 p-3">
        <p role="status">{message}</p>
        {latestReceipt && <button className={quiet} onClick={() => setDialog({ mode: "history", ...latestReceipt })}>
          Imprimir recibo
        </button>}
      </div>}
      <section className="mt-4 overflow-x-auto rounded-2xl bg-white shadow-sm">
        {!current && <p role="status" className="p-5">Carregando títulos…</p>}
        {current?.error && <p role="alert" className="p-5 text-red-700">{current.error}</p>}
        {current && !current.error && <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="bg-slate-50"><tr>
            {["Título", "Classificação", "Vencimento", "Valor", "Em aberto", "Situação", "Ações"].map(label => <th key={label} className="p-4">{label}</th>)}
          </tr></thead>
          <tbody>{current.rows.map(item => <tr key={item.id} className="border-t">
            <td className="p-4"><strong>{item.descricao}</strong>
              <div className="text-xs text-slate-600">{item.venda_id && item.adquirente_id
                ? `Repasse a receber · ${catalogos.adquirentes.find(a=>a.id===item.adquirente_id)?.nome ?? "Adquirente"}`
                : `${item.tipo === "pagar" ? "A pagar" : "A receber"} · ${partners.find(p => p.id === item.parceiro_id)?.nome_razao_social ?? "Sem parceiro"}`}</div>
              {item.compra_id && <div className="text-xs text-teal-700">
                {item.compras_codigos && (podeConsultarCompra
                  ? <Link className="font-bold underline" href={"/compras/"+item.compras_codigos.codigo}>{item.compras_codigos.codigo}</Link>
                  : item.compras_codigos.codigo)} · Entrada registrada no estoque
              </div>}
              {item.recorrencia_total && <div className="text-xs text-slate-600">Recorrência {item.recorrencia_parcela}/{item.recorrencia_total}</div>}
            </td>
            <td className="p-4">{catalogos.categorias.find(c=>c.id===item.categoria_id || c.codigo===item.categoria)?.nome ?? item.categoria ?? "Sem categoria"}
              <div className="text-xs text-slate-600">{catalogos.centros.find(c=>c.id===item.centro_custo_id)?.nome ?? item.centro_custo ?? "Sem centro"}</div>
              {item.classificacao_dre_id && <div className="text-xs text-slate-600">{catalogos.classes.find(c=>c.id===item.classificacao_dre_id)?.nome}</div>}
            </td>
            <td className="whitespace-nowrap p-4">{dataBr(item.vencimento)}</td>
            <td className="whitespace-nowrap p-4">{reais(item.valor_original)}
              {item.adquirente_id && <div className="text-xs text-slate-600">Bruto {reais(item.valor_bruto ?? item.valor_original)} · Taxa {reais(item.valor_taxa)}</div>}
            </td>
            <td className="whitespace-nowrap p-4">{reais(item.status === "cancelado" || item.status === "quitado" ? 0 : saldo(item))}</td>
            <td className="p-4"><Situation item={item} today={today} /></td>
            <td className="p-4"><div className="flex flex-wrap gap-1 text-xs">
              {payable(item) && <button className={quiet} onClick={() => setDialog({ mode: "payment", title: item })}>Dar baixa</button>}
              <button className={quiet} onClick={() => setDialog({ mode: "history", title: item })}>Baixas e recibos</button>
              {editable(item) && <>
                <button className={quiet} onClick={() => setDialog({ mode: "edit", title: item })}>Editar</button>
                <button className={quiet} onClick={() => setDialog({ mode: "cancel", title: item })}>Cancelar</button>
              </>}
            </div></td>
          </tr>)}</tbody>
        </table>}
        {current && !current.error && !current.rows.length && <p className="p-6 text-slate-600">Nenhum título encontrado.</p>}
      </section>
      {(page > 0 || current?.more) && <div className="mt-4 flex items-center gap-3 text-sm">
        <button className={quiet} disabled={!page} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page + 1}</span>
        <button className={quiet} disabled={!current?.more} onClick={() => setPage(page + 1)}>Próxima</button>
      </div>}
      {dialog?.mode === "edit" && <TitleForm title={dialog.title} immediate={dialog.immediate}
        today={today} partners={partners} accounts={accounts} catalogos={catalogos} close={() => setDialog(undefined)} done={message => {
          finish(message);
          if (dialog.immediate) setState("quitado");
        }} />}
      {dialog?.mode === "payment" && <PaymentForm title={dialog.title} today={today} accounts={accounts} catalogos={catalogos} close={() => setDialog(undefined)}
        done={(text, paymentId) => finish(text, paymentId ? { title: dialog.title, paymentId } : undefined)} />}
      {dialog?.mode === "history" && <PaymentHistory title={dialog.title} accounts={accounts}
        podeConsultarVenda={podeConsultarVenda}
        partner={partners.find(item => item.id === dialog.title.parceiro_id)?.nome_razao_social}
        company={company} paymentId={dialog.paymentId} close={() => setDialog(undefined)}
        reversed={() => {
          finish("Baixa estornada. O saldo do título foi atualizado.");
          setState("ativos");
        }} />}
      {dialog?.mode === "cancel" && <CancelForm title={dialog.title} close={() => setDialog(undefined)} done={finish} />}
    </>
  );
}

function Situation({ item, today }: { item: Title; today: string }) {
  const base = "inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold";
  if (item.status === "quitado") return <span className={`${base} bg-emerald-100 text-emerald-800`}>Quitado</span>;
  if (item.status === "cancelado") return <span className={`${base} bg-slate-100 text-slate-700`}>Cancelado</span>;
  const overdue = item.vencimento < today;
  const dueToday = item.vencimento === today;
  const color = overdue ? "bg-red-100 text-red-800" : dueToday ? "bg-yellow-100 text-yellow-900" : "bg-blue-100 text-blue-800";
  return <div><span className={`${base} ${color}`}>{overdue ? "Vencido" : dueToday ? "Vence hoje" : "A vencer"}</span>
    {item.status === "parcial" && <span className="mt-1 block text-xs">Baixa parcial</span>}</div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm font-semibold">{label}<span className="mt-1 block">{children}</span></label>;
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/40 p-4">
    <section role="dialog" aria-modal="true" aria-label={title} className="mx-auto my-8 max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{title}</h2><button className={quiet} onClick={close}>Fechar</button>
      </div>
      {children}
    </section>
  </div>;
}

function falha(failure: unknown) {
  return failure && typeof failure === "object" && "message" in failure
    ? String(failure.message) : "Não foi possível concluir a operação.";
}

function useMutation(done: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<string>) {
    setError("");
    setBusy(true);
    try {
      done(await action());
    } catch (failure) {
      setError(falha(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function TitleForm({ title, immediate, today, partners, accounts, catalogos, close, done }: {
  title?: Title; immediate?: boolean; today: string; partners: Partner[]; accounts: Account[]; catalogos: CatalogosContabeis;
  close: () => void; done: (message: string) => void;
}) {
  const [type, setType] = useState<TipoTitulo>(title?.tipo ?? "pagar");
  const [partner, setPartner] = useState(title?.parceiro_id ?? "");
  const [operation] = useState(() => crypto.randomUUID());
  const [modo,setModo] = useState("unico");
  const [valor,setValor] = useState(String(title?.valor_original ?? ""));
  const [quantidade,setQuantidade] = useState(2);
  const [primeiro,setPrimeiro] = useState(title?.vencimento ?? today);
  const parcelado=modo==="parcelado";
  const recorrente=modo==="recorrente";
  const [classe, setClasse] = useState(() => {
    const atual = catalogos.classes.find(c => c.ativo && c.id === title?.classificacao_dre_id);
    return atual?.codigo ?? catalogos.classes.find(c => c.ativo && c.codigo === (title?.grupo_dre ?? "administrativo"))?.codigo ?? "";
  });
  const { busy, error, run } = useMutation(done);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const sb = createClient();
      const fields = {
        p_tipo: type, p_descricao: form.get("descricao"),
        p_parceiro: partner || null, p_categoria: form.get("categoria"), p_centro: form.get("centro"),
        p_grupo: type === "pagar" ? "@dre:" + classe : null, p_conta: form.get("conta") || null,
        p_valor: Number(form.get("valor")),
      };
      if (immediate) {
        const { error } = await sb.rpc("registrar_lancamento_caixa", {
          ...fields, p_id: operation, p_data: form.get("data"), p_forma: form.get("forma"),
        });
        if (error) throw error;
        return "Lançamento registrado e baixado no caixa.";
      }
      if (parcelado) {
        const {error}=await sb.rpc("criar_titulo_parcelado",{
          ...fields,p_operacao:operation,p_competencia:form.get("competencia"),p_vencimento:primeiro,p_parcelas:quantidade
        });
        if(error) throw error;
        return `Total de ${reais(fields.p_valor)} dividido em ${quantidade} parcelas.`;
      }
      const { data, error } = await sb.rpc("salvar_titulo_financeiro", {
        ...fields, p_id: title?.id ?? null,
        p_competencia: form.get("competencia"), p_vencimento: form.get("vencimento"),
        p_meses: recorrente ? quantidade : 1,
      });
      if (error) throw error;
      return data > 1 ? `${data} títulos mensais criados.` : title ? "Título atualizado." : "Título criado.";
    });
  }

  return <Modal title={immediate ? "Lançamento à vista" : title ? "Editar título" : "Novo título"} close={close}>
    <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <Field label="Tipo"><select className="input" value={type} onChange={e => { setType(e.target.value as TipoTitulo); setPartner(""); }}>
        <option value="pagar">Conta a pagar</option><option value="receber">Conta a receber</option>
      </select></Field>
      <Field label="Descrição"><input className="input" name="descricao" required defaultValue={title?.descricao} /></Field>
      <Field label={type === "pagar" ? "Fornecedor" : "Cliente"}><select className="input" value={partner} onChange={e => setPartner(e.target.value)}>
        <option value="">Sem parceiro</option>{partners.filter(p => p.ativo && (p.tipo === "ambos" || p.tipo === (type === "pagar" ? "fornecedor" : "cliente")))
          .map(p => <option key={p.id} value={p.id}>{p.nome_razao_social}</option>)}
      </select></Field>
      {!immediate && <Field label="Conta prevista"><AccountSelect accounts={accounts} defaultValue={title?.conta_financeira_id} /></Field>}
      <Field label="Categoria"><select className="input" name="categoria" defaultValue={title?.categoria ?? ""}>
        <option value="">Sem categoria</option>
        {title?.categoria && !catalogos.categorias.some(c=>c.codigo===title.categoria && c.ativo) &&
          <option value={title.categoria}>{title.categoria} (histórico)</option>}
        {catalogos.categorias.filter(c=>c.ativo).map(c=><option key={c.id} value={c.codigo}>{c.nome}</option>)}
      </select>
      </Field>
      <Field label="Centro de custo"><select className="input" name="centro" defaultValue={title?.centro_custo ?? ""} onChange={e => {
        const centro = catalogos.centros.find(c=>c.codigo===e.target.value);
        const padrao = catalogos.classes.find(c=>c.ativo && c.id===centro?.classificacao_dre_id);
        if (padrao) setClasse(padrao.codigo);
      }}>
        <option value="">Sem centro de custo</option>
        {title?.centro_custo && !catalogos.centros.some(c=>c.codigo===title.centro_custo && c.ativo) &&
          <option value={title.centro_custo}>{title.centro_custo} (histórico)</option>}
        {catalogos.centros.filter(c=>c.ativo).map(c=><option key={c.id} value={c.codigo}>{c.nome}</option>)}
      </select>
      </Field>
      {type === "pagar" && <Field label="Classificação na DRE"><select className="input" value={classe} required onChange={e=>setClasse(e.target.value)}>
        <option value="">Selecione</option>
        {catalogos.classes.filter(c=>c.ativo).map(c=><option key={c.id} value={c.codigo}>{c.nome}</option>)}
      </select></Field>}
      {immediate ? <>
        <Field label="Data efetiva"><input className="input" type="date" name="data" required defaultValue={today} max={today} /></Field>
        <PagamentoCatalogado accounts={accounts} catalogos={catalogos} required />
      </> : <>
        <Field label="Competência"><input className="input" type="date" name="competencia" required defaultValue={title?.competencia ?? today} /></Field>
        <Field label={modo==="unico"?"Vencimento":"Primeiro vencimento"}><input className="input" type="date" name="vencimento" required value={primeiro} onChange={e=>setPrimeiro(e.target.value)} /></Field>
      </>}
      {!title && !immediate && <Field label="Forma de lançamento">
        <select className="input" value={modo} onChange={e=>{setModo(e.target.value);setQuantidade(2);}}>
          <option value="unico">Título único</option>
          <option value="parcelado">Parcelamento · dividir o total</option>
          <option value="recorrente">Recorrência · repetir o valor mensal</option>
        </select>
      </Field>}
      <Field label={immediate ? "Valor efetivo" : recorrente ? "Valor por mês" : "Valor total"}><input className="input" name="valor" type="number" step="0.01" min={parcelado?quantidade/100:0.01} required value={valor} onChange={e=>setValor(e.target.value)} /></Field>
      {modo!=="unico" && <Field label={parcelado?"Parcelas mensais":"Meses de repetição"}>
        <input className="input" type="number" min="2" max={parcelado?12:120} value={quantidade || ""} required onChange={e=>setQuantidade(Number(e.target.value))}/>
      </Field>}
      {parcelado && <>
        <p className="col-span-full text-sm">Uma única compra ou cobrança. Todas as parcelas mantêm a competência informada.</p>
        <Parcelas total={centavos(Number(valor))} quantidade={quantidade} primeiro={primeiro}/>
      </>}
      {recorrente && <p className="col-span-full rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
        O valor se repete a cada mês, com competências diferentes. {quantidade} × {reais(Number(valor))} = <strong>{reais(centavos(Number(valor))*quantidade/100)}</strong>.
      </p>}
      {error && <p role="alert" className="text-red-700 sm:col-span-2">{error}</p>}
      <button disabled={busy} className={`${primary} sm:col-span-2`}>{busy ? "Salvando…" : immediate ? "Registrar no caixa" : parcelado ? "Criar parcelas" : recorrente ? "Criar recorrência" : "Salvar título"}</button>
    </form>
  </Modal>;
}

function AccountSelect({ accounts, defaultValue, required }: { accounts: Account[]; defaultValue?: string | null; required?: boolean }) {
  return <select className="input" name="conta" defaultValue={defaultValue ?? ""} required={required}>
    <option value="">{required ? "Selecione a conta" : "Sem conta informada"}</option>
    {accounts.filter(item => item.ativo).map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
  </select>;
}

function PagamentoCatalogado({ accounts, catalogos, title, required }: {
  accounts: Account[]; catalogos: CatalogosContabeis; title?: Title; required?: boolean;
}) {
  const [codigo, setCodigo] = useState("");
  const [conta, setConta] = useState(title?.conta_financeira_id ?? "");
  const opcoes = catalogos.formas.filter(f=>f.ativo && (!f.adquirente_id ||
    (f.adquirente_id===title?.adquirente_id && catalogos.adquirentes.some(a=>a.id===f.adquirente_id && a.ativo))));
  const forma = opcoes.find(f=>f.codigo===codigo);
  const vinculada = forma?.conta_financeira_id ?? catalogos.adquirentes.find(a=>a.id===forma?.adquirente_id)?.conta_financeira_id;
  return <>
    <Field label="Forma de pagamento"><select className="input" name="forma" value={codigo} required onChange={e=>setCodigo(e.target.value)}>
      <option value="">Selecione a forma de pagamento</option>
      {opcoes.map(f=><option key={f.id} value={f.codigo}>{f.nome}</option>)}
    </select></Field>
    <Field label="Conta efetiva">{vinculada ? <>
      <input type="hidden" name="conta" value={vinculada} />
      <p>{accounts.find(a=>a.id===vinculada && a.ativo)?.nome ?? "Conta vinculada indisponível"}</p>
    </> : <select className="input" name="conta" value={conta} onChange={e=>setConta(e.target.value)} required={required}>
      <option value="">Selecione a conta</option>
      {accounts.filter(a=>a.ativo).map(a=><option key={a.id} value={a.id}>{a.nome}</option>)}
    </select>}</Field>
  </>;
}

function PaymentForm({ title, today, accounts, catalogos, close, done }: {
  title: Title; today: string; accounts: Account[]; catalogos: CatalogosContabeis;
  close: () => void; done: (message: string, paymentId?: string) => void;
}) {
  const remaining = saldo(title);
  const [operation] = useState(() => crypto.randomUUID());
  const [mode, setMode] = useState("total");
  const [principal, setPrincipal] = useState(String(remaining));
  const [interest, setInterest] = useState("0");
  const [penalty, setPenalty] = useState("0");
  const [discount, setDiscount] = useState("0");
  const actualPrincipal = mode === "total" ? remaining : Number(principal);
  const effective = (centavos(actualPrincipal) + centavos(Number(interest)) + centavos(Number(penalty)) - centavos(Number(discount))) / 100;
  const parcelando = mode === "parcelar";
  const podeParcelar = title.valor_pago === 0 && !title.conciliado && !title.venda_id
    && !title.adquirente_id && !title.recorrencia_total && !title.parcelamento_id && centavos(remaining) >= 2;
  const { busy, error, run } = useMutation(message => done(message, parcelando ? undefined : operation));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      if (parcelando) {
        const { error } = await createClient().rpc("parcelar_titulo_financeiro", {
          p_titulo: title.id, p_parcelas: Number(form.get("parcelas")),
          p_primeiro: form.get("primeiro"), p_valor_esperado: remaining,
        });
        if (error) throw error;
        return "Parcelas criadas em aberto.";
      }
      const { error } = await createClient().rpc("baixar_titulo_financeiro", {
        p_titulo: title.id, p_data: form.get("data"), p_principal: actualPrincipal, p_juros: Number(interest),
        p_multa: Number(penalty), p_desconto: Number(discount), p_forma: form.get("forma"),
        p_conta: form.get("conta") || null, p_saldo_esperado: remaining, p_operacao: operation,
      });
      if (error) throw error;
      return actualPrincipal === remaining ? "Título quitado." : "Baixa parcial registrada.";
    });
  }

  return <Modal title={title.tipo === "pagar" ? "Registrar pagamento" : "Registrar recebimento"} close={close}>
    <p className="mb-4">{title.descricao} · Saldo de principal <strong>{reais(remaining)}</strong></p>
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Operação"><select className="input" value={mode} disabled={busy} onChange={e => setMode(e.target.value)}>
        <option value="total">Total</option>{remaining > 0.01 && <option value="parcial">Parcial</option>}
        {podeParcelar && <option value="parcelar">Parcelar título</option>}
      </select></Field>
      {parcelando ? <>
        <Field label="Quantidade de parcelas"><input className="input" name="parcelas" type="number"
          min="2" max={Math.min(12,centavos(remaining))} step="1" defaultValue="2" required /></Field>
        <Field label="Primeiro vencimento"><input className="input" name="primeiro" type="date" defaultValue={title.vencimento} required /></Field>
        <p className="text-sm text-slate-600 sm:col-span-2">O saldo será dividido em parcelas mensais. Cada parcela ficará em aberto para baixa na data do pagamento.</p>
      </> : <>
      {mode === "parcial" && <Field label="Principal a baixar"><input className="input" type="number" required
        step="0.01" min="0.01" max={(centavos(remaining) - 1) / 100} value={principal} onChange={e => setPrincipal(e.target.value)} /></Field>}
      <Field label="Data efetiva"><input className="input" type="date" name="data" defaultValue={today} max={today} required /></Field>
      <PagamentoCatalogado accounts={accounts} catalogos={catalogos} title={title} />
      {([
        ["Juros", interest, setInterest], ["Multa", penalty, setPenalty], ["Desconto", discount, setDiscount],
      ] as const).map(([label, value, change]) => <Field label={label} key={label}>
        <input className="input" type="number" step="0.01" min="0" value={value} onChange={e => change(e.target.value)} />
      </Field>)}
      <p className="rounded-xl bg-emerald-50 p-3 sm:col-span-2">Valor efetivo <strong>{reais(effective)}</strong></p>
      </>}
      {error && <p role="alert" className="text-red-700 sm:col-span-2">{error}</p>}
      <button className={`${primary} sm:col-span-2`} disabled={busy || (!parcelando && effective < 0)}>
        {busy ? "Registrando…" : parcelando ? "Criar parcelas" : "Confirmar baixa"}
      </button>
    </form>
  </Modal>;
}

function PaymentHistory({ title, accounts, partner, company, paymentId, close, reversed, podeConsultarVenda }: {
  title: Title; accounts: Account[]; partner?: string; company: CabecalhoEmpresa; paymentId?: string; close: () => void;
  reversed: () => void; podeConsultarVenda: boolean;
}) {
  const [rows, setRows] = useState<Payment[]>();
  const [selectedId, setSelectedId] = useState(paymentId);
  const [reversing, setReversing] = useState<Payment>();
  const [error, setError] = useState("");
  const [comprovante, setComprovante] = useState<DadosRecibo>();
  const [carregandoVenda, setCarregandoVenda] = useState(false);
  const [erroVenda, setErroVenda] = useState("");
  const reversal = useMutation(reversed);
  useEffect(() => {
    let live = true;
    void Promise.resolve(createClient().from("financeiro_baixas").select("*")
      .eq("financeiro_id", title.id).order("data_baixa").order("criado_em")).then(({ data, error }) => {
      if (!live) return;
      if (error) setError(error.message);
      else setRows(data);
    }).catch(failure => { if (live) setError(falha(failure)); });
    return () => { live = false; };
  }, [title.id]);

  const legacyPayment: Payment | undefined = rows?.length === 0 && title.pagamento && title.valor_pago > 0
    ? {
        id: title.id, data_baixa: title.pagamento, principal: title.valor_pago, juros: 0, multa: 0, desconto: 0,
        forma_pagamento: title.forma_pagamento ?? "Não informada", valor_efetivo: title.valor_pago,
        conta_financeira_id: title.conta_financeira_id,
      }
    : undefined;
  const payments = legacyPayment ? [legacyPayment] : rows ?? [];
  const selected = payments.find(payment => payment.id === selectedId && !payment.data_estorno);
  if (reversing) {
    const payment = reversing;
    return <Modal title="Estornar baixa" close={() => { if (!reversal.busy) setReversing(undefined); }}>
      <p className="mb-4 text-sm">{title.descricao} · {dataBr(payment.data_baixa)} · <strong>{reais(payment.valor_efetivo)}</strong></p>
      <p className="mb-4 text-sm">O registro original ficará no histórico. O principal voltará ao saldo em aberto, e o valor efetivo terá uma contrapartida no fluxo de caixa.</p>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void reversal.run(async () => {
          const { error } = await createClient().rpc("estornar_baixa_financeira", {
            p_titulo: title.id, p_baixa: legacyPayment ? null : payment.id,
            p_data: form.get("data"), p_motivo: form.get("motivo"),
          });
          if (error) throw error;
          return "Baixa estornada.";
        });
      }}>
        <Field label="Data do estorno"><input className="input" type="date" name="data"
          min={payment.data_baixa} max={hojeFinanceiro()} defaultValue={hojeFinanceiro()} required /></Field>
        <Field label="Motivo do estorno"><textarea className="input" name="motivo" maxLength={500} required /></Field>
        {reversal.error && <p role="alert" className="text-sm text-red-700">{reversal.error}</p>}
        <button className="btn btn-danger"
          disabled={reversal.busy}>{reversal.busy ? "Estornando…" : "Confirmar estorno"}</button>
      </form>
    </Modal>;
  }

  async function abrirComprovante() {
    if (!title.venda_id || carregandoVenda) return;
    setCarregandoVenda(true);
    setErroVenda("");
    try {
      setComprovante(await carregarReciboVenda(title.venda_id));
    } catch (failure) {
      setErroVenda(falha(failure));
    } finally {
      setCarregandoVenda(false);
    }
  }
  const acaoVenda = podeConsultarVenda && title.venda_id && <>
    <button type="button" className={quiet} disabled={carregandoVenda} onClick={abrirComprovante}>
      {carregandoVenda ? "Carregando venda…" : "Comprovante da venda"}
    </button>
    {erroVenda && <p role="alert" className="w-full text-sm text-red-700">{erroVenda}</p>}
  </>;

  if (comprovante) return <ReciboVenda receipt={comprovante} company={company} close={() => setComprovante(undefined)} />;

  if (selected) {
    const receiptTitle = title.tipo === "receber" ? "Recibo de recebimento" : "Comprovante de pagamento";
    return <ReciboImpressao title={receiptTitle} company={company} close={() => setSelectedId(undefined)} acoes={acaoVenda}>
      <header className="sale-receipt-separator"><strong>{receiptTitle}</strong></header>
      <dl className="sale-receipt-separator">
        <CampoRecibo label="Referência">{title.descricao}</CampoRecibo>
        <CampoRecibo label="Data">{dataBr(selected.data_baixa)}</CampoRecibo>
        <CampoRecibo label={title.tipo === "receber" ? "Recebido de" : "Pago a"}>{partner}</CampoRecibo>
        <CampoRecibo label="Forma">{selected.forma_pagamento}</CampoRecibo>
        <CampoRecibo label="Conta">{accounts.find(item => item.id === selected.conta_financeira_id)?.nome}</CampoRecibo>
      </dl>
      <dl className="sale-receipt-separator sale-receipt-totals">
        <CampoRecibo label="Principal">{reais(selected.principal)}</CampoRecibo>
        {selected.juros > 0 && <CampoRecibo label="Juros">{reais(selected.juros)}</CampoRecibo>}
        {selected.multa > 0 && <CampoRecibo label="Multa">{reais(selected.multa)}</CampoRecibo>}
        {selected.desconto > 0 && <CampoRecibo label="Desconto">{reais(selected.desconto)}</CampoRecibo>}
        <CampoRecibo label={title.tipo === "receber" ? "Total recebido" : "Total pago"}>{reais(selected.valor_efetivo)}</CampoRecibo>
      </dl>
    </ReciboImpressao>;
  }

  return <Modal title={`Baixas de ${title.descricao}`} close={close}>
    {acaoVenda && <div className="mb-3">{acaoVenda}</div>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!rows && !error && <p role="status">Carregando baixas…</p>}
    {title.conciliado && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm">
      Para estornar esta baixa, desfaça o vínculo em <Link href="/financeiro/conciliacao" className="font-semibold underline">Conciliação Bancária</Link>.
    </p>}
    {rows && !payments.length && <p>Nenhuma baixa com data e valor registrados para emissão de recibo.</p>}
    {!!payments.length && <ul className="space-y-3">{payments.map(item => <li key={item.id} className="rounded-xl bg-slate-50 p-3">
      <strong>{dataBr(item.data_baixa)} · {reais(item.valor_efetivo)}</strong>
      <p className="text-sm">{item.forma_pagamento} · {accounts.find(a => a.id === item.conta_financeira_id)?.nome ?? "Sem conta informada"}</p>
      <p className="text-sm">Principal {reais(item.principal)} · Juros {reais(item.juros)} · Multa {reais(item.multa)} · Desconto {reais(item.desconto)}</p>
      {item.data_estorno
        ? <p className="mt-2 text-sm font-semibold text-red-800">Estornada em {dataBr(item.data_estorno)} · {item.motivo_estorno}</p>
        : <div className="mt-2 flex flex-wrap gap-2">
          <button className={quiet} onClick={() => setSelectedId(item.id)}>Imprimir recibo</button>
          {!title.conciliado && title.status !== "cancelado" && <button className={quiet} onClick={() => setReversing(item)}>Estornar baixa</button>}
        </div>}
    </li>)}</ul>}
  </Modal>;
}

function CancelForm({ title, close, done }: { title: Title; close: () => void; done: (message: string) => void }) {
  const { busy, error, run } = useMutation(done);
  return <Modal title="Cancelar título" close={close}>
    <p className="mb-4">{title.descricao} · {reais(title.valor_original)}</p>
    {error && <p role="alert" className="mb-4 text-red-700">{error}</p>}
    <button className={primary} disabled={busy} onClick={() => void run(async () => {
      const { data, error } = await createClient().from("financeiro").update({ status: "cancelado" })
        .eq("id", title.id).is("venda_id", null).eq("valor_pago", 0).eq("conciliado", false)
        .in("status", ["aberto", "vencido"]).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("O título mudou e não está mais disponível para cancelamento.");
      return "Título cancelado.";
    })}>Confirmar cancelamento deste título</button>
  </Modal>;
}
