"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { centavos, dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";
import { rotuloPagamento } from "@/lib/vendas";

type Repasse = {
  id:string; venda_id:string; numero:number; competencia:string; vencimento:string;
  condicao:string; adquirente:string; bandeira:string; banco:string; parcela:string|null;
  bruto:number; taxa:number; liquido:number;
  pagamento_confirmado:boolean; conciliado:boolean; status:string; extrato_id:string|null;
};
type Credito = { id:string; data_movimento:string; descricao:string; valor:number };
type Grupo = "vencimento"|"bandeira"|"condicao"|"prazo"|"banco";
const criterios: Record<Grupo,string> = {
  vencimento:"Vencimento",bandeira:"Bandeira",condicao:"Débito ou crédito",prazo:"Prazo",banco:"Banco",
};
const hoje = hojeFinanceiro();
const daquiUmAno = `${Number(hoje.slice(0,4))+1}${hoje.slice(4)}`;
const dias = (r:Repasse) => Math.round((Date.parse(r.vencimento)-Date.parse(r.competencia))/86400000);
const grupo = (r:Repasse, campo:Grupo) => {
  if (campo==="prazo") return `D+${dias(r)}`;
  return r[campo];
};
const mostrar = (campo:Grupo, valor:string) => campo==="vencimento" ? dataBr(valor)
  : campo==="condicao" ? rotuloPagamento(valor) : valor;

