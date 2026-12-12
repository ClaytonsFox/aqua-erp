import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { ArrowRight, ShoppingCart, Boxes, ChartColumnIncreasing, ReceiptText, Wallet } from "lucide-react";

export const instant = false;

const relatorios = [
  {modulo:"estoque",href:"/relatorios/compras",nome:"Compras",icone:ShoppingCart,descricao:"Notas por fornecedor, custos, pagamentos e saldos a pagar."},
  {modulo:"estoque",href:"/estoque/relatorios",nome:"Estoque",icone:Boxes,descricao:"Saldos, movimentações e custos dos produtos."},
  {modulo:"vendas",href:"/vendas/relatorios",nome:"Vendas",icone:ReceiptText,descricao:"Vendas por período, cliente e produto."},
  {modulo:"financeiro",href:"/financeiro/relatorios",nome:"Financeiro",icone:Wallet,descricao:"Contas a pagar, contas a receber e fluxo de caixa."},
  {modulo:"financeiro",href:"/financeiro/dre",nome:"DRE gerencial",icone:ChartColumnIncreasing,descricao:"Receitas, custos e despesas por competência e centro de custo."},
] as const;

export default async function Relatorios() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const {data:perfil} = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id",user.id).single();
  if (perfil?.status !== "ativo") redirect("/login");
  const disponiveis = relatorios.filter(r=>podeAcessar(perfil,r.modulo) && (r.href!=="/relatorios/compras" || podeAcessar(perfil,"financeiro")));
  if (!disponiveis.length) redirect("/dashboard");
  return <div className="flex min-h-screen">
    <Sidebar perfil={perfil}/>
    <main className="min-w-0 flex-1 p-6 lg:p-10">
      <h1 className="text-3xl font-bold">Relatórios</h1>
      <div className="mt-7 grid max-w-5xl gap-5 lg:grid-cols-2">
        {disponiveis.map(({nome,href,icone:Icone,descricao})=>
          <Link key={href} href={href} className="group rounded-2xl border border-transparent bg-white p-6 shadow-sm hover:border-teal-600">
            <div className="flex items-center gap-3">
              <Icone className="text-teal-700"/>
              <h2 className="text-xl font-bold">{nome}</h2>
              <ArrowRight className="ml-auto text-teal-700 group-hover:translate-x-1"/>
            </div>
            <p className="mt-3 text-slate-600">{descricao}</p>
          </Link>)}
      </div>
    </main>
  </div>;
}
