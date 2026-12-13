import { EmpresasHml } from "./empresas-hml";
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
  const teste = process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao"
    ? await supabase.from("empresas").select("id,codigo,nome,configuracoes_empresa(validade_orcamento_dias,alerta_vencimento_dias)").order("codigo")
    : null;
  return (
    <div className="flex min-h-screen">
      <Sidebar perfil="administrador" />
      <main className="min-w-0 flex-1 p-6 lg:p-10">
        <h1 className="mb-2 text-3xl font-bold">Minha empresa</h1>
        {teste && <>
          {teste.error ? <p role="alert">Falha ao consultar empresas da homologação.</p>
            : <EmpresasHml empresas={teste.data.map(item => ({
              ...item,
              configuracoes_empresa: Array.isArray(item.configuracoes_empresa)
                ? item.configuracoes_empresa[0] ?? null
                : item.configuracoes_empresa,
            }))} />}
          <h2 className="text-lg font-bold">Cadastro da empresa em uso</h2>
        </>}
        <p className="mb-6 text-sm text-slate-600">Dados do emitente usados nos recibos de venda e nos relatórios financeiros.</p>
        {error ? <p role="alert" className="text-red-700">Não foi possível carregar o cadastro. {error.message}</p>
          : <EmpresaForm company={company} />}
      </main>
    </div>
  );
}
