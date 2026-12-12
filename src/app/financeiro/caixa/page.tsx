import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { Transferencias } from "./transferencias";

export const instant = false;

export default async function CaixaPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("nivel_acesso,status,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "financeiro")) redirect("/dashboard");

  const { data: accounts, error } = await supabase.from("contas_financeiras").select("id,nome,ativo").order("nome");
  return <div className="flex min-h-screen">
    <Sidebar perfil={profile} />
    <main className="min-w-0 flex-1 p-6 lg:p-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Transferências de caixa</h1>
        <Link href="/financeiro" className="btn">Voltar ao Financeiro</Link>
      </header>
      {error ? <p role="alert">Não foi possível carregar as contas. {error.message}</p> : <Transferencias accounts={accounts ?? []} />}
    </main>
  </div>;
}
