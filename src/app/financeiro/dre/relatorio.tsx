"use client";

import { Fragment, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";
import { totalizarDre, type ContaDre, type DadosDre } from "@/lib/dre-gerencial";

type Centro = { id: string; codigo: string; nome: string };
const percentual = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });

export function DreGerencial({ centros }: { centros: Centro[] }) {
  const hoje = hojeFinanceiro();
  const [inicio,setInicio] = useState(`${hoje.slice(0,7)}-01`);
  const [fim,setFim] = useState(hoje);
  const [centro,setCentro] = useState("");
  const [abertas,setAbertas] = useState<string[]>(["4","5","6"]);
  const [ocupado,setOcupado] = useState(false);
  const [erro,setErro] = useState("");
  const [resultado,setResultado] = useState<{ dados: DadosDre; periodo: string; centro: string }>();

  async function gerar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOcupado(true);
    setErro("");
    setResultado(undefined);
    try {
      const { data, error } = await createClient().rpc("dados_dre_gerencial", {
        p_inicio:inicio, p_fim:fim, p_centro:centro || null,
      });
      if (error) throw new Error(error.message);
      setResultado({ dados:data, periodo:`${dataBr(inicio)} a ${dataBr(fim)}`,
        centro:centros.find(item=>item.id===centro)?.nome ?? "Todos os centros de custo" });
    } catch (failure) {
      setErro(failure instanceof Error ? failure.message : "Falha ao gerar a DRE.");
    } finally {
      setOcupado(false);
    }
  }

  const dados = resultado?.dados;
  const totais = totalizarDre(dados?.contas ?? []);
  const subtotais: Record<string, [string,number]> = {
    "2":["Receita Operacional Líquida",totais.receitaLiquida],
    "3":["Lucro Bruto",totais.lucroBruto],
    "4":["Lucro / Prejuízo Operacional (EBIT)",totais.ebit],
    "6":["Lucro / Prejuízo Líquido do Exercício",totais.lucroLiquido],
  };
  function celulas(valor: number) {
    return <>
      <td className="whitespace-nowrap p-2 text-right tabular-nums">{reais(valor)}</td>
      <td className="whitespace-nowrap p-2 text-right tabular-nums">
        {totais.receitaLiquida ? percentual.format(valor/totais.receitaLiquida) : "—"}
      </td>
    </>;
  }
  function linha(conta: ContaDre, nivel = 0) {
    const aberta = abertas.includes(conta.codigo);
    const filhas = dados?.contas.filter(item=>item.pai_codigo===conta.codigo) ?? [];
    return <Fragment key={conta.codigo}>
      <tr className={`border-b ${conta.analitica ? "" : "font-semibold"}`}>
        <th scope="row" className="p-2 text-left" style={{paddingLeft:8+nivel*16}}>
          {filhas.length ? <button type="button" aria-expanded={aberta} onClick={()=>setAbertas(atual=>
            aberta ? atual.filter(c=>c!==conta.codigo) : [...atual,conta.codigo])}>
            {aberta ? "▾" : "▸"} {conta.codigo} {conta.nome}
          </button> : <span className="font-normal">{conta.codigo} {conta.nome}</span>}
        </th>
        {celulas(totais.valor(conta.codigo))}
      </tr>
      {aberta && filhas.map(filha=>linha(filha,nivel+1))}
    </Fragment>;
  }
  const incompleto = dados && (dados.custos_ausentes || dados.itens_sem_classificacao || dados.titulos_sem_classificacao);
  return <>
    <form onSubmit={gerar} className="grid items-end gap-3 rounded-xl bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4 print:hidden">
      <label className="grid gap-1">Mês de referência<input type="month" className="input"
        onChange={e=>{
          const mes=e.target.value;
          if (!mes) return;
          const [ano,numero]=mes.split("-").map(Number);
          setInicio(`${mes}-01`);
          setFim(new Date(Date.UTC(ano,numero,0)).toISOString().slice(0,10));
        }} /></label>
      <label className="grid gap-1">Data inicial<input required type="date" className="input" value={inicio} max={fim} onChange={e=>setInicio(e.target.value)} /></label>
      <label className="grid gap-1">Data final<input required type="date" className="input" value={fim} min={inicio} onChange={e=>setFim(e.target.value)} /></label>
      <label className="grid gap-1">Centro de custo<select className="input" value={centro} onChange={e=>setCentro(e.target.value)}>
        <option value="">Todos os centros</option>{centros.map(item=><option key={item.id} value={item.id}>{item.nome}</option>)}
      </select></label>
      <button disabled={ocupado} className="btn btn-primary">{ocupado ? "Gerando…" : "Gerar DRE"}</button>
    </form>
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
    {resultado && dados && <section className="space-y-4 rounded-xl bg-white p-5 shadow-sm">
      <p className="text-sm text-slate-600">{resultado.periodo} · {resultado.centro} · Regime de competência</p>
      {!!incompleto && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        Resultado incompleto. {dados.custos_ausentes} item(ns) sem custo, {dados.itens_sem_classificacao} item(ns) sem classificação por categoria e {dados.titulos_sem_classificacao} título(s) sem conta compatível.
        Valores sem conta não compõem os subtotais.
      </p>}
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="bg-slate-100"><tr><th className="p-2 text-left">Conta gerencial</th>
          <th className="p-2 text-right">Valor (R$)</th><th className="p-2 text-right">% da receita líquida</th></tr></thead>
        <tbody>{dados.contas.filter(item=>!item.pai_codigo).map(conta=>{
          const subtotal = subtotais[conta.codigo];
          return <Fragment key={conta.codigo}>{linha(conta)}
            {subtotal && <tr className="bg-teal-50 font-bold"><th scope="row" className="p-2 text-left">{subtotal[0]}</th>
              {celulas(subtotal[1])}</tr>}
          </Fragment>;
        })}</tbody>
      </table></div>
      <button className="btn print:hidden" onClick={()=>window.print()}>Imprimir / Salvar PDF</button>
    </section>}
  </>;
}
