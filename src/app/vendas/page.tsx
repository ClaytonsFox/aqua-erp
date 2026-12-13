import { lerConfiguracoes } from "@/lib/configuracoes";
import { redirect } from "next/navigation";
import { podeAcessar } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { cabecalhoEmpresa, lerEmpresa } from "@/lib/empresa";
import { camposFaixas } from "@/lib/precos-progressivos";
import { Vendas } from "./vendas";
export const instant = false;

export default async function VendasPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (!profile || profile.status !== "ativo") redirect("/login");
  if (!podeAcessar(profile, "vendas")) redirect("/dashboard");
  const { data: clients } = await supabase.from("clientes_fornecedores").select("id,nome_razao_social,tipo").eq("ativo",true).in("tipo",["cliente","ambos"]).order("nome_razao_social");
  const camposProdutos = "id,nome,estoque_atual,unidade_medida,preco_venda,ativo";
  const consulta = await supabase.from("produtos").select(`${camposProdutos},${camposFaixas}`).eq("ativo", true).order("nome");
  const catalogo = consulta.error?.code === "PGRST200"
    ? await supabase.from("produtos").select(camposProdutos).eq("ativo", true).order("nome") : null;
  const products = catalogo ? catalogo.data?.map(produto => ({ ...produto, produto_faixas_preco: [] })) : consulta.data;
  const productsError = catalogo ? catalogo.error : consulta.error;
  const { data: sales } = await supabase.from("vendas").select("id,numero,cliente_id,data_venda,status,total,condicao_pagamento,parcelas,adquirente_id,permitir_estoque_negativo,observacoes,clientes_fornecedores(nome_razao_social)").order("criado_em",{ascending:false});
  const idsCartao = (sales ?? []).filter(v=>v.adquirente_id).map(v=>v.id);
  const { data: pagosCartao } = idsCartao.length
    ? await supabase.rpc("pagamentos_cartao_das_vendas",{p_vendas:idsCartao}) : { data:[] };
  const { data: acquirers, error: acquirerError } = await supabase.rpc("adquirentes_para_venda");
  const [{ data: company }, parametros] = await Promise.all([lerEmpresa(supabase), lerConfiguracoes(supabase)]);
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" && !parametros) {
    return <div className="flex min-h-screen"><Sidebar perfil={profile}/><p role="alert" className="p-6">Não foi possível consultar as regras de venda. Atualize a página.</p></div>;
  }
  return <div className="flex min-h-screen"><Sidebar perfil={profile}/><main className="min-w-0 flex-1 p-6 lg:p-10"><Vendas clients={clients ?? []} products={products ?? []} productsError={productsError?.message} podeAjustarPreco={podeAcessar(profile, "administracao")} initialSales={sales ?? []} pagosCartao={pagosCartao ?? []} acquirers={acquirers ?? []} acquirerError={acquirerError?.message} diasValidade={parametros?.validade_orcamento_dias} autorizaNegativo={parametros?.autorizar_negativo} limiteDesconto={parametros?.desconto_maximo} company={cabecalhoEmpresa(company, parametros)}/></main></div>;
}
