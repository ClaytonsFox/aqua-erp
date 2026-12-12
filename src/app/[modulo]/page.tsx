import { podeAcessar } from "@/lib/acesso";
import { notFound, redirect } from "next/navigation";
import { Construction } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";

export const instant = false;

const modules = {
  cadastros: { title: "Cadastros", description: "Clientes e fornecedores da operação." },
  estoque: { title: "Produtos & Estoque", description: "Alevinos, peixe vivo, ração e insumos." },
  vendas: { title: "Vendas", description: "Pedidos, itens e faturamento." },
  financeiro: { title: "Financeiro", description: "Contas a pagar, receber e fluxo de caixa." },
} as const;

export default async function ModuloPage({ params }: PageProps<"/[modulo]">) {
  const { modulo } = await params;
  const moduleInfo = modules[modulo as keyof typeof modules];
  if (!moduleInfo) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (!profile || profile.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, modulo as keyof typeof modules)) redirect("/dashboard");
  return <div className="flex min-h-screen"><Sidebar perfil={profile}/><main className="flex flex-1 items-center justify-center p-6"><section className="max-w-lg rounded-3xl bg-white p-10 text-center shadow-sm"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-100 text-[#087f6a]"><Construction size={27}/></span><h1 className="mt-6 text-3xl font-bold">{moduleInfo.title}</h1><p className="mt-3 leading-7 text-slate-500">{moduleInfo.description}</p><p className="mt-6 rounded-xl bg-emerald-50 p-4 text-sm text-[#087f6a]">A estrutura de banco deste módulo já está pronta. A interface operacional será a próxima entrega.</p></section></main></div>;
}
