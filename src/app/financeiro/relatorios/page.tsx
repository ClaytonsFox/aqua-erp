import { redirect } from "next/navigation";
import { podeAcessar } from "@/lib/acesso";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/server";
import { cabecalhoEmpresa, lerEmpresa } from "@/lib/empresa";
import { Relatorios } from "./relatorios";

export const instant = false;

export default async function RelatoriosPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios")
    .select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "financeiro")) redirect("/dashboard");

  const [{ data: accounts, error }, { data: company }] = await Promise.all([
    supabase.from("contas_financeiras").select("id,nome").order("nome"),
    lerEmpresa(supabase),
  ]);
  return (
    <div className="finance-report-layout flex min-h-screen">
      <div className="print:hidden"><Sidebar perfil={profile} /></div>
      <main className="min-w-0 flex-1 p-6 lg:p-10 print:p-0">
        {error ? <p role="alert">Não foi possível carregar as contas. {error.message}</p>
          : <Relatorios accounts={accounts ?? []} company={cabecalhoEmpresa(company)} />}
      </main>
    </div>
  );
}
