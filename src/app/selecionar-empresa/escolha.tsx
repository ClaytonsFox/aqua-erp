"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, ChevronRight, Fish } from "lucide-react";
import { perfis, type Perfil } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/client";

type Empresa = { id: string; codigo: string; nome: string; perfil: Perfil; selecionada: boolean };

export function EscolhaEmpresa({ empresas, mobile, falha, gestor }: { gestor: boolean; empresas: Empresa[]; mobile: boolean; falha: boolean }) {
  const [ocupado, aguardar] = useState(false);
  const [erro, avisar] = useState("");
  const ativa = empresas.some(e => e.selecionada);

  async function entrar(id?: string) {
    aguardar(true);
    avisar("");
    try {
      const db = createClient();
      if (!id) {
        const encerramento = await db.rpc("encerrar_empresa");
        if (encerramento.error) throw encerramento.error;
        const { error } = await db.auth.signOut({ scope: "local" });
        if (error) throw error;
        window.location.replace(mobile ? "/login?destino=venda-mobile" : "/login");
        return;
      }
      const { data, error } = await db.rpc("selecionar_empresa", { p_empresa: id });
      if (error || data !== id) throw error;
      window.location.replace(mobile ? "/venda-mobile" : "/dashboard");
    } catch {
      avisar("Não foi possível concluir. Atualize a página e confira seu acesso.");
      aguardar(false);
    }
  }

  return <main className="grid min-h-[92vh] place-items-center bg-[#073b34] px-4 py-8">
    <section className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-xl sm:p-9">
      <div className="mb-7 flex items-center gap-2 text-xl font-bold text-teal-800"><Fish />AquaERP{mobile && " Vendas"}</div>
      <h1 className="text-2xl font-bold">{ativa ? "Empresa em uso" : "Escolha sua empresa"}</h1>
      <p className="mt-2 text-sm text-slate-600">{ativa ? "Para trocar de empresa, saia e entre novamente neste navegador." : "Esta escolha vale para todas as abas desta sessão."}</p>
      <div className="my-6 grid gap-3">
        {falha ? <p role="alert">Não foi possível consultar seus vínculos. Atualize a página.</p> :
          !empresas.length ? <p role="alert">Esta sessão não tem um vínculo ativo. Entre novamente ou procure o administrador.</p> :
          empresas.map(e => <button className="flex items-center gap-3 rounded-xl border border-teal-200 p-4 text-left hover:bg-teal-50 disabled:opacity-60"
            key={e.id} disabled={ocupado} onClick={() => entrar(e.id)}>
            <Building2 className="shrink-0 text-teal-700" />
            <span className="min-w-0 flex-1 break-words"><strong>{e.nome}</strong>
              <span className="block text-sm text-slate-600">{e.codigo} · {perfis[e.perfil]?.nome}</span>
            </span><ChevronRight className="shrink-0 text-teal-700" />
          </button>)}
      </div>
      {erro && <p role="alert" className="mb-3 text-red-700">{erro}</p>}
      {gestor && <Link prefetch={false} className="mb-5 block rounded-xl bg-teal-800 p-3 text-center font-semibold text-white" href="/saas">Administração SaaS</Link>}
      <button disabled={ocupado} onClick={() => entrar()} className="font-semibold text-teal-800 underline">Sair desta sessão</button>
    </section>
  </main>;
}
