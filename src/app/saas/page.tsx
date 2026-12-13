import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Painel } from "./painel";

export const instant = false;

export default async function SaasPage() {
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE !== "homologacao" || process.env.AQUA_VENDAS_SOMENTE_APP === "1") notFound();
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const gestor = await db.rpc("gestor_saas");
  if (!gestor.error && !gestor.data) notFound();
  const { data, error } = await db.rpc("painel_saas");
  if (error || !data) return <main className="p-8"><p role="alert">Não foi possível consultar o painel SaaS.</p>
    <Link prefetch={false} href="/selecionar-empresa" className="underline">Voltar às empresas</Link></main>;
  return <Painel inicial={data} />;
}
