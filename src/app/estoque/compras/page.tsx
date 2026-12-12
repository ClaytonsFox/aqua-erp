import { redirect } from "next/navigation";
import Link from "next/link";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { Compra } from "./compra";

export const instant = false;

export default async function ComprasPage(){
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) redirect("/login");
  const {data:perfil}=await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id",user.id).single();
  if(perfil?.status!=="ativo") redirect("/login");
  if(!podeAcessar(perfil,"estoque") || !podeAcessar(perfil,"financeiro")) redirect("/dashboard");
  const [produtos,fornecedores,centros,contas]=await Promise.all([
    db.from("produtos").select("id,nome,codigo,unidade_medida").eq("ativo",true).order("nome"),
    db.from("clientes_fornecedores").select("id,nome_razao_social").eq("ativo",true).in("tipo",["fornecedor","ambos"]).order("nome_razao_social"),
    db.from("centros_custo").select("codigo,nome").eq("ativo",true).order("nome"),
    db.from("contas_financeiras").select("id,nome").eq("ativo",true).order("nome")
  ]);
  return <div className="flex min-h-screen"><Sidebar perfil={perfil}/>
    <main className="min-w-0 flex-1 p-5 lg:p-10">
      <div className="mx-auto max-w-5xl">
        <Link href="/compras" className="font-semibold text-teal-700">← Compras</Link>
        <h1 className="mt-3 text-3xl font-bold">Compra para revenda</h1>
        <p className="mb-6 mt-2 text-slate-600">Registre a entrada dos produtos e as contas a pagar em uma única operação.</p>
        {produtos.error || fornecedores.error || centros.error || contas.error
          ? <p role="alert">Não foi possível consultar os cadastros da compra.</p>
          : <Compra produtos={produtos.data} fornecedores={fornecedores.data} centros={centros.data} contas={contas.data}/>}
      </div>
    </main>
  </div>;
}
