"use client";
import Link from "next/link";
import { FormEvent, useMemo, useState } from "react";
import { AlertTriangle, Check, FileText, LoaderCircle, Plus, Printer, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Client={id:string;nome_razao_social:string;tipo:"cliente"|"fornecedor"|"ambos"};
type Acquirer = { id: string; nome: string };
type Product={id:string;nome:string;estoque_atual:number;unidade_medida:string;preco_venda:number;ativo:boolean};
type Status="orcamento"|"pedido_confirmado"|"cancelada"|"rascunho"|"confirmada";
type Sale={id:string;numero:number;cliente_id:string|null;data_venda:string;status:Status;total:number;condicao_pagamento:string;parcelas:number;permitir_estoque_negativo:boolean;observacoes:string|null;clientes_fornecedores:{nome_razao_social:string}|{nome_razao_social:string}[]|null};
type Item={produto_id:string;quantidade:string;preco:string;desconto:string};
type Receipt={sale:Sale;items:{id:string;quantidade:number;preco_unitario:number;desconto:number;total_item:number;produtos:{nome:string;unidade_medida:string}[]|null}[]};
const payment:{value:string;label:string}[]=[{value:"a_vista",label:"À vista"},{value:"quinze_dias",label:"15 dias"},{value:"trinta_dias",label:"30 dias"},{value:"trinta_sessenta",label:"30/60 dias"},{value:"pix",label:"PIX"},{value:"boleto",label:"Boleto"},{value:"dinheiro",label:"Dinheiro"},{value:"cartao_debito",label:"Cartão débito"},{value:"cartao_credito_vencimento",label:"Cartão crédito — vencimento"},{value:"cartao_credito_parcelado",label:"Cartão crédito — parcelado"},{value:"cartao_alimentacao",label:"Cartão alimentação"},{value:"cartao_refeicao",label:"Cartão refeição"}];
const money=(v:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(v||0);
const number=(v:string)=>Number(v.replace(",","."))||0;
const statusLabel:Record<Status,string>={orcamento:"Orçamento",pedido_confirmado:"Pedido confirmado",cancelada:"Cancelado",rascunho:"Rascunho",confirmada:"Confirmada"};
const statusClass:Record<Status,string>={orcamento:"bg-amber-100 text-amber-700",pedido_confirmado:"bg-emerald-100 text-emerald-700",cancelada:"bg-red-100 text-red-700",rascunho:"bg-slate-100 text-slate-600",confirmada:"bg-emerald-100 text-emerald-700"};
function clientName(s:Sale){return Array.isArray(s.clientes_fornecedores)?s.clientes_fornecedores[0]?.nome_razao_social:s.clientes_fornecedores?.nome_razao_social}

export function Vendas({ clients, products, initialSales, acquirers, acquirerError }: {
  clients: Client[]; products: Product[]; initialSales: Sale[]; acquirers: Acquirer[]; acquirerError?: string;
}) {
 const [acquirerId, setAcquirerId] = useState("");
 const [advance, setAdvance] = useState(false);
 const [tab,setTab]=useState<"new"|"history">("new"),[sales,setSales]=useState(initialSales),[clientSearch,setClientSearch]=useState(""),[clientId,setClientId]=useState(""),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[condition,setCondition]=useState("a_vista"),[installments,setInstallments]=useState("2"),[status,setStatus]=useState<"orcamento"|"pedido_confirmado">("orcamento"),[note,setNote]=useState(""),[items,setItems]=useState<Item[]>([]),[productId,setProductId]=useState(""),[quantity,setQuantity]=useState("1"),[price,setPrice]=useState(""),[discount,setDiscount]=useState("0"),[allowNegative,setAllowNegative]=useState(false),[error,setError]=useState(""),[saving,setSaving]=useState(false),[filterText,setFilterText]=useState(""),[filterStatus,setFilterStatus]=useState("todos"),[filterDate,setFilterDate]=useState(""),[receipt,setReceipt]=useState<Receipt|null>(null),[loadingReceipt,setLoadingReceipt]=useState(false);
 const isCard = condition.startsWith("cartao_");
 const canAdvance = condition === "cartao_credito_parcelado" || condition === "cartao_credito_vencimento";
 const itemsTotal=items.reduce((sum,i)=>sum+Math.max(0,number(i.quantidade)*number(i.preco)-number(i.desconto)),0);
 const shortage=useMemo(()=>{const quantities=new Map<string,number>();items.forEach(i=>quantities.set(i.produto_id,(quantities.get(i.produto_id)||0)+number(i.quantidade)));return [...quantities].flatMap(([id,q])=>{const p=products.find(x=>x.id===id);return p&&q>p.estoque_atual?[{product:p,quantity:q}]:[]})},[items,products]);
 const history=useMemo(()=>sales.filter(s=>{const name=(clientName(s)||"").toLowerCase();return (!filterText||name.includes(filterText.toLowerCase())||String(s.numero).includes(filterText))&&(filterStatus==="todos"||s.status===filterStatus)&&( !filterDate||s.data_venda===filterDate)}),[sales,filterText,filterStatus,filterDate]);
 function pickClient(value:string){setClientSearch(value);const found=clients.find(c=>c.nome_razao_social.toLowerCase()===value.toLowerCase());setClientId(found?.id||"")}
 function addItem(){const p=products.find(x=>x.id===productId);if(!p){setError("Escolha um produto.");return}if(number(quantity)<=0){setError("Informe uma quantidade válida.");return}setItems(all=>[...all,{produto_id:productId,quantidade:quantity,preco:price||String(p.preco_venda),desconto:discount||"0"}]);setProductId("");setQuantity("1");setPrice("");setDiscount("0");setError("")}
 function selectProduct(id:string){setProductId(id);const p=products.find(x=>x.id===id);if(p)setPrice(String(p.preco_venda))}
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
   if (isCard && !acquirerId) {
     setError("Selecione uma adquirente para o pagamento com cartão.");
     return;
   }

   const confirmSale = status === "pedido_confirmado";
   if (confirmSale && shortage.length && !allowNegative) {
     setError("Há itens sem saldo suficiente. Marque a autorização para confirmar mesmo assim.");
     return;
   }

   setSaving(true);
   try {
     const { data, error } = await createClient().rpc("registrar_venda", {
       p_cliente: clientId,
       p_data: date,
       p_condicao: condition,
       p_parcelas: condition === "cartao_credito_parcelado" ? Number(installments) : 1,
       p_adquirente: isCard ? acquirerId : null,
       p_antecipar: canAdvance && advance,
       p_confirmar: confirmSale,
       p_permitir_negativo: allowNegative,
       p_observacoes: note || null,
       p_itens: items.map(item => ({
         produto_id: item.produto_id,
         quantidade: number(item.quantidade),
         preco_unitario: number(item.preco),
         desconto: number(item.desconto),
       })),
     });
     if (error || !data) {
       setError(error?.message ?? "Não foi possível salvar a venda.");
       return;
     }

     const customer = clients.find(item => item.id === clientId);
     setSales(all => [{
       ...data,
       clientes_fornecedores: customer ? { nome_razao_social: customer.nome_razao_social } : null,
     }, ...all]);
     setTab("history");
     setClientSearch("");
     setClientId("");
     setItems([]);
     setNote("");
     setAllowNegative(false);
     setAdvance(false);
     setStatus("orcamento");
   } catch (failure) {
     setError(failure instanceof Error ? failure.message : "Não foi possível salvar a venda.");
   } finally {
     setSaving(false);
   }
 }
 async function cancel(sale:Sale){if(!window.confirm(`Cancelar a venda #${sale.numero}? O estoque será estornado e títulos pendentes serão cancelados.`))return;const {error:dbError}=await createClient().from("vendas").update({status:"cancelada"}).eq("id",sale.id);if(dbError){setError(dbError.message);return}setSales(all=>all.map(s=>s.id===sale.id?{...s,status:"cancelada"}:s))}
 async function viewReceipt(sale:Sale){setLoadingReceipt(true);const {data,error:dbError}=await createClient().from("itens_venda").select("id,quantidade,preco_unitario,desconto,total_item,produtos(nome,unidade_medida)").eq("venda_id",sale.id);setLoadingReceipt(false);if(dbError){setError(dbError.message);return}setReceipt({sale,items:(data??[]) as Receipt["items"]})}
 return <><div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end"><div><p className="text-sm font-semibold uppercase tracking-[.16em] text-[#087f6a]">Comercial</p><h1 className="mt-1 text-3xl font-bold">Vendas</h1><p className="mt-2 text-slate-500">Orçamentos, pedidos confirmados e recebimentos integrados.</p></div><div className="flex rounded-xl bg-white p-1 shadow-sm"><button onClick={()=>setTab("new")} className={`rounded-lg px-4 py-2 text-sm font-bold ${tab==="new"?"bg-[#087f6a] text-white":"text-slate-500"}`}>Nova venda</button><button onClick={()=>setTab("history")} className={`rounded-lg px-4 py-2 text-sm font-bold ${tab==="history"?"bg-[#087f6a] text-white":"text-slate-500"}`}>Histórico</button></div></div>{error&&<p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}{tab==="new"?<form onSubmit={saveSale} className="grid gap-6 xl:grid-cols-[1fr_.8fr]"><section className="space-y-6"><div className="rounded-2xl bg-white p-6 shadow-sm"><h2 className="font-bold">Dados da venda</h2><div className="mt-5 grid gap-5 md:grid-cols-2"><Field label="Cliente"><input required list="clients" value={clientSearch} onChange={e=>pickClient(e.target.value)} placeholder="Busque um cliente ativo" className="input"/><datalist id="clients">{clients.map(c=><option key={c.id} value={c.nome_razao_social}/>)}</datalist></Field><Field label="Data da venda"><input required type="date" value={date} onChange={e=>setDate(e.target.value)} className="input"/></Field><Field label="Condição de pagamento"><select value={condition} onChange={e=>{setCondition(e.target.value);setAdvance(false)}} className="input">{payment.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>{condition==="cartao_credito_parcelado"&&<Field label="Quantidade de parcelas"><select value={installments} onChange={e=>setInstallments(e.target.value)} className="input">{Array.from({length:11},(_,i)=>i+2).map(n=><option key={n} value={n}>{n}x</option>)}</select></Field>}{isCard && <div>
  <Field label="Adquirente">
    <select required value={acquirerId} onChange={event => setAcquirerId(event.target.value)} className="input">
      <option value="">Selecione a adquirente</option>
      {acquirers.map(acquirer => <option key={acquirer.id} value={acquirer.id}>{acquirer.nome}</option>)}
    </select>
  </Field>
  {!acquirers.length && <p className="mt-2 text-xs">
    {acquirerError ? "Não foi possível carregar as adquirentes. " : "Nenhuma adquirente ativa para vendas. "}
    <Link className="font-semibold text-[#087f6a]" href="/financeiro/adquirentes">Gerenciar adquirentes</Link>
  </p>}
</div>}
{canAdvance && <label className="flex items-center gap-2 text-sm font-semibold">
  <input type="checkbox" checked={advance} onChange={event => setAdvance(event.target.checked)} />
  Antecipar recebimento em parcela única
</label>}<Field label="Status"><select value={status} onChange={e=>setStatus(e.target.value as "orcamento"|"pedido_confirmado")} className="input"><option value="orcamento">Orçamento</option><option value="pedido_confirmado">Pedido confirmado</option></select></Field><Field label="Observações"><input value={note} onChange={e=>setNote(e.target.value)} placeholder="Opcional" className="input"/></Field></div></div><div className="rounded-2xl bg-white p-6 shadow-sm"><div className="flex items-center justify-between"><h2 className="font-bold">Itens da venda</h2><span className="text-sm text-slate-500">{items.length} item(ns)</span></div><div className="mt-5 grid gap-3 md:grid-cols-[1.8fr_.75fr_.75fr_.7fr_auto]"><select value={productId} onChange={e=>selectProduct(e.target.value)} className="input"><option value="">Produto</option>{products.map(p=><option key={p.id} value={p.id}>{p.nome} — saldo: {p.estoque_atual} {p.unidade_medida}</option>)}</select><input value={quantity} onChange={e=>setQuantity(e.target.value)} inputMode="decimal" placeholder="Quantidade" className="input"/><input value={price} onChange={e=>setPrice(e.target.value)} inputMode="decimal" placeholder="Valor unit." className="input"/><input value={discount} onChange={e=>setDiscount(e.target.value)} inputMode="decimal" placeholder="Desconto" className="input"/><button type="button" onClick={addItem} className="rounded-xl bg-[#087f6a] px-4 text-white"><Plus size={20}/></button></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[600px] text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="pb-3">Produto</th><th className="pb-3">Qtd.</th><th className="pb-3">Valor</th><th className="pb-3">Desconto</th><th className="pb-3">Subtotal</th><th/></tr></thead><tbody>{items.map((item,index)=>{const p=products.find(x=>x.id===item.produto_id);const total=Math.max(0,number(item.quantidade)*number(item.preco)-number(item.desconto));return <tr key={`${item.produto_id}-${index}`} className="border-t"><td className="py-3 font-medium">{p?.nome}</td><td>{item.quantidade} {p?.unidade_medida}</td><td>{money(number(item.preco))}</td><td>{money(number(item.desconto))}</td><td className="font-bold">{money(total)}</td><td><button type="button" onClick={()=>setItems(all=>all.filter((_,i)=>i!==index))} className="p-2 text-red-500"><Trash2 size={17}/></button></td></tr>})}{!items.length&&<tr><td colSpan={6} className="py-10 text-center text-slate-400">Adicione produtos à venda.</td></tr>}</tbody></table></div></div></section><aside className="h-fit rounded-2xl bg-[#073b34] p-6 text-white shadow-sm"><ShoppingCart className="text-[#60e0c2]"/><p className="mt-5 text-sm font-semibold text-teal-200">TOTAL DA VENDA</p><p className="mt-1 text-4xl font-bold">{money(itemsTotal)}</p>{shortage.length>0&&<div className="mt-6 rounded-xl bg-red-500/20 p-4 text-sm"><div className="flex gap-2 font-bold"><AlertTriangle size={18}/>Atenção: saldo insuficiente</div>{shortage.map(x=><p key={x.product.id} className="mt-2 text-red-100">{x.product.nome}: disponível {x.product.estoque_atual}, solicitado {x.quantity}.</p>)}{status==="pedido_confirmado"&&<label className="mt-4 flex cursor-pointer gap-2 text-xs leading-5"><input type="checkbox" checked={allowNegative} onChange={e=>setAllowNegative(e.target.checked)}/>Confirmar mesmo assim e permitir saldo negativo.</label>}</div>}<button disabled={saving} className="mt-7 flex w-full items-center justify-center gap-2 rounded-xl bg-[#27b899] py-3.5 font-bold text-white disabled:opacity-60">{saving?<LoaderCircle className="animate-spin" size={18}/>:<Check size={18}/>}{status==="pedido_confirmado"?"Confirmar pedido":"Salvar orçamento"}</button></aside></form>:<History sales={history} filterText={filterText} setFilterText={setFilterText} filterStatus={filterStatus} setFilterStatus={setFilterStatus} filterDate={filterDate} setFilterDate={setFilterDate} cancel={cancel} receipt={viewReceipt}/>} {receipt&&<ReceiptModal receipt={receipt} close={()=>setReceipt(null)}/>} {loadingReceipt&&<div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/30"><LoaderCircle className="animate-spin text-white" size={36}/></div>}</>}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="block text-sm font-semibold text-slate-700">{label}<div className="mt-1.5">{children}</div></label>}
function History({sales,filterText,setFilterText,filterStatus,setFilterStatus,filterDate,setFilterDate,cancel,receipt}:{sales:Sale[];filterText:string;setFilterText:(v:string)=>void;filterStatus:string;setFilterStatus:(v:string)=>void;filterDate:string;setFilterDate:(v:string)=>void;cancel:(s:Sale)=>void;receipt:(s:Sale)=>void}){return <><section className="rounded-2xl bg-white p-4 shadow-sm"><div className="grid gap-3 md:grid-cols-3"><label className="relative"><Search className="absolute left-3 top-3 text-slate-400" size={18}/><input value={filterText} onChange={e=>setFilterText(e.target.value)} placeholder="Cliente ou número" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 outline-none"/></label><select value={filterStatus} onChange={e=>setFilterStatus(e.target.value)} className="input"><option value="todos">Todos os status</option><option value="orcamento">Orçamentos</option><option value="pedido_confirmado">Pedidos confirmados</option><option value="cancelada">Cancelados</option></select><input type="date" value={filterDate} onChange={e=>setFilterDate(e.target.value)} className="input"/></div></section><section className="mt-5 overflow-hidden rounded-2xl bg-white shadow-sm"><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-6 py-4">Venda</th><th className="px-6 py-4">Cliente</th><th className="px-6 py-4">Data</th><th className="px-6 py-4">Pagamento</th><th className="px-6 py-4">Total</th><th className="px-6 py-4">Status</th><th className="px-6 py-4 text-right">Ações</th></tr></thead><tbody>{sales.map(s=><tr key={s.id} className="border-b border-slate-100 last:border-0"><td className="px-6 py-4 font-bold">#{s.numero}</td><td className="px-6 py-4">{clientName(s)||"—"}</td><td className="px-6 py-4">{new Date(`${s.data_venda}T12:00:00`).toLocaleDateString("pt-BR")}</td><td className="px-6 py-4 text-slate-600">{payment.find(p=>p.value===s.condicao_pagamento)?.label||s.condicao_pagamento}</td><td className="px-6 py-4 font-semibold">{money(s.total)}</td><td className="px-6 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass[s.status]}`}>{statusLabel[s.status]}</span></td><td className="px-6 py-4"><div className="flex justify-end gap-1"><button onClick={()=>receipt(s)} title="Visualizar recibo" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><FileText size={18}/></button>{s.status==="pedido_confirmado"&&<button onClick={()=>cancel(s)} title="Cancelar venda" className="rounded-lg p-2 text-red-600 hover:bg-red-50"><X size={18}/></button>}</div></td></tr>)}{!sales.length&&<tr><td colSpan={7} className="px-6 py-14 text-center text-slate-500">Nenhuma venda encontrada.</td></tr>}</tbody></table></div></section></>}
function ReceiptModal({receipt,close}:{receipt:Receipt;close:()=>void}){const customer=clientName(receipt.sale);return <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/40 p-4"><section className="mx-auto my-6 max-w-3xl rounded-2xl bg-white shadow-2xl"><div className="flex justify-end gap-2 border-b p-4"><button onClick={()=>window.print()} className="inline-flex items-center gap-2 rounded-lg bg-[#087f6a] px-3 py-2 text-sm font-bold text-white"><Printer size={16}/>Imprimir / salvar PDF</button><button onClick={close} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X/></button></div><article className="p-8 print:p-0"><header className="flex justify-between border-b-2 border-[#087f6a] pb-6"><div><p className="text-2xl font-bold text-[#087f6a]">AquaERP</p><p className="text-sm text-slate-500">Pedido / Recibo de Venda</p></div><div className="text-right"><p className="text-xl font-bold">#{receipt.sale.numero}</p><p className="text-sm text-slate-500">{new Date(`${receipt.sale.data_venda}T12:00:00`).toLocaleDateString("pt-BR")}</p></div></header><section className="mt-6 rounded-xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Cliente</p><p className="mt-1 font-semibold">{customer||"—"}</p></section><table className="mt-6 w-full text-sm"><thead className="border-b text-left text-xs uppercase text-slate-500"><tr><th className="pb-3">Produto</th><th className="pb-3">Qtd.</th><th className="pb-3">Valor unit.</th><th className="pb-3 text-right">Total</th></tr></thead><tbody>{receipt.items.map(i=><tr key={i.id} className="border-b"><td className="py-3">{i.produtos?.[0]?.nome}</td><td>{i.quantidade} {i.produtos?.[0]?.unidade_medida}</td><td>{money(i.preco_unitario)}</td><td className="text-right font-semibold">{money(i.total_item)}</td></tr>)}</tbody></table><div className="mt-6 flex justify-between border-t pt-5"><p className="text-sm text-slate-500">Pagamento: {payment.find(p=>p.value===receipt.sale.condicao_pagamento)?.label||receipt.sale.condicao_pagamento}</p><p className="text-xl font-bold">Total: {money(receipt.sale.total)}</p></div><p className="mt-10 text-center text-xs text-slate-400">Documento gerado pelo AquaERP.</p></article></section></div>}
