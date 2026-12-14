"use client";

import {useCallback,useEffect,useState,useRef} from "react";

const filas=["Bematech MP-4200 HS Expedicao","Bematech MP-4200 HS Caixa"];
const setores=["expedicao","caixa"] as const;
type Setor=typeof setores[number];
const inicial={expedicao:{nome:filas[0],vias:1},caixa:{nome:filas[1],vias:1}};

export function Impressoras({empresa}:{empresa:string}){
  const chave="aqua-impressoras-"+empresa;
  const [cfg,setCfg]=useState(inicial);
  const [pronto,setPronto]=useState(false);
  useEffect(()=>{
    const carregar=setTimeout(()=>{
    try{
      const salvo=JSON.parse(localStorage.getItem(chave)??"null");
      if(salvo && setores.every(s=>filas.includes(salvo[s]?.nome)&&[1,2,3].includes(salvo[s]?.vias))
        && salvo.caixa.nome!==salvo.expedicao.nome) setCfg(salvo);
    }catch { /* Mantém o mapeamento inicial. */ }
    setPronto(true);
    },0);
    return ()=>clearTimeout(carregar);
  },[chave]);
  const [ativo,setAtivo]=useState({expedicao:false,caixa:false});
  const [ocupado,setOcupado]=useState({expedicao:false,caixa:false});
  const travado=setores.some(s=>ativo[s]||ocupado[s]);
  const [mensagem,setMensagem]=useState({expedicao:"",caixa:""});
  const emCurso=useRef(new Set<Setor>());
  const [aviso,setAviso]=useState("");
  function salvar(novo:typeof inicial){
    try{localStorage.setItem(chave,JSON.stringify(novo));setCfg(novo);setAviso("Salvo neste navegador.");}
    catch{setAviso("Não foi possível salvar. Confira o armazenamento local.");}
  }
  const enviar=useCallback(async(s:Setor,acao:"fila"|"teste")=>{
    if(emCurso.current.has(s)) return;
    emCurso.current.add(s);
    setOcupado(v=>({...v,[s]:true}));
    try{
      const res=await fetch("/configuracoes/impressoras",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({empresa,setor:s,acao,...cfg[s]})});
      const info=await res.json();
      if(!res.ok) setAtivo(v=>({...v,[s]:false}));
      setMensagem(v=>({...v,[s]:res.ok&&acao==="fila"&&!info.enviada&&v[s]?v[s]:info.mensagem}));
    }catch{
      setAtivo(v=>({...v,[s]:false}));
      setMensagem(v=>({...v,[s]:"Conexão interrompida. Confira a fila antes de retomar."}));
    }finally{
      emCurso.current.delete(s);
      setOcupado(v=>({...v,[s]:false}));
    }
  },[cfg,empresa]);
  useEffect(()=>{
    if(!ativo.caixa&&!ativo.expedicao) return;
    const timer=setInterval(()=>{for(const s of setores) if(ativo[s]) void enviar(s,"fila");},5000);
    return ()=>clearInterval(timer);
  },[ativo,enviar]);
  return <section id="impressoras" className="my-5 rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="text-xl font-bold">Impressoras</h2>
    <p className="my-2 text-sm text-slate-600">Estação de homologação · Mantenha esta página aberta no computador das impressoras. Ao ativar, as ordens pendentes também serão enviadas. Recarregar a página pausa o envio. Cada teste imprime uma via.</p>
    <div className="grid gap-4 lg:grid-cols-2">{setores.map(s=><div key={s} className="rounded-lg border border-slate-200 p-4">
      <h3 className="font-bold">{s==="caixa"?"Caixa":"Expedição"}</h3>
      <p className="mb-3 text-sm">{s==="caixa"?"Pagamento confirmado e liberação da entrega":"Separação, revisão e cancelamento"}</p>
      <label className="block">Impressora<select className="input w-full" disabled={!pronto||travado} value={cfg[s].nome}
        onChange={()=>salvar({caixa:{...cfg.caixa,nome:cfg.expedicao.nome},expedicao:{...cfg.expedicao,nome:cfg.caixa.nome}})}>
        {filas.map(f=><option key={f}>{f}</option>)}</select></label>
      <label className="my-3 block">Vias por ordem <select className="rounded border p-1" disabled={!pronto||travado} value={cfg[s].vias}
        onChange={e=>salvar({...cfg,[s]:{...cfg[s],vias:Number(e.target.value)}})}>{[1,2,3].map(n=><option key={n}>{n}</option>)}</select></label>
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={!pronto||ativo[s]||ocupado[s]} onClick={()=>void enviar(s,"teste")}>Imprimir teste</button>
        <button className="btn btn-primary" disabled={!pronto||(!ativo[s]&&ocupado[s])} onClick={()=>{
          setMensagem(v=>({...v,[s]:""}));setAtivo(v=>({...v,[s]:!v[s]}));
        }}>{ativo[s]?"Pausar impressão":"Ativar impressão automática"}</button>
      </div>
      <p role="status" className="mt-2 text-sm">{ativo[s]?"Ativa":"Pausada"} · {ocupado[s]?"Consultando a estação…":mensagem[s]}</p>
    </div>)}</div>
    <p className="mt-2 text-xs">Trocar uma impressora inverte os destinos dos dois setores. Pause ambos para alterar. {aviso}</p>
  </section>;
}
