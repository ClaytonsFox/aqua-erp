import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { CadastroClientesFornecedores } from "./cadastro-clientes-fornecedores";
export const instant = false;

export default async function CadastrosPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso").eq("id", user.id).single();
  if (!profile || profile.status !== "ativo") redirect("/login");
  const { data: partners } = await supabase.from("clientes_fornecedores").select("*").order("nome_razao_social");
  return <div className="flex min-h-screen"><Sidebar admin={profile.nivel_acesso === "administrador"}/><main className="min-w-0 flex-1 p-6 lg:p-10"><CadastroClientesFornecedores initialPartners={partners ?? []}/></main></div>;
}
