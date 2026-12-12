import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cotarProduto, lerQuantidade, totalEmCentavos } from "@/lib/precos-progressivos";
import { condicoesPagamento, rotuloPagamento } from "@/lib/vendas";
import { Campo, Formulario, Selecao, brl, dia, numero, opcional, painel, texto, type Dados } from "./formularios";
import type { Lead, Mutacao, Negocio, Produto, Proposta, Propriedade, Venda } from "./tipos";

type Linha = { id: string; produto: string; quantidade: string; especificacao: string };
const novaLinha = (): Linha => ({ id:crypto.randomUUID(),produto:"",quantidade:"1",especificacao:"" });

export function Propostas({ negocios, leads, propriedades, produtos, propostas, vendas, adquirentes, executar, ocupado }: {
  negocios: Negocio[]; leads: Lead[]; propriedades: Propriedade[]; produtos: Produto[]; propostas: Proposta[];
  vendas: Venda[]; adquirentes: {id:string;nome:string}[]; executar: Mutacao; ocupado: boolean;
}) {
  const [negocioId,setNegocioId] = useState("");
  const [linhas,setLinhas] = useState<Linha[]>([{id:"inicial",produto:"",quantidade:"1",especificacao:""}]);
  const db=createClient();
  const negocio=negocios.find(n=>n.id===negocioId);
  const produtor=leads.find(l=>l.id===negocio?.lead_id);
  const linhasValidas = linhas.every(l=>l.produto && lerQuantidade(l.quantidade)!==null)
    && new Set(linhas.map(l=>l.produto)).size===linhas.length;

  function alterar(id:string, campos:Partial<Linha>) {
    setLinhas(items=>items.map(item=>item.id===id?{...item,...campos}:item));
  }
  async function salvar(dados: Dados) {
    const ok=await executar(()=>db.rpc("crm_salvar_proposta",{
      p_oportunidade:negocioId,p_propriedade:opcional(dados,"propriedade"),p_validade:opcional(dados,"validade"),
      p_pagamento:texto(dados,"pagamento"),p_parcelas:numero(dados,"parcelas"),p_adquirente:opcional(dados,"adquirente"),
      p_frete:texto(dados,"frete"),p_frete_produto:opcional(dados,"freteProduto"),p_observacoes:opcional(dados,"observacoes"),
      p_itens:linhas.map(l=>({produto_id:l.produto,quantidade:lerQuantidade(l.quantidade),especificacao:l.especificacao.trim()||null})),
    }));
    if(ok) {setLinhas([novaLinha()]);setNegocioId("");}
    return ok;
  }
  async function converter(id:string) {
    await executar(async()=>{
      const resposta=await fetch(`/api/crm/propostas/${id}/converter-pedido`,{method:"POST"});
      if(resposta.ok) return {error:null};
      const corpo=await resposta.json();
      return {error:{message:corpo.erro ?? "Falha ao converter proposta."}};
    },"Pedido confirmado no AquaERP.");
  }

  return <div className="space-y-4">
    <Formulario titulo="Nova proposta comercial" ocupado={ocupado} acao="Salvar proposta"
      onSubmit={dados=>linhasValidas && produtor?.cliente_id
        ? salvar(dados) : executar(async()=>({error:{message:"Vincule um cliente ativo e inclua produtos distintos com quantidades válidas."}}))}>
      <label className="block text-sm font-medium">Oportunidade
        <select required value={negocioId} onChange={e=>setNegocioId(e.target.value)} className="input mt-1">
          <option value="">Selecione</option>
          {negocios.map(n=><option key={n.id} value={n.id}>{n.titulo}</option>)}
        </select>
      </label>
      <Selecao key={negocioId} nome="propriedade" rotulo="Propriedade para entrega" obrigatorio={false}>
        {propriedades.filter(p=>p.lead_id===produtor?.id).map(p=><option key={p.id} value={p.id}>{p.nome}</option>)}
      </Selecao>
      <Campo nome="validade" rotulo="Validade" tipo="date" />
      <Selecao nome="pagamento" rotulo="Condição de pagamento" valor="a_vista">
        {condicoesPagamento.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}
      </Selecao>
      <Campo nome="parcelas" rotulo="Parcelas" tipo="number" minimo="1" maximo="12" valor={1} obrigatorio />
      <Selecao nome="adquirente" rotulo="Adquirente do cartão" obrigatorio={false}>
        {adquirentes.map(a=><option key={a.id} value={a.id}>{a.nome}</option>)}
      </Selecao>
      <Selecao nome="frete" rotulo="Modalidade de frete" valor="fob"><option value="fob">FOB</option><option value="cif">CIF</option></Selecao>
      <Selecao nome="freteProduto" rotulo="Item que representa o frete CIF" obrigatorio={false}>
        {produtos.filter(p=>linhas.some(l=>l.produto===p.id)).map(p=><option key={p.id} value={p.id}>{p.nome}</option>)}
      </Selecao>
      <Campo nome="observacoes" rotulo="Observações" />
      <div className="space-y-3 sm:col-span-2">
        {linhas.map((l,indice)=>{
          const produto=produtos.find(p=>p.id===l.produto);
          const quantidade=lerQuantidade(l.quantidade);
          const preco=produto && quantidade!==null?cotarProduto(produto,quantidade).preco:null;
          return <div key={l.id} className="grid items-end gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_2fr_auto]">
            <label className="text-sm">Produto {indice+1}
              <select required value={l.produto} onChange={e=>alterar(l.id,{produto:e.target.value})} className="input mt-1">
                <option value="">Selecione</option>
                {produtos.filter(p=>p.id===l.produto || !linhas.some(outro=>outro.produto===p.id)).map(p=>
                  <option key={p.id} value={p.id}>{p.nome} · {p.unidade_medida}</option>)}
              </select>
            </label>
            <label className="text-sm">Quantidade<input required className="input mt-1" inputMode="decimal" value={l.quantidade}
              onChange={e=>alterar(l.id,{quantidade:e.target.value})} /></label>
            <label className="text-sm">Tamanho ou fase nutricional<input className="input mt-1" value={l.especificacao}
              onChange={e=>alterar(l.id,{especificacao:e.target.value})} /></label>
            <button type="button" className="btn" disabled={linhas.length===1} onClick={()=>setLinhas(items=>items.filter(i=>i.id!==l.id))}>Remover</button>
            {preco!==null && quantidade!==null && <p className="text-sm sm:col-span-2">{brl.format(preco)}/un. · {brl.format(totalEmCentavos(quantidade,preco)/100)}</p>}
          </div>;
        })}
        <button type="button" className="btn" disabled={linhas.length>=100} onClick={()=>setLinhas(items=>[...items,novaLinha()])}>Adicionar item</button>
      </div>
    </Formulario>
    {propostas.map(p=>{
      const venda=vendas.find(v=>v.id===p.venda_id);
      return <article key={p.id} className={painel}>
        <h3 className="font-bold">{negocios.find(n=>n.id===p.oportunidade_id)?.titulo ?? "Proposta"} · {{rascunho:"Rascunho",aprovada:"Aprovada",convertida:"Convertida"}[p.status]}</h3>
        <p className="text-sm">{rotuloPagamento(p.condicao_pagamento)} · {p.frete_modalidade.toUpperCase()}{p.validade && ` · Válida até ${dia(p.validade)}`}</p>
        <ul className="space-y-1 text-sm">{p.crm_proposta_itens.map(i=><li key={i.produto_id}>
          {i.quantidade} {i.unidade} · {i.descricao}{i.especificacao && ` (${i.especificacao})`} · {brl.format(i.preco_unitario)}/un.
        </li>)}</ul>
        <p className="font-semibold">{brl.format(p.crm_proposta_itens.reduce((s,i)=>s+totalEmCentavos(i.quantidade,i.preco_unitario),0)/100)}</p>
        {p.status!=="convertida" && <button className="btn btn-primary" disabled={ocupado} onClick={()=>void converter(p.id)}>
          {p.status==="rascunho" ? "Aprovar e converter em pedido" : "Converter em pedido"}
        </button>}
        {p.status==="convertida" && <p className="text-sm">Pedido {venda ? `#${venda.numero}` : "vinculado"} no AquaERP.</p>}
      </article>;
    })}
  </div>;
}
