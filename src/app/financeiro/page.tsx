import { lerConfiguracoes } from "@/lib/configuracoes";
import Link from "next/link";
import { redirect } from "next/navigation";
import { podeAcessar } from "@/lib/acesso";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/server";
import { cabecalhoEmpresa, lerEmpresa } from "@/lib/empresa";
import { Financeiro, type Title } from "./financeiro";

export const instant = false;

export default async function FinanceiroPage({ searchParams }: { searchParams: Promise<{ baixa?: string; novo?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios")
    .select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "financeiro")) redirect("/dashboard");

  const { baixa, novo } = await searchParams;
  const paymentId = typeof baixa === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(baixa) ? baixa : undefined;
  const [partners, accounts, company, parametros, payment, piloto, centros, classes, formas, adquirentes, categorias] = await Promise.all([
    supabase.from("clientes_fornecedores").select("id,nome_razao_social,tipo,ativo").order("nome_razao_social"),
    supabase.from("contas_financeiras").select("id,nome,ativo").order("nome"),
    lerEmpresa(supabase),
    lerConfiguracoes(supabase),
    paymentId ? supabase.from("financeiro").select("*").eq("id", paymentId).limit(1).overrideTypes<Title[], { merge: false }>() : null,
    supabase.rpc("acesso_app_vendas"),
    supabase.from("centros_custo").select("id,codigo,nome,ativo,classificacao_dre_id").order("nome"),
    supabase.from("classificacoes_dre").select("id,codigo,nome,ativo,grupo").order("nome"),
    supabase.from("formas_pagamento").select("id,codigo,nome,ativo,conta_financeira_id,adquirente_id").order("nome"),
    supabase.from("adquirentes_cartoes").select("id,nome,ativo,conta_financeira_id").order("nome"),
    supabase.from("categorias_financeiras").select("id,codigo,nome,ativo").order("nome"),
  ]);
  const error = partners.error ?? accounts.error ?? centros.error ?? classes.error ?? formas.error ?? adquirentes.error ?? categorias.error;

  return (
    <div className="flex min-h-screen">
      <Sidebar perfil={profile} />
      <main className="min-w-0 flex-1 p-6 lg:p-10">
        {podeAcessar(profile,"estoque") && <Link href="/estoque/compras" className="btn mb-4 mr-2">Nova compra</Link>}
        {piloto.data === true && (process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" || process.env.SUPABASE_SERVICE_ROLE_KEY) &&
          <Link href="/financeiro/pre-vendas" className="btn mb-4">Recebimento de pré-vendas</Link>}
        {error ? <p role="alert">Não foi possível abrir o Financeiro. {error.message}</p>
          : <Financeiro key={paymentId ?? novo ?? "financeiro"} initialTitle={payment?.data?.[0]} newExpense={novo === "despesa"} requestedPayment={Boolean(baixa)}
              catalogos={{ categorias:categorias.data ?? [], centros:centros.data ?? [], classes:classes.data ?? [], formas:formas.data ?? [], adquirentes:adquirentes.data ?? [] }}
              partners={partners.data ?? []} accounts={accounts.data ?? []} company={cabecalhoEmpresa(company.data, parametros)}
              podeConsultarCompra={podeAcessar(profile,"estoque")} podeConsultarVenda={podeAcessar(profile, "vendas")} />}
      </main>
    </div>
  );
}
