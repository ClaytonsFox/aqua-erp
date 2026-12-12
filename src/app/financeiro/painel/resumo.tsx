"use client"

import Link from "next/link"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { reais, dataBr } from "@/lib/financeiro"
import { projetar, type Painel } from "./projecao"

const valor=(centavos:number)=>reais(centavos/100)
const bloco="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
const tabela="w-full whitespace-nowrap text-right text-sm tabular-nums [&_th]:p-3 [&_td]:p-3 [&_tr]:border-b [&_tr]:border-slate-100 [&_th:first-child]:text-left [&_td:first-child]:text-left [&_thead]:bg-slate-50"

export function Resumo({dados}:{dados:Painel}){
  const [incluir,setIncluir]=useState(false)
  const router=useRouter()
  const p=projetar(dados,incluir)
  return <div className="space-y-5 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><Link href="/financeiro" className="text-sm font-semibold text-teal-800">← Financeiro</Link>
        <h1 className="mt-1 text-3xl font-bold">Painel gerencial</h1></div>
      <div className="flex items-center gap-3 text-sm">{dataBr(dados.hoje)}
        <button className="btn" onClick={()=>router.refresh()}>Atualizar</button></div>
    </header>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-2xl bg-[#073b34] p-5 text-white">
        <p>Saldo realizado</p><p className="my-2 text-2xl font-bold">{valor(p.realizado)}</p>
        <span className="text-sm text-teal-100">Conciliado · {valor(p.conciliado)}</span>
      </div>
      <Link href="/financeiro" className={bloco}><p>A pagar</p>
        <p className="my-2 text-2xl font-bold">{valor(p.pagar)}</p><span className="text-sm">Vencido · {valor(p.devidas)}</span></Link>
      <Link href="/financeiro" className={bloco}><p>A receber com cartões</p>
        <p className="my-2 text-2xl font-bold">{valor(p.clientes+p.cartoes)}</p><span className="text-sm">Sem cartões · {valor(p.clientes)}</span></Link>
      <Link href="/financeiro/conciliacao?aba=repasses" className={bloco}><p>Repasses líquidos</p>
        <p className="my-2 text-2xl font-bold text-teal-800">{valor(p.cartoes)}</p><span className="text-sm">Já incluídos em a receber ↗</span></Link>
    </div>
    <section className={bloco}>
      <h2 className="mb-3 text-lg font-bold">Bancos e caixa</h2>
      <div className="flex flex-wrap gap-x-10 gap-y-3">{dados.contas.map((c,i)=><div key={i}>
        <p className="font-semibold">{c.nome}</p>
        <p>{reais(c.realizado)} <span className="text-sm text-slate-500">· {reais(c.saldo_atual)} conciliados</span></p>
      </div>)}</div>
      {!dados.contas.length && <p>Nenhuma conta ativa cadastrada.</p>}
      {dados.contas.some(c=>c.realizado!==c.saldo_atual) && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
        Diferença entre realizado e conciliado de {valor(p.realizado-p.conciliado)}. Confira as baixas e os extratos antes de assumir compromissos. <Link href="/financeiro/conciliacao" className="font-semibold underline">Abrir conciliação</Link>
      </p>}
    </section>
    <section className={bloco}>
      <h2 className="text-lg font-bold">Projeção de caixa</h2>
      <p className="my-2 text-sm">{p.vencidos} títulos vencidos · {valor(p.devidas)} a pagar e {valor(p.atrasos)} a receber.</p>
      {p.atrasos>0 && <label className="mb-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={incluir} onChange={e=>setIncluir(e.target.checked)}/>Simular recebimento de todos os atrasados hoje
      </label>}
      <div className={p.necessidade?"my-4 rounded-xl bg-rose-50 p-4 text-rose-950":"my-4 rounded-xl bg-teal-50 p-4 text-teal-950"}>
        {p.necessidade?<><strong>Capital de giro adicional estimado em até {valor(p.necessidade)}</strong>
          <p className="mt-1 text-sm">Primeiro saldo negativo em {dataBr(p.primeiro)}. Maior déficit em {dataBr(p.piorDia)}.</p></>:
          <strong>Sem déficit projetado nos próximos 90 dias.</strong>}
      </div>
      <div className="overflow-x-auto"><table className={tabela}>
        <thead><tr><th>Prazo</th><th>Até</th><th>Entradas</th><th>Saídas</th><th>Saldo final</th><th>Maior déficit</th></tr></thead>
        <tbody>{p.prazos.map(l=><tr key={l.dias}><td>{l.dias} dias</td><td>{dataBr(l.data)}</td>
          <td>{valor(l.entradas)}</td><td>{valor(l.saidas)}</td>
          <td className={l.saldo<0?"font-bold text-rose-700":"font-bold text-teal-800"}>{valor(l.saldo)}</td><td>{valor(l.necessidade)}</td></tr>)}</tbody>
      </table></div>
      <p className="mt-3 text-sm text-slate-600">Valores acumulados desde hoje sobre o saldo realizado das contas ativas. A projeção considera os títulos em aberto de todas as contas, inclusive sem conta definida. Pagamentos vencidos entram hoje. Recebimentos vencidos só entram na simulação opcional. O maior déficit considera o fechamento de cada dia.</p>
    </section>
    <details className={bloco}><summary className="cursor-pointer font-bold">Agenda de vencimentos · todos os prazos</summary>
      <div className="mt-3 overflow-x-auto"><table className={tabela}>
        <thead><tr><th>Vencimento</th><th>Títulos</th><th>Outras entradas</th><th>Repasses</th><th>A pagar</th></tr></thead>
        <tbody>{dados.agenda.map(d=><tr key={d.vencimento}>
          <td>{dataBr(d.vencimento)} {d.vencimento<dados.hoje && <span className="text-rose-700">Vencido</span>}</td>
          <td>{d.quantidade}</td><td>{reais(d.clientes)}</td><td>{reais(d.cartoes)}</td><td>{reais(d.pagar)}</td>
        </tr>)}</tbody>
      </table></div>
      {!dados.agenda.length && <p>Nenhum título em aberto.</p>}
    </details>
  </div>
}
