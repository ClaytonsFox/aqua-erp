import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { lerEmpresa } from "@/lib/empresa";
import { createClient } from "@/lib/supabase/server";
import { EmpresaForm } from "./empresa-form";

export const instant = false;

export default async function EmpresaPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (profile?.status !== "ativo") redirect("/login");
  if (profile.nivel_acesso !== "administrador") redirect("/dashboard");

  const { data: company, error } = await lerEmpresa(supabase);
  return (
    <div className="flex min-h-screen">
      <Sidebar perfil="administrador" />
      <main className="min-w-0 flex-1 p-6 lg:p-10">
        <h1 className="mb-2 text-3xl font-bold">Minha empresa</h1>
        {process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" && <Link className="mb-4 inline-block text-teal-800 underline" href="/configuracoes">Configurar regras, impressão e identidade visual</Link>}
        <p className="mb-6 text-sm text-slate-600">Dados do emitente usados nos recibos de venda e nos relatórios financeiros.</p>
        {error ? <p role="alert" className="text-red-700">Não foi possível carregar o cadastro. {error.message}</p>
          : <EmpresaForm company={company} />}
      </main>
    </div>
  );
}
