import { useState } from "react";
import { reais } from "@/lib/financeiro";
import { diasAte, mensais, prazos, type Boleto } from "./calculos";

export function Boletos({linhas,definir,calculados,emissao,total,diferenca}:{
  linhas:Boleto[];
  definir:(linhas:Boleto[])=>void;
  calculados:{valor:number;vencimento:string}[];
  emissao:string;
  total:number;
  diferenca:number;
}){
  const [meses,setMeses]=useState(3);
  const primeiro=calculados[0].vencimento;
  const alterar=(i:number,b:Boleto)=>definir(linhas.map((atual,j)=>i===j?b:atual));
  const automaticas=linhas.filter(b=>b.valor===undefined).length;
  return <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
    <h2 className="text-lg font-bold">Boletos do fornecedor</h2>
    <p className="text-sm text-slate-600">Os prazos contam dias corridos a partir da emissão. Edite um valor para fixá-lo. O restante é dividido entre as parcelas automáticas.</p>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn" onClick={()=>definir([7,15,21].map(d=>({dias:String(d)})))}>7 / 15 / 21 dias</button>
      <select aria-label="Quantidade de parcelas mensais" className="rounded-lg border p-2 text-sm" value={meses} onChange={e=>setMeses(Number(e.target.value))}>
        {Array.from({length:11},(_,i)=><option key={i} value={i+2}>{i+2}x mensais</option>)}
      </select>
      <button type="button" className="btn" disabled={!primeiro} onClick={()=>definir(mensais(primeiro,meses))}>Gerar desde o 1º vencimento</button>
    </div>
    <datalist id="prazos-compra">{prazos.map(p=><option key={p} value={p}/>)}</datalist>
    {linhas.map((b,i)=>{
      const {valor,vencimento}=calculados[i];
      return <div key={i} className="grid grid-cols-2 items-start gap-3 border-t pt-3 text-sm sm:grid-cols-[auto_1fr_1.6fr_1.4fr_auto]">
        <span className="col-span-full font-bold sm:col-span-1 sm:pt-8">{i+1}/{linhas.length}</span>
        <label className="grid gap-1">Dias
          <input className="input min-w-0" type="number" min="0" list="prazos-compra" required
            value={b.data===undefined?b.dias:diasAte(emissao,b.data)}
            onChange={e=>alterar(i,{...b,dias:e.target.value,data:undefined})}/>
        </label>
        <label className="grid gap-1">Vencimento
          <input className="input min-w-0" type="date" required min={emissao} value={vencimento}
            onChange={e=>alterar(i,{...b,data:e.target.value})}/>
        </label>
        <div>
          <label className="grid gap-1">Valor (R$)
            <input className="input min-w-0" required type="number" min="0.01" step="0.01" value={b.valor??(valor/100).toFixed(2)}
              onFocus={e=>e.target.select()} onChange={e=>alterar(i,{...b,valor:e.target.value})}/>
          </label>
          {b.valor===undefined ? <span className="text-xs text-teal-700">Automática</span> :
            <button type="button" className="text-xs text-teal-700 underline" onClick={()=>alterar(i,{...b,valor:undefined})}>Voltar ao automático</button>}
        </div>
        <button type="button" className="btn mt-6" disabled={linhas.length===1} aria-label={"Remover parcela "+(i+1)}
          onClick={()=>definir(linhas.filter((_,j)=>i!==j))}>Remover</button>
      </div>;
    })}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn" onClick={()=>definir([...linhas,{dias:""}])}>+ Adicionar parcela</button>
      <button type="button" className="btn" disabled={automaticas===linhas.length} onClick={()=>definir(linhas.map(b=>({...b,valor:undefined})))}>Dividir total igualmente</button>
    </div>
    <div aria-live="polite" className={"flex flex-wrap justify-between gap-3 rounded-xl p-4 text-sm "+(diferenca?"bg-amber-50 text-amber-950":"bg-teal-50 text-teal-950")}>
      <span>Nota · {reais(total/100)}</span>
      <span>Boletos · {reais((total-diferenca)/100)}</span>
      <strong>{diferenca<0?"Excesso":diferenca>0?"Falta distribuir":"Diferença"} · {reais(Math.abs(diferenca)/100)}</strong>
    </div>
    {total>0 && calculados.some(b=>b.valor<1) && <p role="alert">Cada boleto precisa ter valor positivo.</p>}
  </section>;
}
