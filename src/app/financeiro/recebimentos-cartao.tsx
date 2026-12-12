"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { reais } from "@/lib/financeiro";
import { planoAceitaCondicao, rotuloPagamento } from "@/lib/vendas";

type Venda = {
  id: string; numero: number; cliente: string; plano: string; adquirente: string;
  condicao: string; parcelas: number; total: number; pendente: number|null; antecipado: boolean;
};
type Plano = {
  id: string; nome: string; modalidade: string|null; parcelas_exclusivas: number|null; repasse_unico: boolean;
};
const parcelado = "cartao_credito_parcelado";
const tamanho = 10;

export function RecebimentosCartao({ onReceived }: { onReceived: ()=>void }) {
  const [db] = useState(createClient);
  const [vendas,setVendas] = useState<Venda[]>([]);
  const [planos,setPlanos] = useState<Plano[]>([]);
  const [edicao,setEdicao] = useState<Venda>();
  const [recebidas,setRecebidas] = useState(false);
  const [ocupado,setOcupado] = useState(false);
  const trava = useRef(false);
  const [erro,setErro] = useState("");
  const [pagina,setPagina] = useState(0);
  const [revisao,setRevisao] = useState(0);
  const [carregando,setCarregando] = useState(true);
  const [aviso,setAviso] = useState("");

  useEffect(()=>{
    let ativa=true;
    async function carregar(){
      const [lista,catalogo] = await Promise.all([
        db.rpc("caixa_cartao",{p_recebidas:recebidas}).range(pagina*tamanho,(pagina+1)*tamanho),
        db.from("adquirentes_cartoes").select("id,nome,modalidade,parcelas_exclusivas,repasse_unico,contas_financeiras!inner(ativo)")
          .eq("ativo",true).eq("exibir_em_vendas",true).eq("contas_financeiras.ativo",true).not("prazo_recebimento_dias","is",null).order("nome")
      ]);
      if (!ativa) return;
      if (lista.error) throw lista.error;
      setVendas(lista.data ?? []);
      setPlanos(catalogo.data ?? []);
      if (catalogo.error && !recebidas) setErro("Não foi possível consultar os planos de cartão.");
    }
    void carregar().catch(()=>{if(ativa) setErro("Não foi possível consultar as vendas. Atualize a página.");}).finally(()=>{if(ativa) setCarregando(false);});
    return ()=>{ativa=false;};
  },[db,pagina,recebidas,revisao]);

  function navegar(historico:boolean,indice:number){
    setEdicao(undefined);
    setErro("");
    setCarregando(true);
    setVendas([]);
    setPagina(indice);
    setRecebidas(historico);
    setRevisao(n=>n+1);
  }

  function opcoes(forma:string,n:number){
    return planos.filter(p=>planoAceitaCondicao(p,forma) &&
      (!p.parcelas_exclusivas || (forma===parcelado && p.parcelas_exclusivas===n)));
  }

  function ajustar(v:Venda,forma:string,n:number){
    const aceitos=opcoes(forma,n);
    const plano=aceitos.find(p=>p.id===v.plano) ?? (aceitos.length===1 ? aceitos[0] : undefined);
    setEdicao({...v,condicao:forma,parcelas:n,plano:plano?.id ?? ""});
  }

  async function receber(v:Venda){
    if(trava.current) return;
    trava.current=true;
    setOcupado(true);
    setErro("");
    setAviso("");
    try {
      const {error}=await db.rpc("receber_cartao_integral",{
        p_venda:v.id,p_total:v.total,p_forma:v.condicao,p_plano:v.plano,p_parcelas:v.parcelas
      });
      if(error){setErro(error.message);return;}
      const texto=`Venda #${v.numero} recebida · ${reais(v.total)}. O cliente está quitado. Repasses a receber da operadora.`;
      setAviso(texto);
      navegar(false,0);
      onReceived();
    } catch {
      setErro("Confira a aba Recebidas antes de tentar de novo. Não passe o cartão novamente.");
    } finally { trava.current=false; setOcupado(false); }
  }

  return <section className="mb-5 space-y-3 rounded-2xl bg-white p-4 shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">Vendas no cartão</h2>
      <div className="flex gap-2">{[false,true].map(h=>
        <button key={String(h)} type="button" aria-pressed={recebidas===h} disabled={ocupado}
          className={recebidas===h?"btn btn-primary":"btn"} onClick={()=>navegar(h,0)}>
          {h?"Recebidas":"A receber do cliente"}
        </button>)}</div>
    </header>
    {aviso && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{aviso}</p>}
    {carregando && <p role="status">Consultando vendas…</p>}
    {!carregando && !vendas.length && !erro && <p className="text-sm text-slate-600">{recebidas?"Nenhuma venda recebida nesta página.":"Nenhuma cobrança pendente nesta página."}</p>}
    {vendas.slice(0,tamanho).map(v=>{
      const e=edicao?.id===v.id ? edicao : undefined;
      const planosValidos=e ? opcoes(e.condicao,e.parcelas) : [];
      const escolhido=planosValidos.find(p=>p.id===e?.plano);
      const resumo=<>
        <span><strong className="block">Venda #{v.numero} · {v.cliente}</strong>
          <span className="text-sm text-slate-600">{rotuloPagamento(v.condicao)} · {v.adquirente} · {v.parcelas}x</span>
        </span>
        <strong className="text-lg">{reais(v.total)}</strong>
      </>;
      return <div key={v.id} className="border-t pt-2">
        {recebidas ? <div className="flex flex-wrap items-center justify-between gap-2 py-2">
          {resumo}
          <span className="text-sm"><strong className="block text-emerald-700">Recebida do cliente</strong>
            {v.pendente ? `A receber da operadora · ${reais(v.pendente)}` : "Repasses liquidados"}</span>
        </div> : <button type="button" disabled={ocupado} aria-expanded={!!e}
          className="flex w-full flex-wrap items-center gap-3 rounded-lg p-2 text-left hover:bg-slate-50"
          onClick={()=>{setErro("");setAviso("");setEdicao(e?undefined:v);}}>
          {resumo}<span className="ml-auto font-semibold text-teal-700">{e?"Fechar":"Receber venda"}</span>
        </button>}
        {e && <fieldset disabled={ocupado} className="space-y-3 rounded-xl bg-slate-50 p-4">
          <div className="grid gap-3 md:grid-cols-3">
            <label>Pagamento<select className="input" value={e.condicao}
              onChange={event=>ajustar(e,event.target.value,event.target.value===parcelado?Math.max(2,v.parcelas):1)}>
              <option value={parcelado}>Crédito parcelado</option>
              <option value="cartao_credito_vencimento">Crédito à vista</option>
              <option value="cartao_debito">Débito</option>
            </select></label>
            {e.condicao===parcelado && <label>Parcelas<select className="input" value={e.parcelas}
              onChange={event=>ajustar(e,e.condicao,Number(event.target.value))}>
              {Array.from({length:11},(_,i)=><option key={i} value={i+2}>{i+2}x</option>)}
            </select></label>}
            <label>Operadora e plano<select className="input" value={escolhido?.id ?? ""}
              onChange={event=>setEdicao({...e,plano:event.target.value})}>
              <option value="">Selecione o plano</option>
              {planosValidos.map(p=><option key={p.id} value={p.id}>{p.nome}</option>)}
            </select></label>
          </div>
          <p>Cobre <strong>{reais(e.total)}{e.parcelas>1 && ` em ${e.parcelas}x`}</strong> uma única vez. Confirme após a aprovação na maquininha.</p>
          {e.parcelas>1 && (escolhido?.repasse_unico || (v.antecipado && e.plano===v.plano && e.condicao===v.condicao)) &&
            <p>Este plano prevê um único repasse antecipado.</p>}
          <button type="button" className="btn btn-primary" disabled={!escolhido || ocupado} onClick={()=>void receber(e)}>
            {ocupado?"Registrando…":"Confirmar recebimento"}
          </button>
        </fieldset>}
      </div>;
    })}
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
    {(pagina>0||vendas.length>tamanho) && <div className="flex gap-2">
      <button className="btn" disabled={!pagina||ocupado} onClick={()=>navegar(recebidas,pagina-1)}>Anterior</button>
      <button className="btn" disabled={vendas.length<=tamanho||ocupado} onClick={()=>navegar(recebidas,pagina+1)}>Próxima</button>
    </div>}
  </section>;
}
