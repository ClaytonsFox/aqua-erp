"use client";
import { hojeFinanceiro } from "@/lib/financeiro";
import Link from "next/link";
import type { ProdutoComPrecos } from "@/lib/precos-progressivos";
import { EditorFaixasPreco } from "./faixas-preco";
import { FormEvent, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, ChartColumnIncreasing, Check, Clock3, Edit3, History, LoaderCircle, PackagePlus, Plus, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Category="alevinos"|"peixe_vivo_engorda"|"racao"|"insumos"|"insumos_medicamentos"|"peixaria"|"equipamentos"|"bazar";
type Unit="milheiro"|"kg"|"saco"|"unidade"|"litro";
type Product=ProdutoComPrecos & {id:string;codigo:string|null;nome:string;descricao:string|null;categoria:Category;unidade_medida:Unit;estoque_atual:number;estoque_minimo:number;custo_medio:number;preco_venda:number;ativo:boolean};
type ProdutoMovimento = Pick<Product,"id"|"nome"|"estoque_atual"|"estoque_minimo"|"custo_medio"|"unidade_medida"|"ativo">;
type Supplier={id:string;nome_razao_social:string;tipo:"cliente"|"fornecedor"|"ambos";ativo:boolean};
type Movement={compras_codigos?:{codigo:string}|null;id:string;tipo:"entrada"|"saida"|"ajuste";quantidade:number;custo_unitario:number|null;data_movimentacao:string;origem:string|null;documento_referencia:string|null;observacoes:string|null;parceiro_id:string|null};
type ProductDraft=Omit<Product,"id">;
const blank:ProductDraft={codigo:"",nome:"",descricao:"",categoria:"alevinos",unidade_medida:"milheiro",estoque_atual:0,estoque_minimo:0,custo_medio:0,preco_venda:0,ativo:true,produto_faixas_preco:[]};
const cat:Record<Category,string>={alevinos:"Alevinos",peixe_vivo_engorda:"Peixe Vivo/Engorda",racao:"Ração",insumos:"Insumos",insumos_medicamentos:"Insumos/Medicamentos",peixaria:"Peixaria",equipamentos:"Equipamentos",bazar:"Bazar"};
const unit:Record<Unit,string>={milheiro:"Milheiro",kg:"Kg",saco:"Saco",unidade:"Unidade",litro:"Litro"};
const secondaryAction = "btn";
const money=(v:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(v||0);
const custoPreciso=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL",minimumFractionDigits:2,maximumFractionDigits:6});
const qty=(v:number)=>new Intl.NumberFormat("pt-BR",{maximumFractionDigits:3}).format(v||0);

export function ProdutosEstoque({podeConsultarCompra,initialProducts,productsError,faixasDisponiveis}:{podeConsultarCompra:boolean;initialProducts:Product[];productsError?:string;faixasDisponiveis:boolean}) {
 const [products,setProducts]=useState(initialProducts);
 const [search,setSearch]=useState("");
 const [historyProduct,setHistoryProduct]=useState<Product|null>(null);
 const [history,setHistory]=useState<Movement[]>([]);
 const [loadingHistory,setLoadingHistory]=useState(false);
 const [editing,setEditing]=useState<Product|null>(null);
 const [error,setError]=useState("");
 const [statusFilter, setStatusFilter] = useState("todos");
 const [changingStatus, setChangingStatus] = useState<string | null>(null);
 const list=useMemo(()=>{const q=search.toLowerCase().trim();return products.filter(p=>(statusFilter==="todos" || p.ativo===(statusFilter==="ativos")) && (!q||`${p.nome} ${p.codigo??""} ${cat[p.categoria]}`.toLowerCase().includes(q)))},[products,search,statusFilter]);
 const paraReposicao = products.filter(produto => produto.ativo && produto.estoque_atual < produto.estoque_minimo);
 async function toggleProductStatus(product: Product) {
   if (changingStatus) return;
   setChangingStatus(product.id);
   setError("");
   try {
     const { data, error } = await createClient().from("produtos")
       .update({ ativo: !product.ativo }).eq("id", product.id)
       .select("id,ativo").single();
     if (error) {
       setError(error.message);
       return;
     }
     setProducts(all => all.map(item => item.id === data.id ? { ...item, ativo: data.ativo } : item));
   } catch {
     setError("Não foi possível alterar a situação do produto.");
   } finally {
     setChangingStatus(null);
   }
 }
 async function openHistory(p:Product){setHistoryProduct(p);setLoadingHistory(true);setError("");const {data,error:dbError}=await createClient().from("movimentacoes_estoque").select("id,tipo,quantidade,custo_unitario,data_movimentacao,origem,documento_referencia,observacoes,parceiro_id,compras_codigos(codigo)").eq("produto_id",p.id).order("data_movimentacao",{ascending:false}).order("criado_em",{ascending:false}).overrideTypes<Movement[],{merge:false}>();setLoadingHistory(false);if(dbError){setError(dbError.message);setHistory([]);return}setHistory(data??[])}
 return <><div className="mb-8 flex flex-col justify-between gap-4 xl:flex-row xl:items-end"><div><p className="text-sm font-semibold uppercase tracking-[.16em] text-[#087f6a]">Controle operacional</p><h1 className="mt-1 text-3xl font-bold">Produtos & Estoque</h1><p className="mt-2 text-slate-500">Acompanhe saldos, reposições e movimentos de toda a operação.</p></div><div className="flex flex-wrap gap-3"><Link href="/estoque/relatorios" className={secondaryAction}><ChartColumnIncreasing size={18} aria-hidden="true"/>Relatórios</Link></div></div><div className="mb-5 grid gap-4 sm:grid-cols-3"><Stat label="Produtos ativos" value={products.filter(p=>p.ativo).length.toString()} /><Stat label="Abaixo do mínimo" value={paraReposicao.length.toString()} danger/><Stat label="Itens cadastrados" value={products.length.toString()} /></div>{productsError && <p role="alert" className="my-4 rounded-xl bg-red-50 p-3 text-red-700">Falha ao carregar produtos e faixas: {productsError}</p>}<PainelReposicao produtos={paraReposicao}/><section className="rounded-2xl bg-white p-4 shadow-sm"><label className="relative block"><Search className="absolute left-3 top-3 text-slate-400" size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar por nome, código ou categoria" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 outline-none focus:border-[#087f6a]"/></label><label className="mt-3 block max-w-xs text-sm font-semibold">Situação<select className="input mt-1" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="todos">Todos os produtos</option><option value="ativos">Ativos</option><option value="inativos">Inativos</option></select></label></section>{error&&<p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}<section className="mt-5 overflow-hidden rounded-2xl bg-white shadow-sm"><div className="overflow-x-auto"><table className="w-full min-w-[920px] text-left text-sm"><thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-6 py-4">Produto</th><th className="px-6 py-4">Categoria</th><th className="px-6 py-4">Unidade</th><th className="px-6 py-4">Saldo atual</th><th className="px-6 py-4">Custo / Venda</th><th className="px-6 py-4 text-right">Ações</th></tr></thead><tbody>{list.map(p=>{const low=p.ativo&&p.estoque_atual<p.estoque_minimo;return <tr key={p.id} className="border-b border-slate-100 last:border-0"><td className="px-6 py-4"><p className="font-semibold">{p.nome}</p><p className="text-xs text-slate-500">{p.codigo||"Sem código"}{!p.ativo && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">Inativo</span>}</p></td><td className="px-6 py-4"><span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-[#087f6a]">{cat[p.categoria]}</span></td><td className="px-6 py-4 text-slate-600">{unit[p.unidade_medida]}</td><td className="px-6 py-4"><p className={`font-bold ${low?"text-red-600":"text-slate-800"}`}>{low&&<AlertTriangle className="mr-1 inline" size={16}/>} {qty(p.estoque_atual)} {unit[p.unidade_medida]}</p><p className={`text-xs ${low?"text-red-500":"text-slate-400"}`}>Mínimo: {qty(p.estoque_minimo)}</p></td><td className="px-6 py-4"><p title={"Média unitária: "+custoPreciso.format(p.custo_medio)}>{money(p.custo_medio)}</p>
 {custoPreciso.format(p.custo_medio)!==money(p.custo_medio) && <p className="text-xs text-slate-500">Média: {custoPreciso.format(p.custo_medio)}</p>}<p className="text-xs text-slate-500">Venda: {money(p.preco_venda)}</p></td><td className="px-6 py-4"><div className="flex items-center justify-end gap-1"><button type="button" onClick={()=>toggleProductStatus(p)} disabled={changingStatus!==null} aria-label={(p.ativo?"Inativar ":"Reativar ")+p.nome} className="btn btn-compact">{changingStatus===p.id?"Salvando…":p.ativo?"Inativar":"Reativar"}</button><button onClick={()=>openHistory(p)} title="Histórico" className="btn btn-icon"><History size={18}/></button><button onClick={()=>setEditing(p)} title="Editar" className="btn btn-icon"><Edit3 size={17}/></button></div></td></tr>})}{list.length===0&&<tr><td colSpan={6} className="px-6 py-14 text-center text-slate-500">Nenhum produto encontrado.</td></tr>}</tbody></table></div></section>{editing && <EditorProduto editing={editing} faixasDisponiveis={faixasDisponiveis} close={()=>setEditing(null)}
   saved={produto=>{setProducts(all=>all.map(p=>p.id===produto.id?produto:p));setEditing(null);}}/>}{historyProduct&&<HistoryModal podeConsultarCompra={podeConsultarCompra} product={historyProduct} history={history} loading={loadingHistory} close={()=>setHistoryProduct(null)}/>}</>;
}
function PainelReposicao({ produtos }: {
  produtos: Product[];

}) {
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-sm" aria-labelledby="titulo-reposicao">
      <h2 id="titulo-reposicao" className="text-lg font-bold">Reposição de estoque</h2>
      {produtos.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Nenhum produto ativo abaixo do estoque mínimo.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">Produto</th>
                <th scope="col" className="px-3 py-2">Saldo</th>
                <th scope="col" className="px-3 py-2">Mínimo</th>
                <th scope="col" className="px-3 py-2">Falta para o mínimo</th>
                <th scope="col" className="px-3 py-2 text-right">Ação</th>
              </tr>
            </thead>
            <tbody>
              {produtos.map(produto => (
                <tr key={produto.id} className="border-b border-slate-100 last:border-0">
                  <th scope="row" className="px-3 py-2 font-semibold">{produto.nome}</th>
                  <td className="px-3 py-2">{qty(produto.estoque_atual)} {unit[produto.unidade_medida]}</td>
                  <td className="px-3 py-2">{qty(produto.estoque_minimo)} {unit[produto.unidade_medida]}</td>
                  <td className="px-3 py-2 font-semibold text-red-700">
                    {qty(produto.estoque_minimo - produto.estoque_atual)} {unit[produto.unidade_medida]}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Link className="btn btn-compact" href={"/compras?produto="+produto.id} aria-label={"Repor "+produto.nome+" em Compras"}>
                      <PackagePlus size={16} aria-hidden="true" /> Repor em Compras
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Stat({label,value,danger=false}:{label:string;value:string;danger?:boolean}){return <div className={`rounded-2xl p-5 shadow-sm ${danger?"bg-red-50":"bg-white"}`}><p className="text-sm text-slate-500">{label}</p><p className={`mt-2 text-2xl font-bold ${danger?"text-red-600":"text-slate-800"}`}>{value}</p></div>}
function Field({label,children,className=""}:{label:string;children:React.ReactNode;className?:string}){return <label className={`block text-sm font-semibold text-slate-700 ${className}`}>{label}<div className="mt-1.5">{children}</div></label>}
function Modal({children,close}:{children:React.ReactNode;close:()=>void}){return <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/40 p-4"><section className="mx-auto my-6 max-w-3xl rounded-2xl bg-white shadow-2xl"><header className="flex justify-end border-b p-4"><button type="button" onClick={close} aria-label="Fechar" className="btn btn-icon"><X aria-hidden="true"/></button></header>{children}</section></div>}
function ProductModal({draft,set,editing,error,saving,close,submit,faixasDisponiveis}:{draft:ProductDraft;faixasDisponiveis:boolean;set:<K extends keyof ProductDraft>(key:K,value:ProductDraft[K])=>void;editing:Product|null;error:string;saving:boolean;close:()=>void;submit:(e:FormEvent<HTMLFormElement>)=>void}){return <Modal close={close}><form onSubmit={submit}><div className="px-6 pb-6"><h2 className="text-xl font-bold">{editing?"Editar produto":"Novo produto"}</h2><p className="mt-1 text-sm text-slate-500">O estoque atual é o saldo inicial no cadastro. Para ajustar o saldo, acesse Compras → Lançar estoque.</p><div className="mt-6 grid gap-5 md:grid-cols-2"><Field label="Nome do produto"><input required value={draft.nome} onChange={e=>set("nome",e.target.value)} className="input"/></Field><Field label="Código interno"><input value={draft.codigo??""} onChange={e=>set("codigo",e.target.value)} readOnly={!editing} placeholder={editing ? undefined : "Gerado ao salvar"} className="input read-only:bg-slate-50"/></Field><Field label="Categoria"><select value={draft.categoria} onChange={e=>set("categoria",e.target.value as Category)} className="input">{Object.entries(cat).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field><Field label="Unidade de medida"><select value={draft.unidade_medida} onChange={e=>set("unidade_medida",e.target.value as Unit)} className="input">{Object.entries(unit).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field><Field label="Custo médio unitário"><input type="number" min="0" step="any" value={draft.custo_medio} onChange={e=>set("custo_medio",Number(e.target.value))} className="input"/></Field><Field label="Preço de venda padrão"><input type="number" min="0" step="0.01" value={draft.preco_venda} onChange={e=>set("preco_venda",Number(e.target.value))} className="input"/></Field><Field label="Estoque atual"><input type="number" min="0" step="0.001" value={draft.estoque_atual} onChange={e=>set("estoque_atual",Number(e.target.value))} className="input"/></Field><Field label="Estoque mínimo"><input type="number" min="0" step="0.001" value={draft.estoque_minimo} onChange={e=>set("estoque_minimo",Number(e.target.value))} className="input"/></Field><Field label="Descrição / observação" className="md:col-span-2"><textarea value={draft.descricao??""} onChange={e=>set("descricao",e.target.value)} rows={3} className="input resize-none"/></Field></div>{faixasDisponiveis && <EditorFaixasPreco faixas={draft.produto_faixas_preco} custo={draft.custo_medio} unidade={unit[draft.unidade_medida]} onChange={faixas=>set("produto_faixas_preco",faixas)}/>}{error&&<p className="mt-4 text-sm text-red-600">{error}</p>}</div><footer className="flex justify-end gap-3 border-t p-6"><button type="button" onClick={close} className="btn">Cancelar</button><button disabled={saving} className="btn btn-primary">{saving?<LoaderCircle className="animate-spin" size={18}/>:<Check size={18}/>}{saving?"Salvando...":"Salvar produto"}</button></footer></form></Modal>}

function MovementModal({products,suppliers,selected,setSelected,movementType,setMovementType,quantity,setQuantity,date,setDate,supplier,setSupplier,reason,setReason,cost,setCost,error,saving,close,submit}:{products:ProdutoMovimento[];suppliers:Supplier[];selected:string;setSelected:(v:string)=>void;movementType:"entrada"|"saida";setMovementType:(v:"entrada"|"saida")=>void;quantity:string;setQuantity:(v:string)=>void;date:string;setDate:(v:string)=>void;supplier:string;setSupplier:(v:string)=>void;reason:string;setReason:(v:string)=>void;cost:string;setCost:(v:string)=>void;error:string;saving:boolean;close:()=>void;submit:(e:FormEvent<HTMLFormElement>)=>void}){return <Modal close={close}><form onSubmit={submit}><div className="px-6 pb-6"><h2 className="text-xl font-bold">Lançar estoque</h2><p className="mt-1 text-sm text-slate-500">Cada lançamento atualiza o saldo e permanece no histórico do produto.</p><div className="mt-6 grid gap-5 md:grid-cols-2"><Field label="Tipo de movimentação"><div className="flex gap-2"><button type="button" onClick={()=>setMovementType("entrada")} className="btn flex-1" aria-pressed={movementType==="entrada"}><ArrowUpCircle size={18}/>Entrada</button><button type="button" onClick={()=>setMovementType("saida")} className="btn flex-1" aria-pressed={movementType==="saida"}><ArrowDownCircle size={18}/>Saída</button></div></Field><Field label="Produto"><select required value={selected} onChange={e=>setSelected(e.target.value)} className="input"><option value="">Selecione</option>{products.map(p=><option key={p.id} value={p.id}>{p.nome} — saldo: {qty(p.estoque_atual)} {unit[p.unidade_medida]}</option>)}</select></Field><Field label="Quantidade"><input required inputMode="decimal" value={quantity} onChange={e=>setQuantity(e.target.value)} placeholder="0,000" className="input"/></Field><Field label="Data"><input required type="date" value={date} onChange={e=>setDate(e.target.value)} className="input"/></Field>{movementType==="entrada"&&<><Field label="Fornecedor"><select value={supplier} onChange={e=>setSupplier(e.target.value)} className="input"><option value="">Não vincular</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.nome_razao_social}</option>)}</select></Field><Field label="Custo unitário"><input inputMode="decimal" value={cost} onChange={e=>setCost(e.target.value)} placeholder="0,00" className="input"/></Field></>}{movementType === "saida" && <Field label="Classificação da saída">
  <select name="motivo_classificado" className="input" required defaultValue="">
    <option value="" disabled>Selecione o tipo de saída</option>
    <option value="consumo_interno">Consumo interno</option>
    <option value="perda">Perda</option>
    <option value="quebra">Quebra</option>
    <option value="mortalidade">Mortalidade</option>
    <option value="outra_saida">Outra saída</option>
  </select>
</Field>}<Field label="Motivo / observação" className="md:col-span-2"><textarea required value={reason} onChange={e=>setReason(e.target.value)} rows={3} placeholder={movementType==="entrada"?"Ex.: compra de ração ou lote produzido":"Ex.: consumo interno, perda ou mortalidade"} className="input resize-none"/></Field></div>{error&&<p className="mt-4 text-sm text-red-600">{error}</p>}</div><footer className="flex justify-end gap-3 border-t p-6"><button type="button" onClick={close} className="btn">Cancelar</button><button disabled={saving} className="btn btn-primary">{saving?<LoaderCircle className="animate-spin" size={18}/>:<Check size={18}/>}{saving?"Registrando...":"Registrar movimento"}</button></footer></form></Modal>}

function HistoryModal({podeConsultarCompra,product,history,loading,close}:{podeConsultarCompra:boolean;product:Product;history:Movement[];loading:boolean;close:()=>void}){return <Modal close={close}><div className="px-6 pb-6"><h2 className="text-xl font-bold">Histórico de estoque</h2><p className="mt-1 text-sm text-slate-500">{product.nome} • saldo atual: {qty(product.estoque_atual)} {unit[product.unidade_medida]}</p><div className="mt-6 overflow-x-auto rounded-xl border"><table className="w-full min-w-[600px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Data</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Quantidade</th><th className="px-4 py-3">Motivo</th><th className="px-4 py-3">Custo</th></tr></thead><tbody>{loading?<tr><td colSpan={5} className="p-8 text-center"><LoaderCircle className="mx-auto animate-spin text-[#087f6a]"/></td></tr>:history.map(m=><tr key={m.id} className="border-t"><td className="px-4 py-3">{new Date(`${m.data_movimentacao}T12:00:00`).toLocaleDateString("pt-BR")}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${m.tipo==="entrada"?"bg-emerald-100 text-emerald-700":"bg-red-100 text-red-700"}`}>{m.tipo}</span></td><td className="px-4 py-3 font-semibold">{m.tipo==="entrada"?"+":"-"}{qty(m.quantidade)}</td><td className="px-4 py-3 text-slate-600">{m.origem||m.observacoes||"—"}
  {m.compras_codigos && <div className="text-xs font-semibold text-teal-700">
    {podeConsultarCompra?<Link className="underline" href={"/compras/"+m.compras_codigos.codigo}>{m.compras_codigos.codigo}</Link>:m.compras_codigos.codigo}
    {m.documento_referencia && " · "+m.documento_referencia}
  </div>}</td><td className="px-4 py-3">{m.custo_unitario===null?"—":custoPreciso.format(m.custo_unitario)}</td></tr>)}{!loading&&history.length===0&&<tr><td colSpan={5} className="p-8 text-center text-slate-500"><Clock3 className="mx-auto mb-2 text-slate-300"/>Nenhum movimento registrado.</td></tr>}</tbody></table></div></div></Modal>}

export function NovoProduto({faixasDisponiveis}:{faixasDisponiveis:boolean}) {
 const [aberto,setAberto]=useState(false);
 const [nome,setNome]=useState("");
 return <>
   <button type="button" className="btn btn-primary" onClick={()=>{setNome("");setAberto(true);}}><Plus size={18}/>Novo produto</button>
   {nome && <p role="status" className="mt-2 text-sm text-teal-800">{nome} cadastrado. <Link href="/estoque" className="underline">Ver estoque</Link></p>}
   {aberto && <EditorProduto editing={null} faixasDisponiveis={faixasDisponiveis} close={()=>setAberto(false)}
     saved={p=>{setNome(p.nome);setAberto(false);}}/>}
 </>;
}

function EditorProduto({editing,faixasDisponiveis,saved,close}:{
 editing:Product|null;faixasDisponiveis:boolean;saved:(p:Product)=>void;close:()=>void;
}) {
 const [draft,setDraft]=useState<ProductDraft>(()=>{
   if(!editing) return blank;
   const {id,...campos}=editing;
   void id;
   return campos;
 });
 const [error,setError]=useState("");
 const [saving,setSaving]=useState(false);
 const set=<K extends keyof ProductDraft>(key:K,value:ProductDraft[K])=>setDraft(p=>({...p,[key]:value}));

 async function saveProduct(event: FormEvent<HTMLFormElement>) {
   event.preventDefault();
   setSaving(true);
   setError("");
   const { produto_faixas_preco: faixas, ...campos } = draft;
   try {
     const supabase = createClient();
     const payload = { ...campos, codigo: editing ? draft.codigo || null : null, descricao: draft.descricao || null };
     const { ativo, estoque_atual, ...camposEdicao } = payload;
     const { data, error } = faixasDisponiveis
       ? await supabase.rpc("salvar_produto_com_faixas", { p_id: editing?.id ?? null, p_produto: payload, p_faixas: faixas })
       : editing
         ? await supabase.from("produtos").update(camposEdicao).eq("id", editing.id).select("*").single()
         : await supabase.from("produtos").insert({ ...camposEdicao, ativo, estoque_atual }).select("*").single();
     if (error || !data) {
       setError(error?.message ?? "Não foi possível salvar o produto.");
       return;
     }
     const produto = faixasDisponiveis ? data as Product : { ...data, produto_faixas_preco: [] } as Product;
     saved(produto);
   } catch {
     setError("Não foi possível salvar o produto.");
   } finally {
     setSaving(false);
   }
 }

 return <ProductModal draft={draft} set={set} editing={editing} error={error} saving={saving} close={close} submit={saveProduct} faixasDisponiveis={faixasDisponiveis}/>;
}

export function LancarEstoque({initialProducts,suppliers,produtoId}:{
 initialProducts:ProdutoMovimento[];suppliers:Supplier[];produtoId?:string;
}) {
 const [products,setProducts]=useState(initialProducts);
 const reposicao=products.find(p=>p.ativo && p.id===produtoId);
 const [movementOpen,setMovementOpen]=useState(!!reposicao);
 const [error,setError]=useState("");
 const [aviso,setAviso]=useState("");
 const [saving,setSaving]=useState(false);
 const [selected,setSelected]=useState(reposicao?.id ?? ""),[movementType,setMovementType]=useState<"entrada"|"saida">("entrada"),[quantity,setQuantity]=useState(reposicao ? String(Math.max(0,Number((reposicao.estoque_minimo-reposicao.estoque_atual).toFixed(3)))) : ""),[movementDate,setMovementDate]=useState(hojeFinanceiro()),[supplier,setSupplier]=useState(""),[reason,setReason]=useState(""),[cost,setCost]=useState("");
 function abrirMovimento() {
   setError("");setAviso("");setMovementDate(hojeFinanceiro());
   setSelected("");
   setMovementType("entrada");
   setQuantity("");
   setSupplier("");
   setReason("");
   setCost("");
   setMovementOpen(true);
 }

 async function saveMovement(e:FormEvent<HTMLFormElement>){e.preventDefault();setError("");const amount=Number(quantity.replace(",","."));if(!selected||!amount||amount<=0){setError("Escolha o produto e informe uma quantidade válida.");return}setSaving(true);const classification = new FormData(e.currentTarget).get("motivo_classificado");const {error:dbError}=await createClient().from("movimentacoes_estoque").insert({produto_id:selected,tipo:movementType,quantidade:amount,...(classification?{motivo_classificado:classification}:{}),custo_unitario:movementType==="saida"?(products.find(p=>p.id===selected)?.custo_medio??null):cost?Number(cost.replace(",",".")):null,data_movimentacao:movementDate,parceiro_id:supplier||null,origem:reason||null,observacoes:reason||null});
 if(dbError){setSaving(false);setError(dbError.message);return}
 const {data:atual}=await createClient().from("produtos").select("estoque_atual,custo_medio").eq("id",selected).single();
 setSaving(false);
 setMovementOpen(false);
 if(!atual){setAviso("Movimento registrado. Atualize a página para consultar o saldo.");return}
 const produto=products.find(p=>p.id===selected);
 setAviso((produto?.nome ?? "Produto")+" · Saldo atualizado: "+qty(atual.estoque_atual)+" · Custo médio: "+custoPreciso.format(atual.custo_medio));
 setProducts(all=>all.map(p=>p.id===selected?{...p,...atual}:p));
 setQuantity("");setReason("");setCost("");setSupplier("")}

 return <>
   <button type="button" className="btn" onClick={()=>abrirMovimento()}><PackagePlus size={18}/>Lançar estoque</button>
   {aviso && <p role="status" className="mt-3 text-sm text-teal-800">{aviso}</p>}
   {movementOpen&&<MovementModal products={products.filter(p=>p.ativo)} suppliers={suppliers.filter(s=>s.tipo==="fornecedor"||s.tipo==="ambos")} selected={selected} setSelected={id=>{setSelected(id);setQuantity("")}} movementType={movementType} setMovementType={type=>{if(type!==movementType){setMovementType(type);setQuantity("")}}} quantity={quantity} setQuantity={setQuantity} date={movementDate} setDate={setMovementDate} supplier={supplier} setSupplier={setSupplier} reason={reason} setReason={setReason} cost={cost} setCost={setCost} error={error} saving={saving} close={()=>setMovementOpen(false)} submit={saveMovement}/>}
 </>;
}
