import Link from "next/link";
import { redirect } from "next/navigation";
import { podeAcessar } from "@/lib/acesso";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/server";
import { Adquirentes } from "./adquirentes";

export const instant = false;

export default async function AdquirentesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("usuarios")
    .select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "financeiro")) redirect("/dashboard");

  const [accounts, acquirers] = await Promise.all([
    supabase.from("contas_financeiras").select("id,nome,ativo").order("nome"),
    supabase.from("adquirentes_cartoes").select("*").order("nome"),
  ]);
  const error = accounts.error ?? acquirers.error;

  return (
    <div className="flex min-h-screen">
      <Sidebar perfil={profile} />
      <main className="min-w-0 flex-1 p-6 lg:p-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold">Adquirentes de cartão</h1>
          <Link href="/financeiro/conciliacao" className="btn">
            Contas financeiras
          </Link>
        </div>
        {error ? <p role="alert">Não foi possível carregar os cadastros. {error.message}</p>
          : <Adquirentes accounts={accounts.data ?? []} initialAcquirers={acquirers.data ?? []} podeEditar={podeAcessar(profile, "administracao")} />}
      </main>
    </div>
  );
}
