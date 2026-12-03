import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { Vendas } from "./vendas";
export const instant = false;

export default async function VendasPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso").eq("id", user.id).single();
  if (!profile || profile.status !== "ativo") redirect("/login");
  const { data: clients } = await supabase.from("clientes_fornecedores").select("id,nome_razao_social,tipo").eq("ativo",true).in("tipo",["cliente","ambos"]).order("nome_razao_social");
  const { data: products } = await supabase.from("produtos").select("id,nome,estoque_atual,unidade_medida,preco_venda,ativo").eq("ativo",true).order("nome");
  const { data: sales } = await supabase.from("vendas").select("id,numero,cliente_id,data_venda,status,total,condicao_pagamento,parcelas,permitir_estoque_negativo,observacoes,clientes_fornecedores(nome_razao_social)").order("criado_em",{ascending:false});
  const { data: acquirers, error: acquirerError } = await supabase.from("adquirentes_cartoes")
    .select("id,nome,contas_financeiras!inner(ativo)").eq("ativo", true)
    .eq("contas_financeiras.ativo", true).order("nome");
  return <div className="flex min-h-screen"><Sidebar admin={profile.nivel_acesso === "administrador"}/><main className="min-w-0 flex-1 p-6 lg:p-10"><Vendas clients={clients ?? []} products={products ?? []} initialSales={sales ?? []} acquirers={acquirers ?? []} acquirerError={acquirerError?.message}/></main></div>;
}
