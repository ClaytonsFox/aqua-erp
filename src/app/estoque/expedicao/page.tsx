import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { podeAcessar } from "@/lib/acesso";
import { PreVendas } from "@/app/venda-mobile/pre-vendas";

export const instant = false;

export default async function ExpedicaoPage() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data: perfil } = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (perfil?.status !== "ativo" || !podeAcessar(perfil, "estoque")) redirect("/dashboard");
  const { data: autorizado } = await db.rpc("acesso_app_vendas");
  if (autorizado !== true) redirect("/estoque");
  return <PreVendas userId={user.id} operacao administrador={podeAcessar(perfil, "administracao")} />;
}
