import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { DreGerencial } from "./relatorio";

export const instant = false;

export default async function DrePage() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id",user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile,"financeiro")) redirect("/dashboard");
  const { data: centros, error } = await db.from("centros_custo").select("id,codigo,nome").order("codigo");
  return <div className="finance-report-layout flex min-h-screen">
    <div className="print:hidden"><Sidebar perfil={profile} /></div>
    <main className="min-w-0 flex-1 space-y-5 p-6 lg:p-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">DRE gerencial</h1>
        <Link href="/financeiro/relatorios" className="btn print:hidden">Relatórios financeiros</Link>
      </header>
      {error ? <p role="alert">Falha ao carregar os centros de custo.</p>
        : <DreGerencial centros={centros ?? []} />}
    </main>
  </div>;
}
