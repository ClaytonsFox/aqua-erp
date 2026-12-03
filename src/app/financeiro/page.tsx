import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { Financeiro } from "./financeiro";
export const instant = false;
export default async function FinanceiroPage(){const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/login");const {data:profile}=await supabase.from("usuarios").select("status,nivel_acesso").eq("id",user.id).single();if(!profile||profile.status!=="ativo")redirect("/login");const {data:items}=await supabase.from("financeiro").select("*,clientes_fornecedores(nome_razao_social)").order("vencimento");const {data:suppliers}=await supabase.from("clientes_fornecedores").select("id,nome_razao_social,tipo").eq("ativo",true).in("tipo",["fornecedor","ambos"]).order("nome_razao_social");return <div className="flex min-h-screen"><Sidebar admin={profile.nivel_acesso==="administrador"}/><main className="min-w-0 flex-1 p-6 lg:p-10"><Financeiro initialItems={items??[]} suppliers={suppliers??[]}/></main></div>}
