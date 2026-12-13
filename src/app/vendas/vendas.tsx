"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChartColumnIncreasing } from "lucide-react";
import { validadePadrao } from "@/lib/configuracoes";
import { hojeFinanceiro } from "@/lib/financeiro";
import { condicoesNovaVenda as payment, planoAceitaCondicao, rotuloPagamento } from "@/lib/vendas";
import { cotarProduto, lerQuantidade, totalEmCentavos, type ProdutoComPrecos } from "@/lib/precos-progressivos";
import type { CabecalhoEmpresa } from "@/lib/empresa";
import { carregarReciboVenda, ReciboVenda, type DadosRecibo } from "./recibo-venda";
import { FormEvent, useMemo, useState } from "react";
import { AlertTriangle, Check, FileText, LoaderCircle, Plus, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Client={id:string;nome_razao_social:string;tipo:"cliente"|"fornecedor"|"ambos"};
type Acquirer = { id: string; nome: string; modalidade: string | null; prazo_recebimento_dias: number | null };
type Product=ProdutoComPrecos & {id:string;nome:string;estoque_atual:number;unidade_medida:string;preco_venda:number;ativo:boolean};
type Status="orcamento"|"pedido_confirmado"|"cancelada"|"rascunho"|"confirmada";
type Sale={id:string;numero:number;cliente_id:string|null;data_venda:string;status:Status;total:number;adquirente_id:string|null;condicao_pagamento:string;parcelas:number;permitir_estoque_negativo:boolean;observacoes:string|null;clientes_fornecedores:{nome_razao_social:string}|{nome_razao_social:string}[]|null};
type Item={produto_id:string;quantidade:string;precoManual:string;desconto:string};
type Revisao = { venda:Sale; quantidades:Record<string,number> };
type DadosRevisao = {
  venda:{ frete:number; adquirente:string | null; antecipar:boolean };
  itens:{ produto_id:string; quantidade:number; preco_unitario:number; desconto:number }[];
};
const formatQuantidade = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const formatarQuantidade = (value: number) => formatQuantidade.format(value);
function lerValor(valor: string) {
  const texto = valor.trim().replace(",", ".");
  if (!texto) return 0;
  const valorNumerico = Number(texto);
  return /^\d+(?:\.\d{0,2})?$/.test(texto) && valorNumerico < 1e12 ? valorNumerico : null;
}
function calcularLinha(item: Item, produto: Product) {
  const quantidade = lerQuantidade(item.quantidade);
  const cotacao = cotarProduto(produto, quantidade ?? 0);
  const bruto = totalEmCentavos(quantidade ?? 0, cotacao.preco);
  const precoManual = item.precoManual.trim() ? lerValor(item.precoManual) : cotacao.preco;
  const descontoExtra = lerValor(item.desconto);
  const desconto = precoManual === null || descontoExtra === null ? -1 :
    bruto - totalEmCentavos(quantidade ?? 0, precoManual) + Math.round(descontoExtra * 100);
  const valido = quantidade !== null && bruto < 1e14 && precoManual !== null && precoManual <= cotacao.preco &&
    desconto >= 0 && desconto <= bruto;
  return { quantidade, cotacao, bruto, desconto, valido, total: valido ? bruto - desconto : 0 };
}
const money=(v:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(v||0);
const statusLabel:Record<Status,string>={orcamento:"Orçamento",pedido_confirmado:"Pedido confirmado",cancelada:"Cancelado",rascunho:"Rascunho",confirmada:"Confirmada"};
const statusClass:Record<Status,string>={orcamento:"bg-amber-100 text-amber-700",pedido_confirmado:"bg-emerald-100 text-emerald-700",cancelada:"bg-red-100 text-red-700",rascunho:"bg-slate-100 text-slate-600",confirmada:"bg-emerald-100 text-emerald-700"};
function clientName(s:Sale){return Array.isArray(s.clientes_fornecedores)?s.clientes_fornecedores[0]?.nome_razao_social:s.clientes_fornecedores?.nome_razao_social}

export function Vendas({ diasValidade, autorizaNegativo = true, limiteDesconto = 100, clients, products, initialSales, pagosCartao, acquirers, acquirerError, company, podeAjustarPreco, productsError }: {
  diasValidade?: number; autorizaNegativo?: boolean; limiteDesconto?: number;
  clients: Client[]; products: Product[]; initialSales: Sale[]; pagosCartao:string[]; acquirers: Acquirer[]; acquirerError?: string; company: CabecalhoEmpresa; podeAjustarPreco: boolean; productsError?: string;
}) {
 const [acquirerId, setAcquirerId] = useState("");
 const [advance, setAdvance] = useState(false);
 const [validity, setValidity] = useState<string | undefined>();
 const [frete, setFrete] = useState("");
 const [revisao, setRevisao] = useState<Revisao>();
 const [tab,setTab]=useState<"new"|"history">("new"),[sales,setSales]=useState(initialSales),[clientSearch,setClientSearch]=useState(""),[clientId,setClientId]=useState(""),[date,setDate]=useState(hojeFinanceiro),[condition,setCondition]=useState("a_vista"),[installments,setInstallments]=useState("2"),[status,setStatus]=useState<"orcamento"|"pedido_confirmado">("orcamento"),[note,setNote]=useState(""),[items,setItems]=useState<Item[]>([]),[productId,setProductId]=useState(""),[quantity,setQuantity]=useState("1"),[allowNegative,setAllowNegative]=useState(false),[error,setError]=useState(""),[saving,setSaving]=useState(false),[filterText,setFilterText]=useState(""),[filterStatus,setFilterStatus]=useState("todos"),[filterDate,setFilterDate]=useState(""),[receipt,setReceipt]=useState<DadosRecibo|null>(null),[loadingReceipt,setLoadingReceipt]=useState(false);
 const validade = validity ?? validadePadrao(date, diasValidade);
 const isCard = condition.startsWith("cartao_");
 const canAdvance = condition === "cartao_credito_parcelado";
 const opcoesAdquirentes = acquirers.filter(plano=>planoAceitaCondicao(plano,condition));
 const planoSelecionado = opcoesAdquirentes.find(plano=>plano.id===acquirerId);
 const linhas = items.flatMap(item => {
   const produto = products.find(produto => produto.id === item.produto_id);
   return produto ? [{ item, produto, ...calcularLinha(item, produto) }] : [];
 });
 const itemsTotal = linhas.reduce((sum, linha) => sum + linha.total, 0) / 100;
 const valorFrete = lerValor(frete);
 const totalVenda = (Math.round(itemsTotal * 100) + Math.round((valorFrete ?? 0) * 100)) / 100;
 const shortage = linhas.map(linha => ({
   product: linha.produto, quantity: linha.quantidade ?? 0,
   disponivel: linha.produto.estoque_atual + (revisao?.quantidades[linha.produto.id] ?? 0),
 })).filter(linha=>linha.quantity>linha.disponivel);
 const produtoSelecionado = products.find(produto => produto.id === productId);
 const quantidadeNova = lerQuantidade(quantity);
 const itemSelecionado = items.find(item => item.produto_id === productId);
 const quantidadePedido = Math.round(((quantidadeNova ?? 0) +
   (lerQuantidade(itemSelecionado?.quantidade ?? "") ?? 0)) * 1000) / 1000;
 const previsao = produtoSelecionado && quantidadeNova !== null ? cotarProduto(produtoSelecionado, quantidadePedido) : null;
 const history=useMemo(()=>sales.filter(s=>{const name=(clientName(s)||"").toLowerCase();return (!filterText||name.includes(filterText.toLowerCase())||String(s.numero).includes(filterText))&&(filterStatus==="todos"||s.status===filterStatus)&&( !filterDate||s.data_venda===filterDate)}),[sales,filterText,filterStatus,filterDate]);
 function pickClient(value:string){setClientSearch(value);const found=clients.find(c=>c.nome_razao_social.toLowerCase()===value.toLowerCase());setClientId(found?.id||"")}
 function addItem() {
   if (!produtoSelecionado || quantidadeNova === null || quantidadePedido >= 1e11) {
     setError("Escolha um produto e informe uma quantidade válida, com até três casas decimais.");
     return;
   }
   if (itemSelecionado && lerQuantidade(itemSelecionado.quantidade) === null) {
     setError("Corrija a quantidade do produto que já está no pedido.");
     return;
   }
   const quantidade = String(quantidadePedido);
   setItems(all => itemSelecionado
     ? all.map(item => item.produto_id === productId ? { ...item, quantidade } : item)
     : [...all, { produto_id: productId, quantidade, precoManual: "", desconto: "" }]);
   setProductId("");
   setQuantity("1");
   setError("");
 }
 function editarItem(id: string, campos: Partial<Item>) {
   setItems(all => all.map(item => item.produto_id === id ? { ...item, ...campos } : item));
 }
 async function abrirRevisao(venda: Sale) {
   if (saving) return;
   setSaving(true);
   setError("");
   try {
     const resposta = await createClient().rpc("preparar_revisao_venda",{p_venda:venda.id});
     const data = resposta.data as DadosRevisao | null;
     if (resposta.error || !data) throw new Error(resposta.error?.message ?? "Não foi possível carregar a venda.");
     const cliente = clients.find(c=>c.id===venda.cliente_id);
     if (!cliente || data.itens.some(item=>!products.some(p=>p.id===item.produto_id))) {
       throw new Error("A venda tem cliente ou produto indisponível. Confira os cadastros antes de editar.");
     }
     setRevisao({venda,quantidades:Object.fromEntries(data.itens.map(item=>[item.produto_id,item.quantidade]))});
     setClientId(cliente.id);
     setClientSearch(cliente.nome_razao_social);
     setDate(hojeFinanceiro());
     setCondition(venda.condicao_pagamento);
     setInstallments(String(venda.parcelas));
     setAcquirerId(data.venda.adquirente ?? "");
     setAdvance(data.venda.antecipar);
     setFrete(String(data.venda.frete));
     setNote(venda.observacoes ?? "");
     setStatus("pedido_confirmado");
     setAllowNegative(false);
     setProductId("");
     setQuantity("1");
     setItems(data.itens.map(item=>{
       const produto = products.find(p=>p.id===item.produto_id)!;
       return {
         produto_id:item.produto_id, quantidade:String(item.quantidade),
         precoManual:cotarProduto(produto,item.quantidade).preco===item.preco_unitario ? "" : String(item.preco_unitario),
         desconto:String(item.desconto),
       };
     }));
     setTab("new");
   } catch (failure) {
     setError(failure instanceof Error ? failure.message : "Não foi possível abrir a revisão.");
   } finally {
     setSaving(false);
   }
 }
 async function saveSale(event: FormEvent) {
   event.preventDefault();
   setError("");
   if (!clientId) {
     setError("Selecione um cliente ativo pela lista.");
     return;
   }
   if (!items.length) {
     setError("Adicione pelo menos um item à venda.");
     return;
   }
   if (productsError || linhas.length !== items.length ||
       linhas.some(linha => !linha.valido || (!podeAjustarPreco && linha.desconto > 0)) || itemsTotal >= 1e12) {
     setError("Revise as quantidades, os preços manuais e os descontos antes de salvar.");
     return;
   }
   if (linhas.some(linha => linha.desconto * 10000 > linha.bruto * Math.round(limiteDesconto * 100))) {
     setError("O limite de desconto manual é de " + limiteDesconto.toLocaleString("pt-BR") + "% por item.");
     return;
   }
   if (valorFrete === null || totalVenda >= 1e12) {
     setError("Informe um valor de frete válido.");
     return;
   }
   if (isCard && !planoSelecionado) {
     setError("Selecione uma adquirente para o pagamento com cartão.");
     return;
   }

   const confirmSale = status === "pedido_confirmado";
   if (confirmSale && planoSelecionado?.prazo_recebimento_dias === null) {
     setError("Configure o prazo de repasse da adquirente antes de confirmar.");
     return;
   }
   if (confirmSale && shortage.length && !autorizaNegativo) {
     setError("Esta empresa exige saldo suficiente para confirmar a venda.");
     return;
   }
   if (confirmSale && shortage.length && !allowNegative) {
     setError("Há itens sem saldo suficiente. Marque a autorização para confirmar mesmo assim.");
     return;
   }

   setSaving(true);
   try {
     const params = {
       p_frete: valorFrete,
       p_cliente: clientId,
       p_condicao: condition,
       p_parcelas: condition === "cartao_credito_parcelado" ? Number(installments) : 1,
       p_adquirente: isCard ? acquirerId : null,
       p_antecipar: canAdvance && advance,
       p_permitir_negativo: autorizaNegativo && allowNegative,
       p_observacoes: note || null,
       p_itens: [...linhas].sort((a, b) => a.produto.id.localeCompare(b.produto.id)).map(linha => ({
         produto_id: linha.produto.id,
         quantidade: linha.quantidade,
         preco_unitario: linha.cotacao.preco,
         desconto: linha.desconto / 100,
       })),
     };
     const db = createClient();
     const { data,error } = revisao
       ? await db.rpc("revisar_venda_erp",{...params,p_venda:revisao.venda.id})
       : await db.rpc("registrar_venda_erp",{...params,p_data:date,p_confirmar:confirmSale,
         p_validade:confirmSale ? null : validade || null});
     if (error || !data) {
       setError(error?.message ?? "Não foi possível salvar a venda.");
       return;
     }

     const customer = clients.find(item => item.id === clientId);
     setSales(all => [{
       ...data,
       clientes_fornecedores: customer ? { nome_razao_social: customer.nome_razao_social } : null,
     }, ...all.map(s=>s.id===revisao?.venda.id ? {...s,status:"cancelada" as const} : s)]);
     setRevisao(undefined);
     setTab("history");
     setClientSearch("");
     setClientId("");
     setItems([]);
     setNote("");
     setAllowNegative(false);
     setAdvance(false);
     setValidity(undefined);
     setFrete("");
     setStatus("orcamento");
   } catch (failure) {
     setError(failure instanceof Error ? failure.message : "Não foi possível salvar a venda.");
   } finally {
     setSaving(false);
   }
 }
 const [alvo,setAlvo]=useState<Sale|null>(null)
 const [processando,setProcessando]=useState(false)
 const [falha,setFalha]=useState("")
 const [aviso,setAviso]=useState("")
 const router=useRouter()
 function cancel(sale:Sale){
   setAlvo(sale)
   setFalha("")
   setAviso("")
   setError("")
 }
 async function concluirCancelamento(event:FormEvent<HTMLFormElement>){
   event.preventDefault()
   if(!alvo || processando)return
   const dados=new FormData(event.currentTarget)
   setProcessando(true)
   setFalha("")
   try{
     const {error:falhou}=await createClient().rpc("cancelar_venda_integral",{
       p_venda:alvo.id,p_total:alvo.total,p_motivo:String(dados.get("motivo")).trim(),
       p_devolucao:dados.get("operacao")==="devolucao",p_protocolo:dados.get("protocolo")
     })
     if(falhou){setFalha(falhou.message);return}
     setSales(all=>all.map(s=>s.id===alvo.id?{...s,status:"cancelada"}:s))
     setAviso(`Venda #${alvo.numero} cancelada. Estoque, títulos pendentes e DRE atualizados.`)
     setAlvo(null)
     router.refresh()
   }catch{
     setFalha("Não foi possível verificar o resultado. Atualize o histórico antes de tentar novamente.")
   }finally{setProcessando(false)}
 }
 async function viewReceipt(sale: Sale) {
   setLoadingReceipt(true);
   setError("");
   try {
     setReceipt(await carregarReciboVenda(sale.id));
   } catch (failure) {
     setError(failure && typeof failure === "object" && "message" in failure
       ? String(failure.message) : "Não foi possível abrir o recibo.");
   } finally {
     setLoadingReceipt(false);
   }
 }
 return <>{aviso && tab==="history" && <p role="status" className="mb-4 rounded-xl bg-teal-50 p-4 text-teal-900">{aviso}</p>}
 {alvo && <dialog aria-labelledby="titulo-cancelamento" className="m-auto w-[94%] max-w-lg rounded-2xl p-6 text-slate-900 backdrop:bg-black/40"
   ref={el=>{if(el && !el.open)el.showModal()}}
   onCancel={e=>{e.preventDefault();if(!processando)setAlvo(null)}}>
   <form onSubmit={concluirCancelamento} className="grid gap-4 text-sm">
     <h2 id="titulo-cancelamento" className="text-lg font-bold">Venda #{alvo.numero} · {money(alvo.total)}</h2>
     <Field label="Operação">
       <select required name="operacao" defaultValue="" className="input">
         <option value="" disabled>Selecione</option>
         <option value="cancelamento">Cancelar pedido sem entrega</option>
         <option value="devolucao">Registrar devolução integral recebida</option>
       </select>
     </Field>
     <p>Todos os itens voltarão ao estoque. Os títulos pendentes serão cancelados e a DRE será ajustada. Baixas e conciliações ativas bloqueiam a operação.</p>
     {pagosCartao.includes(alvo.id) && <>
       <p className="rounded-xl bg-amber-50 p-3 text-amber-950">O AquaERP não envia o reembolso à operadora. Só confirme se o estorno integral já foi realizado e conferido no Financeiro.</p>
       <Field label="Protocolo do estorno na operadora"><input required name="protocolo" maxLength={120} className="input"/></Field>
     </>}
     <Field label="Motivo"><textarea required name="motivo" maxLength={500} className="input" rows={2}/></Field>
     {falha && <p role="alert" className="text-red-700">{falha}</p>}
     <div className="flex justify-end gap-2">
       <button className="btn" type="button" disabled={processando} onClick={()=>setAlvo(null)}>Voltar</button>
       <button className="rounded-xl bg-red-700 px-4 py-2 font-semibold text-white" disabled={processando}>{processando?"Processando…":"Confirmar cancelamento"}</button>
     </div>
   </form>
 </dialog>}
 <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end"><div><p className="text-sm font-semibold uppercase tracking-[.16em] text-[#087f6a]">Comercial</p><h1 className="mt-1 text-3xl font-bold">Vendas</h1><p className="mt-2 text-slate-500">Orçamentos, pedidos confirmados e recebimentos integrados.</p></div><div className="flex flex-wrap items-center gap-2"><Link href="/vendas/relatorios" className="btn"><ChartColumnIncreasing size={18} aria-hidden="true"/>Relatórios</Link><div className="flex flex-wrap gap-1 rounded-xl bg-white p-1 shadow-sm"><button onClick={()=>setTab("new")} className="btn" aria-pressed={tab==="new"}>Nova venda</button><button onClick={()=>setTab("history")} className="btn" aria-pressed={tab==="history"}>Histórico</button></div></div></div>{(error || productsError) && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
   {error || `Falha ao carregar produtos e faixas: ${productsError}`}
 </p>}{tab==="new" && revisao && <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-50 p-4"><p><strong>Editando venda #{revisao.venda.numero}.</strong> Ao confirmar, o ERP gera uma venda revisada com novo número e estorna a original.</p><button type="button" className="btn" disabled={saving} onClick={()=>{setRevisao(undefined);setTab("history");setItems([]);setClientId("");setClientSearch("");setStatus("orcamento");setFrete("");setNote("");setAllowNegative(false);setAdvance(false);setCondition("a_vista");setInstallments("2");setAcquirerId("");setValidity(undefined);setError("");}}>Descartar revisão</button></div>}{tab==="new"?<form onSubmit={saveSale} className="grid gap-6 xl:grid-cols-[1fr_.8fr]"><section className="space-y-6"><div className="rounded-2xl bg-white p-6 shadow-sm"><h2 className="font-bold">Dados da venda</h2><div className="mt-5 grid gap-5 md:grid-cols-2"><Field label="Cliente"><input required list="clients" value={clientSearch} onChange={e=>pickClient(e.target.value)} placeholder="Busque um cliente ativo" className="input"/><datalist id="clients">{clients.map(c=><option key={c.id} value={c.nome_razao_social}/>)}</datalist></Field><Field label="Data da venda"><input required type="date" disabled={!!revisao} value={date} onChange={e=>setDate(e.target.value)} className="input"/></Field><Field label="Condição de pagamento"><select value={condition} onChange={e=>{setCondition(e.target.value);setAdvance(false);setAcquirerId("")}} className="input">{payment.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>{condition==="cartao_credito_parcelado"&&<Field label="Quantidade de parcelas"><select value={installments} onChange={e=>setInstallments(e.target.value)} className="input">{Array.from({length:11},(_,i)=>i+2).map(n=><option key={n} value={n}>{n}x</option>)}</select></Field>}{isCard && <div>
  <Field label="Adquirente">
    <select required value={acquirerId} onChange={event => setAcquirerId(event.target.value)} className="input">
      <option value="">Selecione a adquirente</option>
      {opcoesAdquirentes.map(acquirer => <option key={acquirer.id} value={acquirer.id}>
        {acquirer.nome}{acquirer.prazo_recebimento_dias === null ? " · prazo pendente" : ""}
      </option>)}
    </select>
  </Field>
  {(!opcoesAdquirentes.length || planoSelecionado?.prazo_recebimento_dias === null) && <p className="mt-2 text-xs">
    {acquirerError ? "Não foi possível carregar as adquirentes. " : planoSelecionado ? "Prazo de repasse pendente. " : "Nenhuma adquirente para esta condição. "}
    <Link className="font-semibold text-[#087f6a]" href="/financeiro/adquirentes">Gerenciar adquirentes</Link>
  </p>}
</div>}
{canAdvance && <label className="flex items-center gap-2 text-sm font-semibold">
  <input type="checkbox" checked={advance} onChange={event => setAdvance(event.target.checked)} />
  Antecipar recebimento em parcela única
</label>}<Field label="Status"><select value={status} disabled={!!revisao} onChange={e=>setStatus(e.target.value as "orcamento"|"pedido_confirmado")} className="input"><option value="orcamento">Orçamento</option><option value="pedido_confirmado">Pedido confirmado</option></select></Field>{status === "orcamento" && <Field label="Validade do orçamento"><input type="date" className="input" value={validade} min={date} onChange={event => setValidity(event.target.value)} /></Field>}<Field label="Frete (R$)"><input inputMode="decimal" value={frete} onChange={e=>setFrete(e.target.value)} placeholder="0,00" className="input"/></Field><Field label="Observações"><input value={note} onChange={e=>setNote(e.target.value)} placeholder="Opcional" className="input"/></Field></div></div><div className="rounded-2xl bg-white p-6 shadow-sm"><div className="flex items-center justify-between"><h2 className="font-bold">Itens da venda</h2><span className="text-sm text-slate-500">{items.length} item(ns)</span></div><div className="mt-5 grid items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
   <Field label="Produto">
     <select value={productId} onChange={event => setProductId(event.target.value)} className="input">
       <option value="">Selecione</option>
       {products.map(produto => <option key={produto.id} value={produto.id}>
         {produto.nome} — saldo: {produto.estoque_atual} {produto.unidade_medida}
       </option>)}
     </select>
   </Field>
   <Field label="Quantidade a adicionar">
     <input value={quantity} onChange={event => setQuantity(event.target.value)} inputMode="decimal" className="input" />
   </Field>
   <button type="button" onClick={addItem} disabled={!!productsError} className="btn btn-primary">
     <Plus size={18} aria-hidden="true" /> Adicionar
   </button>
 </div>
 {previsao && produtoSelecionado && <div className="mt-3 text-sm text-slate-600" aria-live="polite">
   <p>Preço para {formatarQuantidade(quantidadePedido)} {produtoSelecionado.unidade_medida} no pedido: <strong>{money(previsao.preco)}</strong> por {produtoSelecionado.unidade_medida}</p>
   <IndicadorAtacado cotacao={previsao} quantidade={quantidadePedido} unidade={produtoSelecionado.unidade_medida} />
 </div>}
 <div className="mt-5 overflow-x-auto">
   <table className="w-full min-w-[600px] text-sm">
     <thead className="text-left text-xs uppercase text-slate-500">
       <tr><th className="pb-3">Produto</th><th className="pb-3">Qtd.</th><th className="pb-3">Preço unitário</th><th className="pb-3">Subtotal</th><th aria-label="Ações" /></tr>
     </thead>
     <tbody>
       {linhas.map(({ item, produto, quantidade, cotacao, desconto, valido, total }) => (
         <tr key={produto.id} className="border-t align-top">
           <td className="py-3 pr-3">
             <p className="font-semibold">{produto.nome}</p>
             {quantidade !== null && <IndicadorAtacado cotacao={cotacao} quantidade={quantidade} unidade={produto.unidade_medida} />}
           </td>
           <td className="w-28 py-3 pr-3">
             <input aria-label={`Quantidade de ${produto.nome}`} aria-invalid={quantidade === null}
               inputMode="decimal" className="input" value={item.quantidade}
               onChange={event => editarItem(produto.id, { quantidade: event.target.value })} />
             <span className="text-xs text-slate-500">{produto.unidade_medida}</span>
           </td>
           <td className="min-w-44 py-3 pr-3">
             <p>{money(cotacao.preco)} / {produto.unidade_medida}</p>
             {podeAjustarPreco && <div className="mt-2 space-y-2 text-xs text-slate-600">
               <label className="block">Preço manual (R$)
                 <input className="input mt-1" inputMode="decimal" value={item.precoManual} placeholder="Automático"
                   onChange={event => editarItem(produto.id, { precoManual: event.target.value })} />
               </label>
               <label className="block">Desconto adicional (R$)
                 <input className="input mt-1" inputMode="decimal" value={item.desconto} placeholder="0,00"
                   onChange={event => editarItem(produto.id, { desconto: event.target.value })} />
               </label>
             </div>}
           </td>
           <td className="py-3 pr-3">
             {valido ? <>
               <p className="font-bold">{money(total / 100)}</p>
               {desconto > 0 && <p className="text-xs text-slate-600">Desconto manual: {money(desconto / 100)}</p>}
             </> : <span className="text-xs font-semibold text-red-700">Revise a quantidade ou o desconto</span>}
           </td>
           <td className="py-3">
             <button type="button" onClick={() => setItems(all => all.filter(linha => linha.produto_id !== produto.id))}
               aria-label={`Remover ${produto.nome}`} className="btn btn-icon btn-icon-danger">
               <Trash2 size={17} aria-hidden="true" />
             </button>
           </td>
         </tr>
       ))}
       {!items.length && <tr><td colSpan={5} className="py-10 text-center text-slate-400">Adicione produtos à venda.</td></tr>}
     </tbody>
   </table>
 </div></div></section><aside className="h-fit rounded-2xl bg-[#073b34] p-6 text-white shadow-sm"><ShoppingCart className="text-[#60e0c2]"/><p className="mt-5 text-sm font-semibold text-teal-200">TOTAL DA VENDA</p><p className="mt-1 text-4xl font-bold">{money(totalVenda)}</p>{!!valorFrete && <p className="mt-2 text-sm">Frete incluído {money(valorFrete)}</p>}{shortage.length>0&&<div className="mt-6 rounded-xl bg-red-500/20 p-4 text-sm"><div className="flex gap-2 font-bold"><AlertTriangle size={18}/>Atenção: saldo insuficiente</div>{shortage.map(x=><p key={x.product.id} className="mt-2 text-red-100">{x.product.nome}: disponível {x.disponivel}, solicitado {x.quantity}.</p>)}{status==="pedido_confirmado"&&!autorizaNegativo&&<p className="mt-3">A empresa bloqueia vendas sem saldo suficiente.</p>}{status==="pedido_confirmado"&&autorizaNegativo&&<label className="mt-4 flex cursor-pointer gap-2 text-xs leading-5"><input type="checkbox" checked={allowNegative} onChange={e=>setAllowNegative(e.target.checked)}/>Confirmar mesmo assim e permitir saldo negativo.</label>}</div>}<button disabled={saving} className="btn btn-primary mt-7 w-full">{saving?<LoaderCircle className="animate-spin" size={18}/>:<Check size={18}/>}{revisao?"Confirmar revisão":status==="pedido_confirmado"?"Confirmar pedido":"Salvar orçamento"}</button></aside></form>:<History sales={history} pagosCartao={pagosCartao} filterText={filterText} setFilterText={setFilterText} filterStatus={filterStatus} setFilterStatus={setFilterStatus} filterDate={filterDate} setFilterDate={setFilterDate} cancel={cancel} receipt={viewReceipt} edit={abrirRevisao}/>} {receipt&&<ReciboVenda receipt={receipt} company={company} close={()=>setReceipt(null)}/>} {loadingReceipt&&<div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/30"><LoaderCircle className="animate-spin text-white" size={36}/></div>}</>}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="block text-sm font-semibold text-slate-700">{label}<div className="mt-1.5">{children}</div></label>}
function IndicadorAtacado({ cotacao, quantidade, unidade }: {
  cotacao: ReturnType<typeof cotarProduto>; quantidade: number; unidade: string;
}) {
  const falta = cotacao.proxima ? cotacao.proxima.qtd_minima - quantidade : 0;
  const perto = cotacao.proxima && falta <= cotacao.proxima.qtd_minima * 0.25;
  return <div className="mt-1 space-y-1 text-xs">
    {cotacao.faixa && <p className="font-semibold text-emerald-800">
      <span className="inline-block rounded-full bg-emerald-100 px-2 py-1">Preço atacado: {money(cotacao.preco)} / {unidade}</span>
      <span className="ml-2">Economia de {money(cotacao.economia / 100)}</span>
    </p>}
    {perto && cotacao.proxima && <p className="text-slate-600">
      Falta {formatarQuantidade(falta)} {unidade} para atingir {money(cotacao.proxima.preco_unitario)} / {unidade}.
    </p>}
  </div>;
}

function History({sales,pagosCartao,filterText,setFilterText,filterStatus,setFilterStatus,filterDate,setFilterDate,cancel,receipt,edit}:{sales:Sale[];pagosCartao:string[];filterText:string;setFilterText:(v:string)=>void;filterStatus:string;setFilterStatus:(v:string)=>void;filterDate:string;setFilterDate:(v:string)=>void;cancel:(s:Sale)=>void;receipt:(s:Sale)=>void;edit:(s:Sale)=>void}){return <><section className="rounded-2xl bg-white p-4 shadow-sm"><div className="grid gap-3 md:grid-cols-3"><label className="relative"><Search className="absolute left-3 top-3 text-slate-400" size={18}/><input value={filterText} onChange={e=>setFilterText(e.target.value)} placeholder="Cliente ou número" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 outline-none"/></label><select value={filterStatus} onChange={e=>setFilterStatus(e.target.value)} className="input"><option value="todos">Todos os status</option><option value="orcamento">Orçamentos</option><option value="pedido_confirmado">Pedidos confirmados</option><option value="cancelada">Cancelados</option></select><input type="date" value={filterDate} onChange={e=>setFilterDate(e.target.value)} className="input"/></div></section><section className="mt-5 overflow-hidden rounded-2xl bg-white shadow-sm"><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-6 py-4">Venda</th><th className="px-6 py-4">Cliente</th><th className="px-6 py-4">Data</th><th className="px-6 py-4">Pagamento</th><th className="px-6 py-4">Total</th><th className="px-6 py-4">Status</th><th className="px-6 py-4 text-right">Ações</th></tr></thead><tbody>{sales.map(s=><tr key={s.id} className="border-b border-slate-100 last:border-0"><td className="px-6 py-4 font-bold">#{s.numero}</td><td className="px-6 py-4">{clientName(s)||"—"}</td><td className="px-6 py-4">{new Date(`${s.data_venda}T12:00:00`).toLocaleDateString("pt-BR")}</td><td className="px-6 py-4 text-slate-600">{rotuloPagamento(s.condicao_pagamento)}</td><td className="px-6 py-4 font-semibold">{money(s.total)}</td><td className="px-6 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass[s.status]}`}>{statusLabel[s.status]}</span>{s.status==="pedido_confirmado"&&s.adquirente_id&&<div className="mt-1 text-xs">{pagosCartao.includes(s.id)?"Pago no cartão":"Cartão aguardando confirmação"}</div>}</td><td className="px-6 py-4"><div className="flex justify-end gap-1"><button onClick={()=>receipt(s)} title="Visualizar comprovante da venda" className="btn btn-icon"><FileText size={18}/></button>{s.status==="pedido_confirmado"&&!pagosCartao.includes(s.id)&&<button type="button" onClick={()=>edit(s)} className="btn">Editar venda</button>}{s.status==="pedido_confirmado"&&<button onClick={()=>cancel(s)} title="Cancelar venda ou registrar devolução integral" className="btn btn-icon btn-icon-danger"><X size={18}/></button>}</div></td></tr>)}{!sales.length&&<tr><td colSpan={7} className="px-6 py-14 text-center text-slate-500">Nenhuma venda encontrada.</td></tr>}</tbody></table></div></section></>}
