import { EquipeEmpresa } from "./equipe-empresa";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { camposUsuario } from "@/lib/acesso";
import { sessaoAdministrativa } from "@/lib/seguranca-admin";
import { UsuariosForm, type EventoAcesso } from "./usuarios-form";

export const instant = false;

export default async function UsuariosPage() {
  const sessao = await sessaoAdministrativa();
  if (!sessao.autorizado) {
    if (sessao.status === 503) return <p role="alert" className="p-6">Não foi possível verificar seu acesso no banco. Atualize a página para tentar novamente.</p>;
    redirect(sessao.status === 401 ? "/login" : "/dashboard");
  }
  const { supabase, perfil, usuarioId } = sessao;

  const multiempresa = process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao";
  const [usuarios,historico,painel] = await Promise.all([
    supabase.from("usuarios").select(camposUsuario).order("nome"),
    multiempresa ? { data: [], error: null } : supabase.rpc("historico_gestao_usuarios"),
    multiempresa ? supabase.rpc("perfis_da_empresa") : {data:null,error:null},
  ]);
  return <div className="flex min-h-screen">
    <Sidebar perfil={perfil} />
    <main className="min-w-0 flex-1 p-6 lg:p-10">
      <header className="mb-8"><h1 className="text-3xl font-bold">Usuários</h1>
        <p className="mt-2 text-slate-500">{multiempresa ? "Ajuste os perfis da equipe desta empresa dentro das áreas autorizadas de cada conta." : "Cadastre e gerencie os acessos da equipe."}</p></header>
      {usuarios.error || (multiempresa && !painel.data) ? <p role="alert">Não foi possível carregar os usuários.</p>
        : multiempresa ? <EquipeEmpresa painel={painel.data} membros={usuarios.data ?? []} usuario={usuarioId} />
        : <UsuariosForm users={usuarios.data ?? []} currentUserId={usuarioId} historico={(historico.data ?? []) as EventoAcesso[]}
          erroHistorico={!!historico.error} />}
    </main>
  </div>;
}
