import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { podeAcessar } from "@/lib/acesso";
import { VendasMobile } from "./vendas-mobile";

export const instant = false;

export default async function VendaMobilePage() {
  await connection();
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE !== "homologacao" && process.env.AQUA_PRE_VENDAS_PILOTO !== "1") notFound();
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?destino=venda-mobile");
  const { data: perfil } = await db.from("usuarios").select("nome,status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (perfil?.status !== "ativo") redirect("/login?destino=venda-mobile");
  const { data: autorizado, error } = await db.rpc("acesso_app_vendas");
  if (error || autorizado !== true || !podeAcessar(perfil, "vendas")) {
    return <main className="mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-bold">AquaERP Vendas</h1>
      <p className="mt-2">Esta conta ainda não está habilitada para o piloto de vendas.</p>
    </main>;
  }
  return <VendasMobile usuario={user.id} nome={perfil.nome.trim().split(/\s+/)[0] || "vendedor"}
    podeDescontar={podeAcessar(perfil, "administracao")} />;
}
