import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { HistoricoCompras, type FiltrosCompra } from "../../compras/historico";

export const instant=false;

export default async function RelatorioCompras({searchParams}:{searchParams:Promise<FiltrosCompra>}) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const {data:perfil} = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id",user.id).single();
  if (perfil?.status !== "ativo") redirect("/login");
  if (!podeAcessar(perfil,"financeiro") || !podeAcessar(perfil,"estoque")) redirect("/dashboard");
  return <div className="finance-report-layout flex min-h-screen">
    <div className="print:hidden"><Sidebar perfil={perfil}/></div>
    <main className="min-w-0 flex-1 p-6 lg:p-10 print:p-0">
      <Link className="text-teal-700 print:hidden" href="/relatorios">← Relatórios</Link>
      <h1 className="mt-3 text-3xl font-bold">Relatório de compras</h1>
      <HistoricoCompras filtros={await searchParams} relatorio/>
    </main>
  </div>;
}
