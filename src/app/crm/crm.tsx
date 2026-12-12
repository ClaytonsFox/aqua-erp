"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { camposFaixas } from "@/lib/precos-progressivos";
import { hojeFinanceiro } from "@/lib/financeiro";
import { FichaProdutor } from "./ficha-produtor";
import { Kanban } from "./kanban";
import { PosVenda } from "./pos-venda";
import { Propostas } from "./propostas";
import { brl, painel } from "./formularios";
import type { Chamado, Ciclo, Cliente, Contato, Etapa, Evento, Funil, Interacao, Lead, Mutacao, Negocio,
  Produto, Proposta, Propriedade, Tanque, Tarefa, Usuario, Venda } from "./tipos";

async function carregarCrm() {
  const db=createClient();
  const [leads,propriedades,tanques,contatos,interacoes,funis,etapas,negocios,propostas,tarefas,ciclos,tickets,
    eventosPedido,clientes,produtos,vendas,adquirentes,usuarios] = await Promise.all([
    db.from("crm_leads").select("*").order("nome").overrideTypes<Lead[],{merge:false}>(),
    db.from("crm_propriedades").select("*").order("nome").overrideTypes<Propriedade[],{merge:false}>(),
    db.from("crm_tanques").select("*").order("nome").overrideTypes<Tanque[],{merge:false}>(),
    db.from("crm_contatos").select("*").order("nome").overrideTypes<Contato[],{merge:false}>(),
    db.from("crm_interacoes").select("*").order("ocorrida_em",{ascending:false}).overrideTypes<Interacao[],{merge:false}>(),
    db.from("crm_funis").select("*").order("nome").overrideTypes<Funil[],{merge:false}>(),
    db.from("crm_etapas").select("*").order("ordem").overrideTypes<Etapa[],{merge:false}>(),
    db.from("crm_oportunidades").select("*").order("criado_em",{ascending:false}).overrideTypes<Negocio[],{merge:false}>(),
    db.from("crm_propostas").select("*,crm_proposta_itens(*)").order("criado_em",{ascending:false}).overrideTypes<Proposta[],{merge:false}>(),
    db.from("crm_tarefas").select("*").order("concluida").order("vence_em").overrideTypes<Tarefa[],{merge:false}>(),
    db.from("crm_pos_venda_ciclos").select("*").order("iniciado_em",{ascending:false}).overrideTypes<Ciclo[],{merge:false}>(),
    db.from("crm_chamados").select("*").order("criado_em",{ascending:false}).overrideTypes<Chamado[],{merge:false}>(),
    db.from("crm_eventos_pedido").select("*").order("ocorrido_em",{ascending:false}).overrideTypes<Evento[],{merge:false}>(),
    db.from("clientes_fornecedores").select("id,nome_razao_social").eq("ativo",true).in("tipo",["cliente","ambos"])
      .order("nome_razao_social").overrideTypes<Cliente[],{merge:false}>(),
    db.from("produtos").select(`id,nome,unidade_medida,preco_venda,${camposFaixas}`).eq("ativo",true)
      .order("nome").overrideTypes<Produto[],{merge:false}>(),
    db.from("vendas").select("id,cliente_id,numero,data_venda,total,itens_venda(produtos(categoria))")
      .eq("status","pedido_confirmado").order("numero",{ascending:false}).overrideTypes<Venda[],{merge:false}>(),
    db.rpc("adquirentes_para_venda"),
    db.rpc("crm_responsaveis"),
  ]);
  const erro=[leads,propriedades,tanques,contatos,interacoes,funis,etapas,negocios,propostas,tarefas,ciclos,tickets,
    eventosPedido,clientes,produtos,vendas,adquirentes,usuarios].find(r=>r.error)?.error;
  if (erro) throw new Error(erro.code==="PGRST205" ? "O CRM aguarda a aplicação da migração neste banco." : erro.message);
  return {
    leads:leads.data??[],propriedades:propriedades.data??[],tanques:tanques.data??[],contatos:contatos.data??[],
    interacoes:interacoes.data??[],funis:funis.data??[],etapas:etapas.data??[],negocios:negocios.data??[],
    propostas:propostas.data??[],tarefas:tarefas.data??[],ciclos:ciclos.data??[],tickets:tickets.data??[],
    eventosPedido:eventosPedido.data??[],clientes:clientes.data??[],produtos:produtos.data??[],
    vendas:vendas.data??[],adquirentes:(adquirentes.data??[]) as {id:string;nome:string}[],usuarios:(usuarios.data??[]) as Usuario[],
  };
}

type DadosCrm = Awaited<ReturnType<typeof carregarCrm>>;
const telas = { inicio:"Visão geral", produtor:"Ficha do produtor", funil:"Funil de vendas", propostas:"Propostas", pos:"Pós-venda" } as const;
const mensagemErro = (erro: unknown) => erro instanceof Error ? erro.message : "Não foi possível concluir a operação.";

