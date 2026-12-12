"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Boletos } from "./boletos";
import { distribuir, ratear, type Boleto } from "./calculos";
import { createClient } from "@/lib/supabase/client";
import { centavos, dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";

type Linha={id:number;produto_id:string;quantidade:string;custo:string};
const novaLinha=(id:number):Linha=>({id,produto_id:"",quantidade:"1",custo:""});
const subtotal=(i:Linha)=>Math.round(Math.round(Number(i.quantidade)*1000)*centavos(Number(i.custo))/1000);
const painel="grid gap-4 rounded-2xl bg-white p-5 shadow-sm sm:grid-cols-2";
const campo="grid gap-1 text-sm font-semibold";

export function Compra({produtos,fornecedores,centros,contas}:{
  produtos:{id:string;nome:string;codigo:string|null;unidade_medida:string}[];
  fornecedores:{id:string;nome_razao_social:string}[];
  centros:{codigo:string;nome:string}[];
  contas:{id:string;nome:string}[];
}){
  const [hoje]=useState(hojeFinanceiro);
  const [itens,setItens]=useState([novaLinha(0)]);
  const [emissao,setEmissao]=useState(hoje);
  const [separado,setSeparado]=useState(false);
  const [custos,setCustos]=useState({frete:"",seguro:"",despesas:"",desconto:""});
  const [boletos,setBoletos]=useState<Boleto[]>([{dias:"0"}]);
  const [venceFrete,setVenceFrete]=useState(hoje);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [codigo,setCodigo]=useState("");
  const [salva,setSalva]=useState(false);
  const operacao=useRef("");
  const ocupado=useRef(false);
  const sequencia=useRef(1);
  const produtosTotal=itens.reduce((s,i)=>s+subtotal(i),0);
  const frete=centavos(Number(custos.frete));
  const aquisicao=produtosTotal+frete+centavos(Number(custos.seguro))+centavos(Number(custos.despesas))-centavos(Number(custos.desconto));
  const total=aquisicao-(separado?frete:0);
  const rateio=ratear(itens.map(subtotal),aquisicao);
  const calculados=distribuir(boletos,total,emissao);
  const diferenca=total-calculados.reduce((s,b)=>s+b.valor,0);
  const invalido=total<=0 || diferenca!==0 || calculados.some(b=>b.valor<1 || !b.vencimento || b.vencimento<emissao)
    || rateio.some(v=>v<1) || (separado && frete<=0);
  function alterar(id:number,dados:Partial<Linha>){
    setItens(atuais=>atuais.map(i=>i.id===id?{...i,...dados}:i));
  }

  async function salvar(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(ocupado.current) return;
    if(invalido){
      setErro("Confira custos, total e vencimentos.");
      return;
    }
    const form=new FormData(event.currentTarget);
    ocupado.current=true;
    setSalvando(true);
    setErro("");
    try {
      operacao.current ||= crypto.randomUUID();
      const {error}=await createClient().rpc("registrar_compra_boletos",{
        p_operacao:operacao.current,
        p_compra:{
          fornecedor:form.get("fornecedor"),documento:form.get("documento")||null,
          entrada:form.get("data"),emissao,centro:form.get("centro")||null,conta:form.get("conta")||null,
          frete:frete/100,seguro:Number(custos.seguro),despesas:Number(custos.despesas),desconto:Number(custos.desconto),
          transportadora:separado?form.get("transportadora"):null,vencimento_frete:separado?venceFrete:null,
          total:total/100,boletos:calculados.map(b=>({...b,valor:b.valor/100})),
          itens:itens.map(i=>({produto_id:i.produto_id,quantidade:Number(i.quantidade),custo:Number(i.custo)}))
        }
      });
      if(error){setErro(error.message);return;}
      setSalva(true);
      const {data}=await createClient().from("compras_codigos").select("codigo").eq("compra_id",operacao.current).single();
      if(data) setCodigo(data.codigo);
    } catch {
      setErro("Não foi possível confirmar a resposta. Confira o Financeiro antes de repetir a compra.");
    } finally {
      ocupado.current=false;
      setSalvando(false);
    }
  }
  if(salva) return <section role="status" className={painel}>
    <h2 className="col-span-full text-xl font-bold text-teal-800">Compra {codigo} registrada · {reais(total/100)}</h2>
    <p className="col-span-full">Estoque e custo médio atualizados. Pagamento em aberto no Financeiro.</p>
    <ul className="col-span-full space-y-2">
      {calculados.map((b,i)=><li key={i}>Fornecedor · {i+1}/{calculados.length} · {dataBr(b.vencimento)} · {reais(b.valor/100)}</li>)}
      {separado && <li>Transportadora · {dataBr(venceFrete)} · {reais(frete/100)}</li>}
    </ul>
    <strong className="col-span-full">Total a pagar · {reais(aquisicao/100)}</strong>
    <Link className="col-span-full font-bold text-teal-800 underline" href={codigo?"/compras/"+codigo:"/compras#historico"}>
      {codigo?"Consultar "+codigo:"Consultar histórico de compras"}
    </Link>
    <Link className="btn" href="/estoque" prefetch={false}>Conferir estoque</Link>
    <Link className="btn btn-primary" href="/financeiro" prefetch={false}>Ver contas a pagar</Link>
  </section>;

  return <form onSubmit={salvar}><fieldset disabled={salvando} className="min-w-0 space-y-5">
    <section className={painel}>
      <p className="col-span-full text-sm text-slate-600">O código da compra será gerado automaticamente na confirmação.</p>
      <label className={campo}>Fornecedor<select className="input" name="fornecedor" required>
        <option value="">Selecione</option>
        {fornecedores.map(f=><option key={f.id} value={f.id}>{f.nome_razao_social}</option>)}
      </select></label>
      <label className={campo}>Nota fiscal ou referência<input name="documento" className="input" maxLength={80} placeholder="Série e número (opcional)"/></label>
      <label className={campo}>Emissão da nota<input className="input" type="date" required max={hoje} value={emissao} onChange={e=>setEmissao(e.target.value)}/></label>
      <label className={campo}>Data da entrada e competência<input name="data" min={emissao} className="input" type="date" required max={hoje} defaultValue={hoje}/></label>
      <label className={campo}>Centro de custo<select name="centro" className="input"><option value="">Sem centro</option>
        {centros.map(c=><option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
      </select></label>
    </section>
    <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold">Produtos recebidos</h2>
      {itens.map(i=><div key={i.id} className="grid grid-cols-2 items-end gap-3 border-b pb-4 lg:grid-cols-[minmax(0,3fr)_1fr_1fr_auto_auto]">
        <label className={campo+" col-span-2 min-w-0 lg:col-span-1"}>Produto<select className="input min-w-0" required value={i.produto_id} onChange={e=>alterar(i.id,{produto_id:e.target.value})}>
          <option value="">Selecione</option>
          {produtos.map(p=><option key={p.id} value={p.id} disabled={itens.some(j=>j.id!==i.id && j.produto_id===p.id)}>
            {p.codigo} · {p.nome} ({p.unidade_medida})
          </option>)}
        </select></label>
        <label className={campo}>Quantidade<input className="input" type="number" required min="0.001" step="0.001" value={i.quantidade} onChange={e=>alterar(i.id,{quantidade:e.target.value})}/></label>
        <label className={campo}>Custo unitário<input className="input" type="number" required min="0.01" step="0.01" value={i.custo} onChange={e=>alterar(i.id,{custo:e.target.value})}/></label>
        <strong className="py-2">{reais(subtotal(i)/100)}</strong>
        <button type="button" className="btn" disabled={itens.length===1} onClick={()=>setItens(itens.filter(j=>j.id!==i.id))}>Remover</button>
      </div>)}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="btn" disabled={itens.length>=Math.min(200,produtos.length)} onClick={()=>setItens([...itens,novaLinha(sequencia.current++)])}>+ Adicionar produto</button>
        <strong className="text-xl">Subtotal {reais(produtosTotal/100)}</strong>
      </div>
    </section>
    <section className={painel}>
      <h2 className="col-span-full text-lg font-bold">Composição da nota</h2>
      <label className={campo+" col-span-full"}>Frete
        <select className="input" value={separado?"separado":"nota"} onChange={e=>setSeparado(e.target.value==="separado")}>
          <option value="nota">Na nota do fornecedor ou sem frete</option>
          <option value="separado">Pago separadamente à transportadora</option>
        </select>
      </label>
      {([["frete","Frete"],["seguro","Seguro"],["despesas","Outras despesas"],["desconto","Desconto (−)"]] as const).map(([chave,nome])=>
        <label className={campo} key={chave}>{nome} (R$)
          <input className="input" type="number" step="0.01" min={chave==="frete" && separado?"0.01":"0"} required={chave==="frete" && separado}
            placeholder="0,00" value={custos[chave]} onChange={e=>setCustos({...custos,[chave]:e.target.value})}/>
        </label>)}
      {separado && <>
        <label className={campo}>Transportadora<select className="input" name="transportadora" required>
          <option value="">Selecione um fornecedor</option>
          {fornecedores.map(f=><option key={f.id} value={f.id}>{f.nome_razao_social}</option>)}
        </select></label>
        <label className={campo}>Vencimento do frete<input className="input" type="date" required min={emissao} value={venceFrete} onChange={e=>setVenceFrete(e.target.value)}/></label>
      </>}
      <div className="col-span-full grid gap-2 rounded-xl bg-slate-50 p-4">
        <strong>Nota do fornecedor · {reais(total/100)}</strong>
        {separado && <span>Frete em título separado · {reais(frete/100)}</span>}
        <strong className="text-teal-800">Custo total de aquisição · {reais(aquisicao/100)}</strong>
        {produtosTotal>0 && rateio.some(v=>v<=0) && <p className="text-red-700">Confira os valores. Cada item deve manter custo positivo após o rateio.</p>}
        {produtosTotal>0 && <details><summary className="cursor-pointer text-sm font-semibold">Conferir rateio proporcional por produto</summary>
          {itens.map((i,j)=><div key={i.id} className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
            <span>{produtos.find(p=>p.id===i.produto_id)?.nome ?? "Produto "+(j+1)}</span>
            <span>{reais(subtotal(i)/100)} → {reais(rateio[j]/100)} · {reais(Number(i.quantidade)>0?rateio[j]/100/Number(i.quantidade):0)} por unidade</span>
          </div>)}
        </details>}
      </div>
      <label className={campo+" col-span-full"}>Conta prevista<select className="input" name="conta"><option value="">Definir na baixa</option>
        {contas.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}
      </select></label>
      <p className="col-span-full text-sm text-slate-600">O rateio inclui o frete separado. Os custos entram na DRE conforme a venda dos produtos.</p>
    </section>
    <Boletos linhas={boletos} definir={setBoletos} calculados={calculados} emissao={emissao} total={total} diferenca={diferenca}/>
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
    <button className="btn btn-primary w-full" disabled={salvando||invalido}>{salvando?"Registrando…":"Confirmar compra e gerar contas a pagar"}</button>
  </fieldset></form>;
}
