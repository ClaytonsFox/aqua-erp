"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Building2, CircleDollarSign, History, Link2, Plus, Search, Users, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { perfis, type Perfil } from "@/lib/acesso";

type Empresa = { id:string; codigo:string; nome:string; ativa:boolean; plano:string; inicio:string; fim:string|null; suspensa:boolean };
type Plano = { codigo:string; nome:string; mensalidade:number; limite:number|null; ativo:boolean };
type Usuario = { id:string; nome:string; email:string; nivel_acesso:Perfil; status:string; protegido:boolean; confirmado:boolean };
type Vinculo = { empresa_id:string; usuario_id:string; perfil:Perfil; ativo:boolean };
type Evento = { id:number; instante:string; operador:string; acao:string; alvo:string };
type Dados = { hoje:string; versao:string; empresas:Empresa[]; planos:Plano[]; usuarios:Usuario[]; vinculos:Vinculo[]; eventos:Evento[] };
type Edicao = { tipo:"empresa"|"situacao"|"assinatura"|"plano"|"conta"|"vinculo"; empresa?:Empresa; plano?:Plano; usuario?:Usuario; vinculo?:Vinculo };

const abas = [
  ["Empresas",Building2],["Contas",Users],["Vínculos",Link2],["Planos",CircleDollarSign],["Histórico",History],
] as const;
const rotulos:Record<string,string> = { empresa:"Nova empresa",situacao:"Situação da empresa",assinatura:"Assinatura",plano:"Plano",conta:"Acesso global",vinculo:"Vínculo" };
const reais = new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
const dataBR = (d:string) => d.split("-").reverse().join("/");
const campo = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal disabled:bg-slate-100";
const grupo = "flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 last:border-0";
function situacao(e:Empresa, hoje:string) {
  if (!e.ativa) return "Bloqueada";
  if (e.suspensa) return "Suspensa";
  if (e.inicio > hoje) return "Agendada";
  return e.fim && e.fim < hoje ? "Vencida" : "Ativa";
}
function Selo({texto,ok}:{texto:string;ok:boolean}) {
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${ok ? "bg-teal-50 text-teal-900" : "bg-amber-100 text-amber-950"}`}>{texto}</span>;
}

export function Painel({inicial}:{inicial:Dados}) {
  const [dados,atualizar]=useState(inicial);
  const [aba,abrir]=useState(0);
  const [busca,filtrar]=useState("");
  const [edicao,editar]=useState<Edicao|null>(null);
  const [mensagem,avisar]=useState("");
  const empresa=(id:string)=>dados.empresas.find(e=>e.id===id);
  const conta=(id:string)=>dados.usuarios.find(u=>u.id===id);
  const inclui=(...partes:(string|undefined)[])=>partes.join(" ").toLocaleLowerCase("pt-BR").includes(busca.trim().toLocaleLowerCase("pt-BR"));
  const ativas=dados.empresas.filter(e=>situacao(e,dados.hoje)==="Ativa").length;
  const pendentes=dados.usuarios.filter(u=>u.status!=="ativo").length;
  const linhas=[
    dados.empresas.filter(e=>inclui(e.nome,e.codigo,e.plano,situacao(e,dados.hoje))).map(e=>{
      const estado=situacao(e,dados.hoje);
      const plano=dados.planos.find(p=>p.codigo===e.plano);
      const usados=dados.vinculos.filter(v=>v.empresa_id===e.id&&v.ativo).length;
      return <li className={grupo} key={e.id}>
        <div className="min-w-0 flex-1 basis-52 break-words">
          <span className="text-xs font-bold text-teal-800">{e.codigo}</span>
          <h3 className="my-1 font-bold">{e.nome}</h3>
          <Selo texto={estado} ok={estado==="Ativa"}/>
        </div>
        <div className="min-w-44 flex-1 text-sm text-slate-600">
          <b>{plano?.nome}</b><p>{dataBR(e.inicio)} até {e.fim?dataBR(e.fim):"prazo indeterminado"}</p>
          <p>{usados} de {plano?.limite??"∞"} usuários</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={()=>editar({tipo:"vinculo",empresa:e})}>Vincular</button>
          <button className="btn" onClick={()=>editar({tipo:"assinatura",empresa:e})}>Assinatura</button>
          <button className="btn" onClick={()=>editar({tipo:"situacao",empresa:e})}>{e.ativa?"Bloquear":"Desbloquear"}</button>
        </div>
      </li>;
    }),
    dados.usuarios.filter(u=>inclui(u.nome,u.email,u.status)).map(u=><li key={u.id} className={grupo}>
      <div className="min-w-0 flex-1 basis-52 break-words"><strong>{u.nome}</strong><p className="text-sm text-slate-600">{u.email}</p></div>
      <span className="text-sm">{perfis[u.nivel_acesso].nome}</span>
      <Selo ok={u.status==="ativo"} texto={u.protegido?"Gestor SaaS":u.status==="ativo"?"Ativa":u.confirmado?"Inativa":"E-mail pendente"}/>
      {!u.protegido && <button className="btn" onClick={()=>editar({tipo:"conta",usuario:u})}>Gerenciar</button>}
    </li>),
    dados.vinculos.filter(v=>inclui(empresa(v.empresa_id)?.nome,empresa(v.empresa_id)?.codigo,conta(v.usuario_id)?.nome,conta(v.usuario_id)?.email)).map(v=>{
      const e=empresa(v.empresa_id),u=conta(v.usuario_id);
      return <li key={v.empresa_id+v.usuario_id} className={grupo}>
        <div className="min-w-0 flex-1 basis-52 break-words"><strong>{e?.codigo} · {e?.nome}</strong><p className="text-sm">{u?.nome} · {u?.email}</p></div>
        <span>{perfis[v.perfil].nome}</span><Selo ok={v.ativo} texto={v.ativo?"Ativo":"Bloqueado"}/>
        {e&&u&&<button className="btn" onClick={()=>editar({tipo:"vinculo",empresa:e,usuario:u,vinculo:v})}>Editar vínculo</button>}
      </li>;
    }),
    dados.planos.filter(p=>inclui(p.codigo,p.nome)).map(p=><li key={p.codigo} className={grupo}>
      <div className="flex-1 basis-48"><strong>{p.nome}</strong><p className="text-sm">{p.codigo} · {p.limite??"Sem limite de"} usuários</p></div>
      <b>{reais.format(p.mensalidade)}/mês</b><Selo ok={p.ativo} texto={p.ativo?"Disponível":"Fora do catálogo"}/>
      <button className="btn" onClick={()=>editar({tipo:"plano",plano:p})}>Editar plano</button>
    </li>),
    dados.eventos.filter(v=>inclui(rotulos[v.acao],v.alvo,conta(v.operador)?.nome)).map(v=><li key={v.id} className={grupo}>
      <div><b>{rotulos[v.acao]}</b> · {conta(v.alvo)?.nome??v.alvo}<p className="text-sm text-slate-600">Por {conta(v.operador)?.nome}</p></div>
      <time>{new Date(v.instante).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}</time>
    </li>)
  ][aba];
  return <main className="min-h-screen bg-slate-50 text-slate-900">
    <header className="bg-[#073b34] text-white">
      <div className="mx-auto max-w-6xl px-5 py-7">
        <Link prefetch={false} className="inline-flex items-center gap-2 text-sm text-teal-100" href="/selecionar-empresa"><ArrowLeft size={16}/> Voltar ao AquaERP</Link>
        <h1 className="mt-4 text-3xl font-bold">Administração SaaS</h1>
        <p className="mt-2 text-sm text-teal-100">Ambiente de testes · Valores informativos, sem cobrança automática</p>
      </div>
    </header>
    <div className="mx-auto max-w-6xl space-y-5 px-5 py-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {["Empresas ativas","Sem acesso","Contas inativas","Vínculos ativos"].map((nome,i)=><div key={nome} className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-600">{nome}</p><strong className="text-2xl text-teal-900">{[ativas,dados.empresas.length-ativas,pendentes,dados.vinculos.filter(v=>v.ativo).length][i]}</strong>
        </div>)}
      </div>
      <nav aria-label="Administração SaaS" className="flex flex-wrap gap-2">
        {abas.map(([nome,Icone],i)=><button aria-pressed={aba===i} key={nome} onClick={()=>{abrir(i);filtrar("");avisar("");}}
          className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${i===aba?"bg-teal-800 text-white":"bg-white text-slate-700 hover:bg-teal-50"}`}><Icone size={17}/>{nome}</button>)}
      </nav>
      {mensagem&&<p role="status" className="rounded-xl bg-teal-100 p-3">{mensagem}</p>}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className={grupo}>
          <h2 className="text-lg font-bold">{abas[aba][0]}</h2>
          <label className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2"><Search size={16}/><input className="min-w-0 text-sm" aria-label="Pesquisar" value={busca} placeholder="Pesquisar" onChange={e=>filtrar(e.target.value)}/></label>
          {[0,2,3].includes(aba)&&<button className="btn btn-primary" onClick={()=>editar({tipo:aba===0?"empresa":aba===2?"vinculo":"plano"})}><Plus size={16}/>{aba===0?"Nova empresa":aba===2?"Novo vínculo":"Novo plano"}</button>}
        </div>
        {aba===1&&<p className="p-4 text-sm text-slate-600">O usuário solicita a conta no login. Após a confirmação do e-mail, ative a conta e crie o vínculo com a empresa.</p>}
        {aba===4&&<p className="p-4 text-sm text-slate-600">Últimas 30 alterações do painel · Horário de Brasília</p>}
        {linhas.length?<ul>{linhas}</ul>:<p className="p-8 text-center text-slate-500">Nenhum registro encontrado.</p>}
      </section>
    </div>
    {edicao&&<Editor edicao={edicao} dados={dados} fechar={()=>editar(null)} salvo={novo=>{
      editar(null);filtrar("");
      if(novo) atualizar(novo);
      avisar(!novo?"Alteração salva. Recarregue a página para atualizar os dados.":edicao.tipo==="empresa"?"Empresa cadastrada. Use Vincular para liberar o acesso da equipe.":"Alteração salva.");
    }}/>}
  </main>;
}

