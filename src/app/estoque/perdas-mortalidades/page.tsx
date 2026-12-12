import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { cabecalhoEmpresa, lerEmpresa } from "@/lib/empresa";
import { createClient } from "@/lib/supabase/server";
import { PerdasMortalidades } from "./perdas-mortalidades";

export const instant = false;

export default async function PerdasMortalidadesPage({ searchParams }: { searchParams: Promise<{ novo?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "estoque")) redirect("/dashboard");

  const [{ data: company }, { novo }] = await Promise.all([lerEmpresa(supabase), searchParams]);
  return (
    <div className="finance-report-layout stock-report-layout flex min-h-screen">
      <div className="print:hidden"><Sidebar perfil={profile} /></div>
      <main className="min-w-0 flex-1 p-6 lg:p-10 print:p-0">
        <PerdasMortalidades key={novo === "1" ? "nova" : "lista"} company={cabecalhoEmpresa(company)} novaOcorrencia={novo === "1"} />
      </main>
    </div>
  );
}
