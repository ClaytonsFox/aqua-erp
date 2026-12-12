import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { sessaoAdministrativa } from "@/lib/seguranca-admin";
import { Adquirentes } from "@/app/financeiro/adquirentes/adquirentes";
import { Catalogos } from "./catalogos";
import { PlanoGerencial } from "./plano-gerencial";

export const instant = false;

export default async function ContabilidadePage() {
  const sessao = await sessaoAdministrativa();
  if (!sessao.autorizado) {
    if (sessao.status === 401) redirect("/login");
    if (sessao.status === 403) redirect("/dashboard");
    return <main className="p-6" role="alert">Não foi possível verificar o acesso à Contabilidade.</main>;
  }
  const db = sessao.supabase;
  const [categorias, centros, classes, formas, adquirentes, contas, plano, mapas, produtos] = await Promise.all([
    db.from("categorias_financeiras").select("id,codigo,nome,ativo,conta_gerencial,compra_estoque").order("nome"),
    db.from("centros_custo").select("id,codigo,nome,ativo,classificacao_dre_id").order("nome"),
    db.from("classificacoes_dre").select("id,codigo,nome,ativo,grupo,conta_gerencial").order("nome"),
    db.from("formas_pagamento").select("id,codigo,nome,ativo,conta_financeira_id,adquirente_id").order("nome"),
    db.from("adquirentes_cartoes").select("*").order("nome"),
    db.from("contas_financeiras").select("id,nome,ativo").order("nome"),
    db.from("plano_contas_gerencial").select("codigo,pai_codigo,nome,analitica").order("codigo"),
    db.from("classificacao_produto_dre").select("categoria,receita,cmv,centro_id"),
    db.from("produtos").select("id,nome,categoria,dre_receita,dre_cmv,dre_centro_id").order("nome"),
  ]);
  const falha = [categorias,centros,classes,formas,adquirentes,contas].some(r=>r.error);

  return <div className="flex min-h-screen">
    <Sidebar perfil={sessao.perfil} />
    <main className="min-w-0 flex-1 space-y-5 p-6 lg:p-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Contabilidade</h1>
        <Link href="/financeiro/conciliacao" className="btn">Contas financeiras</Link>
      </div>
      {falha ? <p role="alert">Não foi possível carregar os cadastros contábeis.</p> : <>
        <Catalogos initial={{ categorias:categorias.data ?? [], centros:centros.data ?? [], classes:classes.data ?? [], formas:formas.data ?? [],
          adquirentes:adquirentes.data ?? [] }} contas={contas.data ?? []} plano={plano.data ?? []} />
        {plano.error || mapas.error || produtos.error ? <p role="alert">Não foi possível carregar o Plano de Contas.</p>
          : <PlanoGerencial initial={plano.data ?? []} centros={(centros.data ?? []).filter(c=>c.ativo)}
              mapas={mapas.data ?? []} produtos={produtos.data ?? []} />}
        <section id="adquirentes" className="space-y-3">
          <h2 className="text-xl font-semibold">Adquirentes</h2>
          <Adquirentes accounts={contas.data ?? []} initialAcquirers={adquirentes.data ?? []} />
        </section>
      </>}
    </main>
  </div>;
}
