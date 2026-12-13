import { notFound, redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { sessaoAdministrativa } from "@/lib/seguranca-admin";
import { Central } from "./central";

export const instant = false;

export default async function AuditoriaPage() {
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE !== "homologacao") notFound();
  const sessao = await sessaoAdministrativa();
  if (!sessao.autorizado) {
    if (sessao.status === 503) return <p role="alert">Não foi possível verificar o acesso.</p>;
    redirect(sessao.status === 401 ? "/login" : "/dashboard");
  }
  const {data,error} = await sessao.supabase.rpc("central_auditoria");
  return <div className="flex min-h-screen">
    <Sidebar perfil={sessao.perfil} />
    <main className="min-w-0 flex-1 p-6 lg:p-10">
      <h1 className="text-3xl font-bold">Central de Auditoria</h1>
      <p className="mb-6 mt-2 text-sm text-slate-600">Operações concluídas na empresa ativa · Horário de Brasília</p>
      {error || !data ? <p role="alert">Não foi possível consultar o histórico. Atualize a página.</p>
        : <Central inicial={data} />}
    </main>
  </div>;
}
