import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { podeAcessar } from "@/lib/acesso";
import { FilaFinanceira } from "./fila";

export const instant = false;

export default async function FinanceiroPreVendasPage() {
  await connection();
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data: perfil } = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (perfil?.status !== "ativo" || !podeAcessar(perfil, "financeiro")) redirect("/dashboard");
  const { data: autorizado } = await db.rpc("acesso_app_vendas");
  if (autorizado !== true) redirect("/financeiro");

  return <main className="mx-auto grid max-w-3xl gap-4 p-4 sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Financeiro · Recebimento de pré-vendas</h1>
      <Link className="btn" href="/financeiro">Voltar ao Financeiro</Link>
    </header>
    {process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" || process.env.SUPABASE_SERVICE_ROLE_KEY
      ? <FilaFinanceira operador={user.id} />
      : <p>O recebimento de pré-vendas está disponível no Financeiro do computador do ERP.</p>}
  </main>;
}
