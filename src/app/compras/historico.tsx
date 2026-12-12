import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { centavos, dataBr, reais } from "@/lib/financeiro";
import { Imprimir } from "./imprimir";

export type FiltrosCompra = Partial<Record<"codigo"|"fornecedor"|"nota"|"inicio"|"fim"|"situacao"|"pagina",string>>;
type Resumo = {
  codigo:string; fornecedor:string; documento:string|null; entrada:string;
  nota:number; frete_externo:number; total:number; pago:number; saldo:number; situacao:string;
};

const situacoes=["Em aberto","Parcial","Vencida","Quitada","Cancelada","Cancelamento parcial","Sem títulos"];
const campo="grid min-w-0 gap-1 text-sm font-semibold";
const escapar=(s:string)=>s.replace(/[%_\\]/g,"\\$&");

export async function HistoricoCompras({filtros,relatorio=false}:{filtros:FiltrosCompra;relatorio?:boolean}){
  const db=await createClient();
  const rota=relatorio?"/relatorios/compras":"/compras";
  const pagina=Math.max(1,parseInt(filtros.pagina??"1")||1);
  const parametros=new URLSearchParams();
  for(const nome of ["codigo","fornecedor","nota","inicio","fim","situacao"] as const){
    const valor=filtros[nome];
    if(typeof valor==="string" && valor.trim()) parametros.set(nome,valor.trim());
  }
  const valor=(nome:string)=>parametros.get(nome)??"";
  const codigo=valor("codigo").toUpperCase().replace(/^CMP[- ]?/,"");
  const tamanho=relatorio?500:20;
  const compras:Resumo[]=[];
  let mais=false;
  let erro=valor("inicio") && valor("fim") && valor("inicio")>valor("fim") ? "Confira o período de entrada." : "";
  if(codigo && !/^\d+$/.test(codigo)) erro="Informe um código como CMP-000001 ou apenas o número.";
  while(!erro){
    let consulta=db.rpc("historico_compras").order("numero",{ascending:false});
    if(codigo) consulta=consulta.eq("codigo","CMP-"+codigo.padStart(6,"0"));
    if(valor("fornecedor")) consulta=consulta.ilike("fornecedor","%"+escapar(valor("fornecedor"))+"%");
    if(valor("nota")) consulta=consulta.ilike("documento","%"+escapar(valor("nota"))+"%");
    if(valor("inicio")) consulta=consulta.gte("entrada",valor("inicio"));
    if(valor("fim")) consulta=consulta.lte("entrada",valor("fim"));
    if(valor("situacao")) consulta=consulta.eq("situacao",valor("situacao"));
    const offset=relatorio?compras.length:(pagina-1)*tamanho;
    const {data,error}=await consulta.range(offset,offset+tamanho);
    if(error){erro="Não foi possível consultar as compras. Confira os filtros e tente novamente.";break;}
    compras.push(...(data??[]).slice(0,tamanho));
    mais=(data?.length??0)>tamanho;
    if(!mais || !relatorio) break;
  }
  const soma=(coluna:"nota"|"total"|"pago"|"saldo")=>reais(compras.reduce((s,c)=>s+centavos(c[coluna]),0)/100);
  const destino=(p:number)=>rota+"?"+parametros.toString()+"&pagina="+p+"#historico";
  return <section id="historico" className="mt-7 min-w-0 space-y-5 rounded-2xl bg-white p-5 shadow-sm print:p-0 print:shadow-none">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-bold">{relatorio?"Compras por entrada":"Histórico de compras"}</h2>
      {relatorio?<Imprimir/>:<Link className="btn" href={"/relatorios/compras?"+parametros}>Relatório de compras</Link>}
    </div>
    <form method="get" action={rota+"#historico"} key={parametros.toString()} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
      <label className={campo}>Código<input className="input" name="codigo" defaultValue={valor("codigo")} placeholder="CMP-000001"/></label>
      <label className={campo}>Fornecedor<input className="input" name="fornecedor" defaultValue={valor("fornecedor")}/></label>
      <label className={campo}>Nota fiscal ou referência<input className="input" name="nota" defaultValue={valor("nota")}/></label>
      <label className={campo}>Situação financeira<select className="input" name="situacao" defaultValue={valor("situacao")}>
        <option value="">Todas</option>{situacoes.map(s=><option key={s}>{s}</option>)}
      </select></label>
      <label className={campo}>Entrada de<input className="input" type="date" name="inicio" defaultValue={valor("inicio")}/></label>
      <label className={campo}>Até<input className="input" type="date" name="fim" defaultValue={valor("fim")}/></label>
      <div className="flex items-end gap-2"><button className="btn btn-primary">Filtrar</button><Link className="btn" href={rota+"#historico"}>Limpar</Link></div>
    </form>
    {erro?<p role="alert">{erro}</p>:<>
      {relatorio && <div className="space-y-2">
        <p className="text-sm text-slate-600">{valor("inicio")?dataBr(valor("inicio")):"Desde o início"} até {valor("fim")?dataBr(valor("fim")):"a última entrada"} · {compras.length} compra(s)
          {["codigo","fornecedor","nota","situacao"].map(k=>valor(k) && " · "+valor(k))}</p>
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-teal-50 p-4 text-sm xl:grid-cols-4">
          <span>Notas <b>{soma("nota")}</b></span><span>Com frete externo <b>{soma("total")}</b></span>
          <span>Principal pago <b>{soma("pago")}</b></span><span>Em aberto <b>{soma("saldo")}</b></span>
        </div>
      </div>}
      {compras.length>0?<div className="overflow-x-auto print:overflow-visible">
        <table className="w-full text-left text-sm print:text-xs">
          <thead className="bg-slate-50"><tr>{["Código","Entrada","Fornecedor","Nota fiscal","Total da compra","Saldo a pagar","Situação"].map(h=><th className="p-3 print:p-1" key={h}>{h}</th>)}</tr></thead>
          <tbody>{compras.map(c=><tr className="border-b" key={c.codigo}>
            <td className="whitespace-nowrap p-3 print:p-1"><Link className="font-bold text-teal-800 underline" href={"/compras/"+c.codigo}>{c.codigo}</Link></td>
            <td className="p-3 print:p-1">{dataBr(c.entrada)}</td><td className="p-3 print:p-1">{c.fornecedor}</td>
            <td className="p-3 print:p-1">{c.documento||"Sem nota"}</td>
            <td className="p-3 print:p-1">{reais(c.total)}{c.frete_externo>0 && <small className="block">Inclui {reais(c.frete_externo)} de frete externo</small>}</td>
            <td className="p-3 font-semibold print:p-1">{reais(c.saldo)}</td>
            <td className={"p-3 print:p-1 "+(c.situacao==="Quitada"?"text-teal-800":c.situacao==="Vencida"?"text-red-700":"")}>{c.situacao}</td>
          </tr>)}</tbody>
        </table>
      </div>:<p>Nenhuma compra encontrada.</p>}
      {!relatorio && (pagina>1||mais) && <nav className="flex items-center gap-3">
        {pagina>1 && <Link className="btn" href={destino(pagina-1)}>Anterior</Link>}Página {pagina}
        {mais && <Link className="btn" href={destino(pagina+1)}>Próxima</Link>}
      </nav>}
    </>}
  </section>;
}
