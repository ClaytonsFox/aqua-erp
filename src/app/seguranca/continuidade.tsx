"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { proteger } from "@/lib/arquivo-backup.mjs";

type Copia={id:string;criada:string;diaria:boolean;bytes:number;linhas:number;verificada:string|null;resumo:string};
type Painel={empresa:string;codigo:string;agendada:boolean;rotina:{tentativa:string;sucesso:boolean}|null;copias:Copia[]};
const hora=new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"});
const data=(s:string)=>hora.format(new Date(s));
const campo="w-full rounded-lg border bg-white px-3 py-2";

export function Continuidade({inicial}:{inicial:Painel}) {
  const [p,mostrar]=useState(inicial);
  const [ocupado,aguardar]=useState(false);
  const [erro,avisar]=useState("");
  const [mensagem,informar]=useState("");
  const [alvo,selecionar]=useState("");
  async function executar(acao:"criar"|"testar"|"baixar",c?:Copia,senha?:string) {
    if(ocupado)return;
    aguardar(true);avisar("");informar("");
    try {
      const {data:res,error}=await createClient().rpc("continuidade_empresa",{p_acao:acao,p_id:c?.id??null});
      if(error||!res){
        avisar(error?.message.includes("cinco minutos")?"Aguarde cinco minutos entre cópias manuais.":"Operação não concluída. Atualize a página e confira a empresa e o histórico.");
        return;
      }
      if(acao==="baixar"){
        if(!c||!senha||res.resumo!==c.resumo)throw new Error();
        const bytes=await proteger(res.conteudo,c.resumo,senha);
        const url=URL.createObjectURL(new Blob([bytes],{type:"application/octet-stream"}));
        const link=document.createElement("a");
        link.href=url;
        link.download=p.codigo+"-"+c.criada.slice(0,10)+"-"+c.id.slice(0,8)+".aqua";
        link.click();
        window.setTimeout(()=>URL.revokeObjectURL(url),30000);
        selecionar("");
        informar("Download criptografado iniciado. Guarde o arquivo fora do servidor e a senha em local separado.");
      } else {
        if(res.empresa!==inicial.empresa)throw new Error();
        mostrar(res);
        informar(acao==="criar"?"Cópia manual criada.":"Teste concluído em tabelas temporárias. Os dados em uso foram preservados.");
      }
    } catch {avisar("Não foi possível concluir ou verificar a operação. Atualize a página e confira o histórico.");}
    finally {aguardar(false);}
  }
  return <section className="space-y-4 rounded-2xl bg-white p-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold">Cópias da empresa · {p.codigo}</h2>
      <button className="btn btn-primary" disabled={ocupado||!!alvo} onClick={()=>executar("criar")}>Criar cópia agora</button>
    </header>
    <div className="grid gap-3 text-sm lg:grid-cols-3">
      <div className="rounded-xl bg-slate-50 p-4"><b>Rotina automática</b>
        <p className={p.agendada?"text-teal-800":"text-red-800"}>{p.agendada?"Todos os dias às 03h de Brasília":"Agendamento indisponível"}</p>
        {p.rotina&&<p className={p.rotina.sucesso?"text-slate-600":"text-red-800"}>Última tentativa em {data(p.rotina.tentativa)} · {p.rotina.sucesso?"Sucesso":"Falha"}</p>}
      </div>
      <div className="rounded-xl bg-slate-50 p-4"><b>Histórico no banco</b><p>Até 14 cópias diárias e 5 manuais. Baixe uma cópia para se proteger contra a perda do servidor.</p></div>
      <div className="rounded-xl bg-slate-50 p-4"><b>Recuperação isolada</b><p>O teste recria os dados em tabelas temporárias. As contas de login, senhas e sessões ficam fora da cópia.</p></div>
    </div>
    {ocupado&&<p role="status">Processando a cópia…</p>}
    {mensagem&&<p role="status" className="text-teal-800">{mensagem}</p>}
    {erro&&<p role="alert" className="text-red-800">{erro}</p>}
    {!p.copias.length&&<p>Ainda não há cópias para esta empresa.</p>}
    <div className="divide-y">
      {p.copias.map(c=><div key={c.id} className="py-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto"><b>{data(c.criada)} · {c.diaria?"Diária":"Manual"}</b>
            <p className="text-slate-600">{c.linhas.toLocaleString("pt-BR")} registros · {Math.ceil(c.bytes/1024)} KB</p></div>
          <span className={c.verificada?"text-teal-800":"text-slate-600"}>{c.verificada?"Teste aprovado em "+data(c.verificada):"Sem teste de restauração"}</span>
          <button className="btn" disabled={ocupado||!!alvo} onClick={()=>executar("testar",c)}>Testar restauração</button>
          <button className="btn" disabled={ocupado||!!alvo} onClick={()=>{selecionar(c.id);avisar("");informar("");}}>Baixar cópia</button>
        </div>
        {alvo===c.id&&<form className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4" onSubmit={e=>{
          e.preventDefault();
          const dados=new FormData(e.currentTarget);
          const senha=String(dados.get("senha"));
          if(senha!==dados.get("repetir")){avisar("As senhas devem ser iguais.");return;}
          e.currentTarget.reset();
          executar("baixar",c,senha);
        }}>
          <p>Crie uma senha exclusiva de pelo menos 12 caracteres. A criptografia ocorre neste navegador. Sem a senha, o arquivo não poderá ser recuperado.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <label>Senha da cópia<input className={campo} name="senha" required minLength={12} autoComplete="new-password" type="password"/></label>
            <label>Repetir senha<input className={campo} name="repetir" required minLength={12} autoComplete="new-password" type="password"/></label>
          </div>
          <button disabled={ocupado} className="btn btn-primary">Criptografar e baixar</button>
          <button disabled={ocupado} className="btn ml-2" type="button" onClick={()=>selecionar("")}>Cancelar</button>
        </form>}
      </div>)}
    </div>
  </section>;
}
