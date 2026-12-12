import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";
import { dataBr, reais, centavos } from "@/lib/financeiro";
import { Imprimir } from "../imprimir";

export const instant=false;

type Item = {codigo:string;produto:string;unidade:string;quantidade:number;unitario:number;bruto:number;total:number};
type Baixa = {data:string;forma:string;conta:string|null;valor:number;estorno:string|null;principal:number;juros:number;multa:number;desconto:number};
type Titulo = {id:string;descricao:string;credor:string;centro:string|null;vencimento:string;valor:number;pago:number;status:string;conciliado:boolean;baixas:Baixa[]};
type Compra = {codigo:string;fornecedor:string;documento:string|null;emissao:string|null;entrada:string;
  frete:number;transportadora:string|null;seguro:number;desconto:number;despesas:number;nota:number;itens:Item[];titulos:Titulo[]};
const painel="space-y-4 rounded-2xl bg-white p-5 shadow-sm print:p-0 print:shadow-none";

export default async function DetalharCompra({params}:{params:Promise<{codigo:string}>}){
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const {data:perfil} = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id",user.id).single();
  if (perfil?.status !== "ativo") redirect("/login");
  if (!podeAcessar(perfil,"financeiro") || !podeAcessar(perfil,"estoque")) redirect("/dashboard");
  const codigo=(await params).codigo.toUpperCase();
  if(!/^CMP-\d{6,}$/.test(codigo)) notFound();
  const {data,error}=await db.rpc("detalhar_compra",{p_codigo:codigo});
  if(error) throw new Error("Não foi possível consultar a compra.");
  if(!data) notFound();
  const c:Compra=data;
  const bruto=c.itens.reduce((s,i)=>s+centavos(i.bruto),0)/100;
  const saldo=c.titulos.reduce((s,t)=>s+(t.status==="cancelado"?0:Math.max(0,centavos(t.valor)-centavos(t.pago))),0)/100;
  const resumo=[
    ["Produtos",bruto],["Frete na nota",c.transportadora?0:c.frete],["Seguro",c.seguro],["Outras despesas",c.despesas],
    ["Desconto",c.desconto?-c.desconto:0],["Total da nota",c.nota],["Frete separado",c.transportadora?c.frete:0],
    ["Custo de aquisição",c.nota+(c.transportadora?c.frete:0)]
  ] as const;
  return <div className="finance-report-layout flex min-h-screen">
    <div className="print:hidden"><Sidebar perfil={perfil}/></div>
    <main className="min-w-0 flex-1 space-y-6 p-6 lg:p-10 print:p-0">
      <div className="flex justify-between print:hidden"><Link className="font-semibold text-teal-700" href="/compras#historico">← Histórico de compras</Link><Imprimir/></div>
      <header>
        <h1 className="text-3xl font-bold">Compra {c.codigo}</h1>
        <h2 className="mt-2 text-xl">{c.fornecedor}</h2>
        <p>{c.documento?"Nota / referência "+c.documento:"Sem nota"} · Emissão {c.emissao?dataBr(c.emissao):"não informada"} · Entrada {dataBr(c.entrada)}</p>
        {c.transportadora && <p>Transportadora · {c.transportadora}</p>}
      </header>
      <section className={painel}>
        <h2 className="text-xl font-bold">Produtos e rateio</h2>
        <div className="overflow-x-auto print:overflow-visible"><table className="w-full text-left text-sm">
          <thead className="bg-slate-50"><tr>{["Produto","Quantidade","Unitário da nota","Subtotal","Rateio líquido","Custo total"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{c.itens.map(i=><tr key={i.codigo||i.produto} className="border-b">
            <td className="p-2">{i.produto}<small className="block">{i.codigo}</small></td>
            <td className="p-2">{Number(i.quantidade).toLocaleString("pt-BR")} {i.unidade}</td>
            <td className="p-2">{reais(i.unitario)}</td><td className="p-2">{reais(i.bruto)}</td>
            <td className="p-2">{reais(i.total-i.bruto)}</td><td className="p-2">{reais(i.total)}
              <small className="block">{(i.total/i.quantidade).toLocaleString("pt-BR",{style:"currency",currency:"BRL",maximumFractionDigits:6})} por unidade</small>
            </td>
          </tr>)}</tbody>
        </table></div>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm xl:grid-cols-4">{resumo.map(([rotulo,v])=>
          <div key={rotulo}><dt>{rotulo}</dt><dd className="font-bold">{reais(v)}</dd></div>)}</dl>
      </section>
      <section className={painel}>
        <div className="flex flex-wrap justify-between gap-2"><h2 className="text-xl font-bold">Boletos e pagamentos</h2><strong>Saldo a pagar · {reais(saldo)}</strong></div>
        {c.titulos.map(t=><article key={t.id} className="space-y-2 border-t pt-3 text-sm print:break-inside-avoid">
          <div className="flex flex-wrap justify-between gap-2"><strong>{t.descricao}</strong><strong>{reais(t.valor)} · {t.status}{t.conciliado?" · conciliado":""}</strong></div>
          <p>{t.credor} · Vencimento {dataBr(t.vencimento)} · {t.centro||"Sem centro de custo"}</p>
          {t.baixas.length===0 && <p className="text-slate-600">Nenhum pagamento registrado.</p>}
          {t.baixas.map((b,i)=><div key={i} className="rounded-lg bg-slate-50 p-3">
            <p>{dataBr(b.data)} · {b.forma} · {b.conta||"Sem conta"} · {reais(b.valor)}
              {b.estorno && <strong> · Estornado em {dataBr(b.estorno)}</strong>}</p>
            {(b.juros>0||b.multa>0||b.desconto>0) && <p>Principal {reais(b.principal)} · Juros {reais(b.juros)} · Multa {reais(b.multa)} · Desconto {reais(b.desconto)}</p>}
          </div>)}
        </article>)}
      </section>
    </main>
  </div>;
}