export function Repasses({ conta }: { conta:string }) {
  const [inicio,setInicio] = useState(`${hoje.slice(0,4)}-01-01`);
  const [fim,setFim] = useState(daquiUmAno);
  const [campo,setCampo] = useState<Grupo>("vencimento");
  const [filtros,setFiltros] = useState<Partial<Record<Grupo,string>>>({});
  const [situacao,setSituacao] = useState("abertos");
  const [repasses,setRepasses] = useState<Repasse[]>([]);
  const [creditos,setCreditos] = useState<Credito[]>([]);
  const [selecao,setSelecao] = useState<string[]>([]);
  const [credito,setCredito] = useState("");
  const [recarregar,setRecarregar] = useState(0);
  const [carregando,setCarregando] = useState(true);
  const [ocupado,setOcupado] = useState(false);
  const [erro,setErro] = useState("");
  const [aviso,setAviso] = useState("");

  useEffect(()=>{
    let ativo = true;
    async function carregar() {
      setCarregando(true);
      setErro("");
      try {
        const db = createClient();
        const lista:Repasse[] = [];
        const movimentos:Credito[] = [];
        const lote = 500;
        for (let pagina=0;;pagina++) {
          const { data,error } = await db.rpc("listar_repasses_cartao",{p_conta:conta||null,p_inicio:inicio,p_fim:fim})
            .range(pagina*lote,(pagina+1)*lote-1);
          if (!ativo) return;
          if (error) throw error;
          lista.push(...(data ?? []));
          if ((data?.length ?? 0)<lote) break;
        }
        for (let pagina=0;;pagina++) {
          let consulta = db.from("extratos_linhas").select("id,data_movimento,descricao,valor")
            .eq("conciliado",false).is("financeiro_id",null).gt("valor",0);
          if (conta) consulta=consulta.eq("conta_financeira_id",conta);
          const {data,error} = await consulta.order("data_movimento",{ascending:false}).order("id")
            .range(pagina*lote,(pagina+1)*lote-1);
          if (!ativo) return;
          if (error) throw error;
          movimentos.push(...(data ?? []));
          if ((data?.length ?? 0)<lote) break;
        }
        setRepasses(lista);
        setCreditos(movimentos);
      } catch (e) {
        if (ativo) {
          setRepasses([]);
          setCreditos([]);
          setErro(e && typeof e==="object" && "message" in e ? String(e.message) : "Falha ao buscar os repasses.");
        }
      } finally { if (ativo) setCarregando(false); }
    }
    void carregar();
    return ()=>{ativo=false;};
  },[conta,inicio,fim,recarregar]);

  async function executar(funcao:string, dados:Record<string,unknown>, mensagem:string) {
    setOcupado(true);
    setErro("");
    setAviso("");
    try {
      const {error} = await createClient().rpc(funcao,dados);
      if (error) throw error;
      setAviso(mensagem);
      setSelecao([]);
      setCredito("");
      setRecarregar(n=>n+1);
    } catch (e) {
      setErro(e && typeof e==="object" && "message" in e ? String(e.message) : "Falha na operação.");
    } finally { setOcupado(false); }
  }

  const visiveis=repasses.filter(r=>{
    const bateSituacao=situacao==="todos" || (situacao==="conciliados" ? r.conciliado : !r.conciliado);
    return bateSituacao && (Object.keys(criterios) as Grupo[]).every(chave=>!filtros[chave] || filtros[chave]===grupo(r,chave));
  });
  const grupos = new Map<string,Repasse[]>();
  for (const r of visiveis) {
    const chave=grupo(r,campo);
    const linhas=grupos.get(chave) ?? [];
    linhas.push(r);
    grupos.set(chave,linhas);
  }
  const creditoAtual=creditos.find(c=>c.id===credito);
  const soma=visiveis.filter(r=>selecao.includes(r.id)).reduce((total,r)=>total+centavos(r.liquido),0);

  return <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
    <h2 className="text-lg font-bold">Repasses de cartão</h2>
    <p className="text-sm text-slate-600">Selecione os repasses quando o crédito da adquirente aparecer no extrato.</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="grid gap-1">Vencimentos a partir de<input className="input" type="date" value={inicio} max={fim} onChange={e=>{if(e.target.value){setInicio(e.target.value);setSelecao([]);}}}/></label>
      <label className="grid gap-1">Vencimentos até<input className="input" type="date" value={fim} min={inicio} onChange={e=>{if(e.target.value){setFim(e.target.value);setSelecao([]);}}}/></label>
      <label className="grid gap-1">Agrupar por<select className="input" value={campo} onChange={e=>setCampo(e.target.value as Grupo)}>
        {Object.entries(criterios).map(([id,nome])=><option key={id} value={id}>{nome}</option>)}
      </select></label>
      <label className="grid gap-1">Situação<select className="input" value={situacao} onChange={e=>{setSituacao(e.target.value);setSelecao([]);}}>
        <option value="abertos">Aguardando conciliação</option><option value="conciliados">Conciliados</option><option value="todos">Todos</option>
      </select></label>
      {Object.entries(criterios).map(([id,nome])=>{
        const chave=id as Grupo;
        return <label key={id} className="grid gap-1">{nome}<select className="input" value={filtros[chave] ?? ""}
          onChange={e=>{setFiltros(atual=>({...atual,[chave]:e.target.value}));setSelecao([]);}}>
          <option value="">Todos</option>
          {[...new Set(repasses.map(r=>grupo(r,chave)))].sort((a,b)=>a.localeCompare(b,"pt-BR",{numeric:true})).map(valor=>
            <option key={valor} value={valor}>{mostrar(chave,valor)}</option>)}
        </select></label>;
      })}
    </div>
    <div className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3">
      <label className="grid flex-1 gap-1">Crédito importado do extrato<select className="input" value={credito} onChange={e=>setCredito(e.target.value)}>
        <option value="">Selecione um crédito desta conta</option>
        {creditos.map(c=><option key={c.id} value={c.id}>{dataBr(c.data_movimento)} · {reais(c.valor)} · {c.descricao}</option>)}
      </select></label>
      <p className="text-sm">{selecao.length} selecionado(s) · <strong>{reais(soma/100)}</strong></p>
      <button className="btn btn-primary" disabled={ocupado||carregando||!selecao.length||!creditoAtual||centavos(creditoAtual.valor)!==soma}
        onClick={()=>void executar("conciliar_repasses_cartao",{p_extrato:credito,p_titulos:selecao},"Repasses conciliados.")}>Conciliar selecionados</button>
    </div>
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
    {aviso && <p role="status">{aviso}</p>}
    {carregando && <p>Carregando repasses…</p>}
    {!carregando && !grupos.size && <p>Nenhum repasse para os filtros selecionados.</p>}
    {!carregando && [...grupos].map(([chave,rows])=><div key={chave} className="overflow-x-auto rounded-lg border">
      <h3 className="bg-slate-50 p-3 font-semibold">{mostrar(campo,chave)} · {reais(rows.reduce((n,r)=>n+centavos(r.liquido),0)/100)}</h3>
      <table className="w-full min-w-[810px] text-left text-sm">
        <thead><tr>{["","Venda / parcela","Adquirente / bandeira","Vencimento","Bruto","Taxa","Líquido","Situação","Ações"].map(col=><th key={col} className="p-2">{col}</th>)}</tr></thead>
        <tbody>{rows.map(r=><tr key={r.id} className="border-t">
          <td className="p-2">{!r.conciliado && r.pagamento_confirmado && ["aberto","vencido"].includes(r.status) &&
            <input type="checkbox" aria-label={`Selecionar venda ${r.numero}, parcela ${r.parcela ?? "única"}`} checked={selecao.includes(r.id)}
              disabled={ocupado} onChange={e=>setSelecao(atual=>e.target.checked?[...atual,r.id]:atual.filter(id=>id!==r.id))}/>}</td>
          <td className="p-2">#{r.numero} · {r.parcela ?? "Única"}</td>
          <td className="p-2">{r.adquirente}<div className="text-xs">{r.bandeira} · {rotuloPagamento(r.condicao)}</div></td>
          <td className="p-2">{dataBr(r.vencimento)}</td>
          <td className="p-2">{reais(r.bruto)}</td><td className="p-2">{reais(r.taxa)}</td><td className="p-2">{reais(r.liquido)}</td>
          <td className="p-2">{r.conciliado ? "Conciliado" : r.status==="quitado" ? "Baixado sem conciliação" :
            !r.pagamento_confirmado ? "Baixa anterior" : r.vencimento<hoje ? "Atrasado" : "A vencer"}</td>
          <td className="p-2">
            {r.extrato_id && <button className="btn" disabled={ocupado} onClick={()=>{
              const motivo=window.prompt("Informe o motivo para desfazer a conciliação de todos os repasses deste crédito.");
              if(motivo?.trim()) void executar("desfazer_repasses_cartao",{p_extrato:r.extrato_id,p_motivo:motivo},"Conciliação dos repasses desfeita.");
            }}>Desfazer conciliação</button>}
          </td>
        </tr>)}</tbody>
      </table>
    </div>)}
  </section>;
}
