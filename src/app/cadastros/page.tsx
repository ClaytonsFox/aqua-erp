import Link from "next/link";
import { NovoProduto } from "../estoque/produtos-estoque";
import { camposFaixas } from "@/lib/precos-progressivos";
import { redirect } from "next/navigation";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { CadastroClientesFornecedores } from "./cadastro-clientes-fornecedores";
export const instant = false;

export default async function CadastrosPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (!profile || profile.status !== "ativo") redirect("/login");
  const comercial = podeAcessar(profile,"cadastros");
  const estoque = podeAcessar(profile,"estoque");
  if (!comercial && !estoque) redirect("/dashboard");
  const [partners,faixas] = await Promise.all([
    comercial ? supabase.from("clientes_fornecedores").select("*").order("nome_razao_social") : null,
    estoque ? supabase.from("produtos").select("id,"+camposFaixas).limit(1) : null,
  ]);
  return <div className="flex min-h-screen">
    <Sidebar perfil={profile}/>
    <main className="min-w-0 flex-1 p-6 lg:p-10">
      {estoque && <section className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-xl font-bold">Produtos</h2>
          <Link href="/estoque" className="text-sm font-semibold text-teal-700">Consultar e editar produtos →</Link>
        </div>
        <div>{faixas?.error && faixas.error.code!=="PGRST200"
          ? <p role="alert">Não foi possível consultar as faixas de preço.</p>
          : <NovoProduto faixasDisponiveis={faixas?.error?.code!=="PGRST200"}/>}</div>
      </section>}
      {comercial && <CadastroClientesFornecedores initialPartners={partners?.data ?? []}/>}
    </main>
  </div>;
}
