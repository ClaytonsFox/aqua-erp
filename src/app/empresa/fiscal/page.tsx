import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { lerEmpresa } from "@/lib/empresa";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { ConfiguracaoFiscal } from "./configuracao";

export const instant = false;

export default async function FiscalPage() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("usuarios")
    .select("status,nivel_acesso,areas_acesso")
    .eq("id", user.id)
    .single();
  if (profile?.status !== "ativo") redirect("/login");
  if (profile.nivel_acesso !== "administrador") redirect("/dashboard");

  const { data: company, error } = await lerEmpresa(supabase);
  return (
    <div className="flex min-h-screen">
      <div className="hidden bg-[#073b34] lg:block">
        <Sidebar perfil="administrador" />
      </div>
      <main className="min-w-0 flex-1 p-6 lg:p-10">
        <Link className="text-sm text-blue-700" href="/empresa">
          ← Minha empresa
        </Link>
        <h1 className="mt-3 text-3xl font-bold">Xicotti Fiscal 1.0</h1>
        <Link
          href="/empresa/fiscal/intelligence"
          className="mt-3 inline-block rounded-xl bg-teal-900 px-4 py-3 font-semibold text-white"
        >
          XICOTTI Intelligence →
        </Link>
        <Link
          href="/empresa/fiscal/xml"
          className="mt-3 inline-block rounded-xl border border-teal-900 px-4 py-3 font-semibold text-teal-900"
        >
          XML de compras →
        </Link>
        <p className="my-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          Revisão documental. Sem cálculo de impostos, emissão ou impacto financeiro. Campos
          desconhecidos ficam pendentes. Valide as informações com o contador.
        </p>
        {error ? (
          <p role="alert">Não foi possível consultar a empresa.</p>
        ) : !company ? (
          <p>Complete Minha empresa para configurar o perfil fiscal.</p>
        ) : (
          <ConfiguracaoFiscal empresa={company.razao_social ?? "Empresa"} />
        )}
      </main>
    </div>
  );
}
