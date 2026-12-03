import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/server";
import { Conciliacao } from "./conciliacao";

export const instant = false;

export default async function ConciliacaoPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("usuarios")
    .select("status,nivel_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");

  const { data: accounts, error } = await supabase.from("contas_financeiras")
    .select("id,nome,banco").eq("ativo", true).order("nome");

  return (
    <div className="flex min-h-screen">
      <Sidebar admin={profile.nivel_acesso === "administrador"} />
      <main className="min-w-0 flex-1 p-6 lg:p-10">
        <h1 className="mb-6 text-3xl font-bold">Conciliação Bancária</h1>
        {error ? <p role="alert">Não foi possível carregar as contas financeiras. {error.message}</p>
          : <Conciliacao initialAccounts={accounts ?? []} />}
      </main>
    </div>
  );
}
