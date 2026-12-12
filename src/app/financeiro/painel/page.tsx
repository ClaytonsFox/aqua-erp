import { redirect } from "next/navigation";
import { podeAcessar } from "@/lib/acesso";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/server";
import { Resumo } from "./resumo";

export const instant = false;

export default async function PainelPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios")
    .select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "financeiro")) redirect("/dashboard");

  const {data,error}=await supabase.rpc("painel_financeiro")
  return <div className="flex min-h-screen">
    <Sidebar perfil={profile}/>
    <main className="min-w-0 flex-1 p-5 lg:p-10">
      {error || !data ? <p role="alert">Não foi possível carregar o painel financeiro. {error?.message}</p> : <Resumo dados={data}/>}
    </main>
  </div>
}
