import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { lerEmpresa } from "@/lib/empresa";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { Painel } from "./painel";

export const instant = false;

export default async function IntelligencePage() {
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
      <main className="min-w-0 flex-1 bg-slate-50 p-3 lg:p-7">
        <Link href="/empresa/fiscal" className="text-sm font-semibold text-teal-800">
          ← Xicotti Fiscal
        </Link>
        {error || !company ? (
          <p role="alert">Empresa indisponível</p>
        ) : (
          <Painel
            hoje={new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date())}
          />
        )}
      </main>
    </div>
  );
}
