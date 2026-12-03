import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { ProdutosEstoque } from "./produtos-estoque";
export const instant = false;

export default async function EstoquePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso").eq("id", user.id).single();
  if (!profile || profile.status !== "ativo") redirect("/login");
  const { data: products } = await supabase.from("produtos").select("*").order("nome");
  const { data: suppliers } = await supabase.from("clientes_fornecedores").select("id,nome_razao_social,tipo,ativo").eq("ativo", true).order("nome_razao_social");
  return <div className="flex min-h-screen"><Sidebar admin={profile.nivel_acesso === "administrador"}/><main className="min-w-0 flex-1 p-6 lg:p-10"><ProdutosEstoque initialProducts={products ?? []} suppliers={suppliers ?? []}/></main></div>;
}
