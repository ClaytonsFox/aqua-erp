import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { Crm } from "./crm";

export const instant = false;

export default async function CrmPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: perfil } = await supabase.from("usuarios")
    .select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (perfil?.status !== "ativo") redirect("/login");
  if (!podeAcessar(perfil, "vendas")) redirect("/dashboard");

  return <div className="flex min-h-screen"><Sidebar perfil={perfil} />
    <main className="min-w-0 flex-1 p-6 lg:p-10">
      <Crm usuario={user.id} administra={podeAcessar(perfil, "administracao")} />
    </main>
  </div>;
}