export function Crm({ usuario, administra }: { usuario:string; administra:boolean }) {
  const [dados,setDados]=useState<DadosCrm>();
  const [tela,setTela]=useState<keyof typeof telas>("inicio");
  const [leadId,setLeadId]=useState("");
  const [ocupado,setOcupado]=useState(false);
  const [mensagem,setMensagem]=useState("");
  const [erro,setErro]=useState("");

  useEffect(()=>{
    let ativo=true;
    void carregarCrm().then(resultado=>{if(ativo) setDados(resultado);})
      .catch(falha=>{if(ativo) setErro(mensagemErro(falha));});
    return ()=>{ativo=false;};
  },[]);

  const executar:Mutacao=async(executarOperacao,sucesso="Registro salvo.")=>{
    if(ocupado) return false;
    setOcupado(true);setErro("");setMensagem("");
    try {
      const resultado=await executarOperacao();
      if(resultado.error) throw new Error(resultado.error.message);
      setMensagem(sucesso);
      try {setDados(await carregarCrm());}
      catch(falha) {setErro(`O registro foi salvo. Falha ao atualizar a tela: ${mensagemErro(falha)}`);}
      return true;
    } catch(falha) {setErro(mensagemErro(falha));return false;}
    finally {setOcupado(false);}
  };

  return <div className="space-y-5">
    <header><h1 className="text-3xl font-bold">CRM e Pós-Venda</h1></header>
    {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
    {mensagem && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{mensagem}</p>}
    {!dados && !erro && <p role="status">Carregando CRM…</p>}
    {dados && <>
      <nav className="flex flex-wrap gap-2" aria-label="Seções do CRM">
        {(Object.keys(telas) as (keyof typeof telas)[]).map(t=><button key={t} className="btn" type="button"
          aria-pressed={tela===t} onClick={()=>{setTela(t);setMensagem("");setErro("");}}>{telas[t]}</button>)}
      </nav>
      {tela==="inicio" && <VisaoGeral dados={dados} abrirFicha={id=>{setLeadId(id);setTela("produtor");}} />}
      {tela==="produtor" && <>
        <label className="block max-w-md text-sm font-medium">Lead ou cliente
          <select className="input mt-1" value={leadId} onChange={e=>setLeadId(e.target.value)}>
            <option value="">Cadastrar novo</option>
            {dados.leads.map(l=><option key={l.id} value={l.id}>{l.nome}</option>)}
          </select>
        </label>
        <FichaProdutor {...dados} lead={dados.leads.find(l=>l.id===leadId)} usuario={usuario} ocupado={ocupado} executar={executar} />
      </>}
      {tela==="funil" && <Kanban {...dados} ocupado={ocupado} administra={administra} executar={executar} />}
      {tela==="propostas" && <Propostas {...dados} ocupado={ocupado} executar={executar} />}
      {tela==="pos" && <PosVenda {...dados} usuario={usuario} ocupado={ocupado} executar={executar} />}
    </>}
  </div>;
}

function VisaoGeral({ dados, abrirFicha }: { dados:DadosCrm; abrirFicha:(id:string)=>void }) {
  const hoje=hojeFinanceiro();
  const pendentes=dados.tarefas.filter(t=>!t.concluida);
  let previsao=0;
  let abertas=0;
  for(const negocio of dados.negocios) {
    const etapa=dados.etapas.find(e=>e.id===negocio.etapa_id);
    if(etapa?.tipo!=="aberta") continue;
    previsao+=negocio.valor_estimado*etapa.probabilidade/100;
    abertas++;
  }
  return <>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ["Leads e clientes",dados.leads.length],["Oportunidades abertas",abertas],
        ["Previsão ponderada",brl.format(previsao)],["Tarefas vencidas",pendentes.filter(t=>t.vence_em<hoje).length],
      ].map(([nome,valor])=><section className={painel} key={nome}><h2 className="text-sm text-slate-600">{nome}</h2>
        <p className="text-2xl font-bold">{valor}</p></section>)}
    </div>
    <section className={painel}>
      <h2 className="font-bold">Indicadores por produtor</h2>
      {!dados.leads.length && <p className="text-sm text-slate-500">Cadastre um lead ou vincule um cliente para acompanhar as compras.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {dados.leads.map(l=>{
          const compras=dados.vendas.filter(v=>v.cliente_id===l.cliente_id && l.cliente_id!==null);
          const categoriasCompradas=new Set(compras.flatMap(v=>v.itens_venda.map(i=>i.produtos?.categoria)));
          const notas=dados.ciclos.filter(c=>c.lead_id===l.id && c.nps!==null).map(c=>c.nps ?? 0);
          const nps=notas.length ? Math.round((notas.filter(n=>n>=9).length-notas.filter(n=>n<=6).length)*100/notas.length) : null;
          return <article key={l.id} className="space-y-2 rounded-xl border border-slate-200 p-4 text-sm">
            <h3 className="font-bold">{l.nome}</h3>
            <p>{compras.length} pedido(s) confirmado(s) · {brl.format(compras.reduce((s,v)=>s+v.total,0))}</p>
            {compras.length>0 && <p>{compras.length>1 ? `${compras.length-1} recompra(s) após a primeira compra` : "Primeira compra"}</p>}
            {categoriasCompradas.has("alevinos") && !categoriasCompradas.has("racao") && <p className="text-teal-800">Comprou alevinos e ainda não comprou ração.</p>}
            {nps!==null && <p>NPS {nps} · {notas.length} resposta(s)</p>}
            <button className="btn btn-compact" onClick={()=>abrirFicha(l.id)}>Abrir ficha</button>
          </article>;
        })}
      </div>
    </section>
  </>;
}
