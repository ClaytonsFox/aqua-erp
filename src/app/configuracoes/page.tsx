import { Impressoras } from "./impressoras";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/server";
import { lerConfiguracoes } from "@/lib/configuracoes";
import { Preferencias } from "./preferencias";

export const instant = false;

export default async function ConfiguracoesPage() {
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE !== "homologacao") notFound();
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data: perfil } = await db.from("usuarios").select("status,nivel_acesso").eq("id", user.id).single();
  if (perfil?.status !== "ativo" || perfil.nivel_acesso !== "administrador") redirect("/dashboard");
  const [regras, { data: empresa }] = await Promise.all([
    lerConfiguracoes(db), db.from("empresas").select("id,codigo,nome").single(),
  ]);

  return <div className="flex min-h-screen">
    <Sidebar perfil={perfil} />
    <main className="min-w-0 flex-1 p-5 lg:p-9">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-3xl font-bold">Configurações</h1>
        {empresa && regras && regras.empresa_id === empresa.id ? <>
          <p className="mt-2 text-sm font-medium text-teal-800">{empresa.codigo} · {empresa.nome}</p>
          <p className="my-3 text-sm text-slate-600">As alterações valem somente para esta empresa. Reabra as telas em uso após salvar.</p>
          <nav aria-label="Cadastros e acessos" className="mb-5 flex flex-wrap gap-2">
            <Link className="btn" href="/empresa">Dados da empresa</Link>
            <Link className="btn" href="/financeiro/adquirentes">Cartões e taxas</Link>
            <Link className="btn" href="/cadastros">Cadastros</Link>
            <Link className="btn" href="/usuarios">Usuários</Link>
            <Link className="btn" href="/seguranca">Segurança e backups</Link>
          </nav>
          {empresa.codigo==="EMP-000001" && <Impressoras key={empresa.id} empresa={empresa.id} />}
          <Preferencias inicial={regras} nome={empresa.nome} />
        </> : <p role="alert">Não foi possível identificar os parâmetros da empresa. Atualize a página.</p>}
      </div>
    </main>
  </div>;
}
