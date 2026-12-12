import { lerEmpresa } from "@/lib/empresa";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { podeAcessar } from "@/lib/acesso";
import { dashboardMetrics, periods } from "@/lib/dashboard";
import { createClient } from "@/lib/supabase/server";
import type { DashboardRole } from "@/types/dashboard";
import { Dashboard } from "@/views/Dashboard";

export const instant = false;

export default async function DashboardPage({ searchParams }: {
  searchParams: Promise<{ periodo?: string }>;
}) {
  await connection();
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await db.from("usuarios").select("nome,status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");

  const roles: DashboardRole[] = [];
  const actions: { href: string; label: string }[] = [];
  if (podeAcessar(profile, "administracao")) roles.push("gerencia");
  if (podeAcessar(profile, "financeiro")) {
    roles.push("financeiro");
    actions.push({ href: "/financeiro?novo=despesa", label: "Nova despesa" });
  }
  if (podeAcessar(profile, "vendas")) {
    roles.push("vendas");
    actions.push({ href: "/vendas", label: "Nova venda ou orçamento" });
  }
  if (podeAcessar(profile, "estoque")) actions.push({ href: "/estoque/perdas-mortalidades?novo=1", label: "Registrar mortalidade ou perda" });

  const requested = (await searchParams).periodo;
  const period = periods.find(value => value === requested) ?? "mes";
  const now = new Date();
  const today = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "America/Sao_Paulo" }).format(now);
  const [{ data, errors }, { data: empresa }] = await Promise.all([dashboardMetrics(db, roles, period, now), lerEmpresa(db)]);

  return <div className="flex min-h-screen flex-col xl:flex-row">
    <div className="hidden xl:block"><Sidebar perfil={profile} /></div>
    <details className="bg-[#073b34] text-white xl:hidden">
      <summary className="cursor-pointer px-4 py-3 font-medium">Menu AquaERP</summary>
      <Sidebar perfil={profile} compact />
    </details>
    <Dashboard userId={user.id} name={profile.nome} today={today} empresa={empresa?.nome_fantasia?.trim() || empresa?.razao_social?.trim() || "AquaERP"} roles={roles} period={period} data={data} errors={errors} actions={actions} />
  </div>;
}
