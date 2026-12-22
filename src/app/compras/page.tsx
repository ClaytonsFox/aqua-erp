import { connection } from "next/server";
import { Comercial } from "@/app/empresa/fiscal/comercial";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { ShoppingCart, PackagePlus } from "lucide-react";
import { HistoricoCompras, type FiltrosCompra } from "./historico";
import { LancarEstoque } from "../estoque/produtos-estoque";

export const instant = false;

export default async function Compras({searchParams}:{searchParams:Promise<FiltrosCompra & {produto?:string}>}) {
  await connection();
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const {data:perfil} = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id",user.id).single();
  if (perfil?.status !== "ativo") redirect("/login");
  if (!podeAcessar(perfil,"estoque")) redirect("/dashboard");
  const filtros = await searchParams;
  const {produto} = filtros;
  const [produtos,fornecedores] = await Promise.all([
    db.from("produtos").select("id,nome,estoque_atual,estoque_minimo,custo_medio,unidade_medida,ativo").eq("ativo",true).order("nome"),
    db.from("clientes_fornecedores").select("id,nome_razao_social,tipo,ativo").eq("ativo",true).in("tipo",["fornecedor","ambos"]).order("nome_razao_social")
  ]);
  return <div className="flex min-h-screen">
    <Sidebar perfil={perfil}/>
    <main className="min-w-0 flex-1 p-6 lg:p-10">
      {perfil.nivel_acesso === "administrador" && <Comercial tipo="COMPRA" />}
      <h1 className="text-3xl font-bold">Compras</h1>
      <p className="mt-2 text-slate-600">Escolha se a operação deve gerar uma conta a pagar.</p>
      <div className="mt-7 grid max-w-5xl gap-5 lg:grid-cols-2">
        {podeAcessar(perfil,"financeiro") && <section className="rounded-2xl bg-white p-6 shadow-sm">
          <ShoppingCart className="text-teal-700"/>
          <h2 className="mt-4 text-xl font-bold">Compra para revenda</h2>
          <p className="mb-5 mt-2 text-slate-600">Registre fornecedor, produtos e vencimentos. A compra atualiza o estoque e gera as contas a pagar.</p>
          <Link className="btn btn-primary" href="/estoque/compras">Nova compra</Link>
        </section>}
        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <PackagePlus className="text-teal-700"/>
          <h2 className="mt-4 text-xl font-bold">Movimentação manual</h2>
          <p className="mb-5 mt-2 text-slate-600">Registre uma entrada ou saída sem gerar título financeiro. Use para produção própria, consumo ou ajustes.</p>
          {produtos.error || fornecedores.error ? <p role="alert">Não foi possível carregar os cadastros.</p> :
            <LancarEstoque key={produto ?? "manual"} produtoId={produto} initialProducts={produtos.data} suppliers={fornecedores.data}/>}
        </section>
      </div>
      <Link className="mt-6 inline-block font-semibold text-teal-700" href="/estoque">Consultar saldos e histórico de produtos →</Link>
      {podeAcessar(perfil,"financeiro") && <HistoricoCompras filtros={filtros}/>}
    </main>
  </div>;
}
