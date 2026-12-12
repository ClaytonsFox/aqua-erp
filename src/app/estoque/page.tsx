import { redirect } from "next/navigation";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { camposFaixas } from "@/lib/precos-progressivos";
import { ProdutosEstoque } from "./produtos-estoque";
export const instant = false;

export default async function EstoquePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (!profile || profile.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "estoque")) redirect("/dashboard");
  const consulta = await supabase.from("produtos").select(`*,${camposFaixas}`).order("nome");
  const faixasDisponiveis = consulta.error?.code !== "PGRST200";
  const cadastro = faixasDisponiveis ? null : await supabase.from("produtos").select("*").order("nome");
  const products = cadastro ? cadastro.data?.map(produto => ({ ...produto, produto_faixas_preco: [] })) : consulta.data;
  const productsError = cadastro ? cadastro.error : consulta.error;
  return <div className="flex min-h-screen"><Sidebar perfil={profile}/><main className="min-w-0 flex-1 p-6 lg:p-10"><ProdutosEstoque podeConsultarCompra={podeAcessar(profile,"financeiro")} initialProducts={products ?? []} productsError={productsError?.message} faixasDisponiveis={faixasDisponiveis}/></main></div>;
}