function Editor({edicao,dados,fechar,salvo}:{edicao:Edicao;dados:Dados;fechar:()=>void;salvo:(novo:Dados|null)=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  useEffect(()=>{modal.current?.showModal();},[]);
  const {tipo,empresa:e,plano:p,usuario:u,vinculo:v}=edicao;
  const [id,selecionar]=useState(e?.id??dados.empresas[0]?.id);
  const [erro,avisar]=useState("");
  const [ocupado,aguardar]=useState(false);
  const disponiveis=dados.usuarios.filter(user=>user.status==="ativo"&&!dados.vinculos.some(link=>link.usuario_id===user.id&&link.empresa_id===id));
  async function enviar(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const payload:Record<string,unknown>=Object.fromEntries(form);
    if(tipo==="plano") payload.novo=!p;
    if(tipo==="situacao") payload.ativo=!e?.ativa;
    if(e) payload.empresa=e.id;
    if(u) payload.usuario=u.id;
    if(v) payload.anterior=v.perfil;
    aguardar(true);
    avisar("");
    const db=createClient();
    try {
      const {error}=await db.rpc("salvar_saas",{p_versao:dados.versao,p_acao:tipo,p_dados:payload});
      if(error){
        avisar(error.code==="P0001"?error.message:error.code==="23505"?"Já existe um registro com este nome ou código.":"Confira os dados e atualize o painel antes de tentar novamente.");
        aguardar(false);
        return;
      }
    } catch {
      avisar("Falha de conexão. Recarregue a página para conferir se a alteração foi salva.");
      aguardar(false);
      return;
    }
    const {data}=await db.rpc("painel_saas");
    salvo(data);
  }

  return <dialog ref={modal} onCancel={ev=>{ev.preventDefault();if(!ocupado) fechar();}} aria-labelledby="titulo-editor"
    className="m-auto max-h-[92vh] w-[min(92vw,30rem)] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50">
    <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold" id="titulo-editor">{rotulos[tipo]}</h2>
      <button aria-label="Fechar" disabled={ocupado} onClick={fechar}><X/></button>
    </div>
    {e&&<p className="mb-3 text-teal-900">{e.codigo} · {e.nome}</p>}
    {u&&<p className="mb-3 break-words text-sm">{u.nome} · {u.email}</p>}
    <form onSubmit={enviar}>
      <fieldset disabled={ocupado} className="grid gap-4 text-sm font-semibold">
        {(tipo==="empresa"||tipo==="plano")&&<label>Nome<input className={campo} name="nome" required minLength={2} maxLength={150} defaultValue={p?.nome}/></label>}
        {tipo==="plano"&&<>
          <label>Código<input className={campo} name="plano" required pattern="[A-Za-z0-9_\-]{2,32}" defaultValue={p?.codigo} readOnly={!!p}/></label>
          <label>Mensalidade em reais<input type="number" className={campo} min="0" max="9999999999.99" step="0.01" name="mensalidade" required defaultValue={p?.mensalidade??0}/></label>
          <label>Limite de usuários<input type="number" className={campo} min={1} max={100000} name="limite" placeholder="Sem limite" defaultValue={p?.limite??""}/></label>
          <p className="font-normal">Retirar do catálogo mantém as assinaturas existentes. Valores e limites alterados se aplicam a todas as empresas do plano.</p>
        </>}
        {(tipo==="empresa"||tipo==="assinatura")&&<>
          <label>Plano<select required className={campo} name="plano" defaultValue={e?.plano??""}>
            <option value="" disabled>Escolha o plano</option>
            {dados.planos.filter(plan=>plan.ativo||plan.codigo===e?.plano).map(plan=><option key={plan.codigo} value={plan.codigo}>{plan.nome} · {reais.format(plan.mensalidade)}</option>)}
          </select></label>
          <label>Início<input required className={campo} type="date" name="inicio" defaultValue={e?.inicio??dados.hoje}/></label>
          <label>Último dia de acesso (opcional)<input className={campo} type="date" name="fim" defaultValue={e?.fim??""}/></label>
        </>}
        {tipo==="vinculo"&&!v&&<>
          {!e&&<label>Empresa<select required name="empresa" className={campo} value={id} onChange={ev=>selecionar(ev.target.value)}>
            {dados.empresas.map(emp=><option key={emp.id} value={emp.id}>{emp.codigo} · {emp.nome}</option>)}
          </select></label>}
          <label>Conta<select key={id} name="usuario" className={campo} required defaultValue="">
            <option value="" disabled>{disponiveis.length?"Selecione uma conta":"Nenhuma conta ativa sem vínculo"}</option>
            {disponiveis.map(user=><option key={user.id} value={user.id}>{user.nome} · {user.email}</option>)}
          </select></label>
          {!disponiveis.length&&<p className="font-normal">Para reativar um vínculo, use a aba Vínculos. Para adicionar outra pessoa, ative a conta após a solicitação pelo login.</p>}
        </>}
        {(tipo==="vinculo"||tipo==="conta")&&<label>{tipo==="conta"?"Perfil máximo da conta":"Perfil nesta empresa"}<select name="perfil" className={campo} defaultValue={v?.perfil??u?.nivel_acesso??"basico"}>
          {Object.entries(perfis).map(([key,perfil])=><option value={key} key={key}>{perfil.nome}</option>)}
        </select></label>}
        {tipo==="conta"&&<p className="font-normal">{u?.confirmado?"O bloqueio impede o acesso a todas as empresas. O perfil Administrador não concede gestão do SaaS.":"A ativação exige a confirmação do e-mail."}</p>}
        {tipo==="situacao"&&<p className="font-normal">{e?.ativa?"O bloqueio impede o acesso de toda a equipe a esta empresa. Os dados serão preservados.":"A liberação exige assinatura vigente e vínculos ativos."}</p>}
        {(tipo==="plano"||tipo==="assinatura"||tipo==="conta"||v)&&<label>Situação
          <select name="ativo" className={campo} defaultValue={String(tipo==="plano"?p?.ativo??true:tipo==="assinatura"?!e?.suspensa:tipo==="conta"?u?.status==="ativo":v?.ativo)}>
            <option value="true" disabled={tipo==="conta"&&!u?.confirmado}>{tipo==="plano"?"Disponível":"Ativo"}</option>
            <option value="false">{tipo==="plano"?"Fora do catálogo":tipo==="assinatura"?"Suspensa":"Bloqueado"}</option>
          </select>
        </label>}
        {tipo==="vinculo"&&!v&&<input type="hidden" name="ativo" value="true"/>}
        {erro&&<p role="alert" className="text-red-700">{erro}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={fechar}>Cancelar</button>
          <button className="btn btn-primary" disabled={tipo==="vinculo"&&!v&&!disponiveis.length}>{ocupado?"Salvando…":tipo==="situacao"?(e?.ativa?"Confirmar bloqueio":"Desbloquear"):"Salvar"}</button>
        </div>
      </fieldset>
    </form>
  </dialog>;
}
