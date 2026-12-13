import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { EscolhaEmpresa } from "./escolha";

export const instant = false;

export default async function SelecionarEmpresa({ searchParams }: PageProps<"/selecionar-empresa">) {
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE !== "homologacao") redirect("/");
  const mobile = (await searchParams).destino === "venda-mobile" || process.env.AQUA_VENDAS_SOMENTE_APP === "1";
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect(mobile ? "/login?destino=venda-mobile" : "/login");
  const { data, error } = await db.rpc("empresas_da_sessao");
  const gestor = !mobile && (await db.rpc("gestor_saas")).data === true;
  return <EscolhaEmpresa gestor={gestor} empresas={data ?? []} falha={!!error} mobile={mobile} />;
}
