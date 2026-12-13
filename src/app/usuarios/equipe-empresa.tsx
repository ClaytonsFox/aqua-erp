"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { perfis, type Perfil } from "@/lib/acesso";

type Membro = { id: string; nome: string; nivel_acesso: Perfil; status: string };
type Local = { id?: string; nome: string; base: Perfil; permissoes: string[] };
type Painel = { versao: string; perfis: Local[]; equipe: {id:string; perfil:string|null; base:Perfil; ativo:boolean}[] };

const grupos = [
  ["Comercial", {parceiros:"Clientes e fornecedores",crm:"CRM e pós-venda",vendas:"Vendas, itens e pré-vendas",confirmar:"Confirmar vendas",cancelar:"Cancelar vendas"}],
  ["Estoque", {produtos:"Produtos e faixas de preço",estoque:"Movimentos e lotes",compras:"Registro de compras",perdas:"Perdas",expedicao:"Fila de expedição"}],
  ["Financeiro", {titulos:"Títulos",baixas:"Baixas e estornos",transferencias:"Transferências",conciliacao:"Extratos e conciliação",cadastro_financeiro:"Cadastros financeiros e DRE"}],
  ["Exclusões", {excluir:"Excluir registros nas operações marcadas"}],
] as const;

const modelos: Record<string,Local> = {
  "Vendas": {nome:"Vendas",base:"comercial",permissoes:["parceiros","crm","vendas","confirmar"]},
  "Expedição": {nome:"Expedição",base:"estoque",permissoes:["expedicao"]},
  "Estoque": {nome:"Estoque",base:"estoque",permissoes:["produtos","estoque","perdas"]},
  "Financeiro": {nome:"Financeiro",base:"financeiro",permissoes:["titulos","baixas","conciliacao"]},
  "Gerência": {nome:"Gerência",base:"operador",permissoes:grupos.slice(0,3).flatMap(([,ops])=>Object.keys(ops))},
};
const campo="rounded-lg border border-slate-300 bg-white p-2 text-sm";
const botao="rounded-lg bg-teal-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
const vazio:Local={nome:"",base:"comercial",permissoes:[]};

export function EquipeEmpresa({ membros, usuario, painel }: { membros: Membro[]; usuario: string; painel:Painel }) {
  const [editor, editar] = useState<Local|null>(null);
  const [ocupado, ocupar] = useState(false);
  const [erro, avisar] = useState("");
  const [escolhas, escolher] = useState<Record<string,string>>({});
  const [remover, confirmar] = useState<string>();
  function abrir(p: Local|null) { editar(p); confirmar(undefined); avisar(""); }
  async function salvar(acao:string,dados:object) {
    if(ocupado) return;
    ocupar(true);
    avisar("");
    try {
      const {error}=await createClient().rpc("gerir_perfil_local",{p_versao:painel.versao,p_acao:acao,p_dados:dados});
      if(error) {
        avisar(error.code==="23505" ? "Já existe um perfil com este nome." : "Não foi possível salvar. Confira as áreas autorizadas da conta e atualize a página.");
        ocupar(false);
        return;
      }
      window.location.reload();
    } catch { avisar("Falha de conexão. Atualize a página para conferir o resultado."); ocupar(false); }
  }
  return <div className="max-w-5xl space-y-6">
    <section className="space-y-4 rounded-xl border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Perfis personalizados</h2>
        <button className={botao} disabled={ocupado||!!editor} onClick={()=>abrir(vazio)}>+ Novo perfil</button>
      </div>
      <p className="text-sm text-slate-600">O perfil base define o que a equipe pode consultar. As permissões abaixo limitam as alterações dentro das áreas já autorizadas.</p>
      {!painel.perfis.length && !editor && <p className="rounded-lg bg-slate-50 p-4 text-sm">Nenhum perfil personalizado nesta empresa. Use um modelo ou crie o seu.</p>}
      {!editor && painel.perfis.map(p=>{
        const total=painel.equipe.filter(m=>m.perfil===p.id).length;
        return <div key={p.id} className="flex flex-wrap items-center gap-3 border-t pt-3">
          <div className="mr-auto"><b>{p.nome}</b><p className="text-sm text-slate-600">{perfis[p.base].nome} · {total} vínculo(s) · {p.permissoes.length} permissões</p></div>
          <button disabled={ocupado} className={campo} onClick={()=>abrir(p)}>Editar</button>
          {!total && <button disabled={ocupado} className="text-sm text-red-800" onClick={()=>remover===p.id?salvar("remover",{id:p.id}):confirmar(p.id)}>{remover===p.id?"Confirmar remoção":"Remover"}</button>}
        </div>;
      })}
      {editor && <form className="space-y-4 border-t pt-4" onSubmit={e=>{e.preventDefault();salvar("salvar",editor)}}>
        {!editor.id && <div className="flex flex-wrap items-center gap-2 text-sm">Usar modelo
          {Object.entries(modelos).map(([k,v])=><button type="button" key={k} className={campo} onClick={()=>editar(v)}>{k}</button>)}</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">Nome do perfil<input required minLength={2} maxLength={60} className={campo} value={editor.nome} onChange={e=>editar({...editor,nome:e.target.value})}/></label>
          <label className="grid gap-1 text-sm">Perfil base<select disabled={!!editor.id} className={campo} value={editor.base} onChange={e=>editar({...editor,base:e.target.value as Perfil,permissoes:[]})}>
            {(["comercial","estoque","financeiro","operador"] as const).map(k=><option key={k} value={k}>{perfis[k].nome}</option>)}</select></label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {grupos.map(([nome,ops])=><fieldset key={nome} className="space-y-2 rounded-lg bg-slate-50 p-4">
            <legend className="font-semibold">{nome}</legend>
            {Object.entries(ops).map(([k,label])=><label key={k} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-teal-700" checked={editor.permissoes.includes(k)}
                onChange={e=>editar({...editor,permissoes:e.target.checked?[...editor.permissoes,k]:editor.permissoes.filter(x=>x!==k)})}/>{label}</label>)}
          </fieldset>)}
        </div>
        <p className="text-sm text-slate-600">Uma operação integrada pode exigir várias permissões. Para confirmar pedidos, marque também vendas. Para registrar baixas, marque títulos. As mudanças valem para todos os usuários deste perfil.</p>
        <div className="flex gap-3"><button disabled={ocupado||editor.nome.trim().length<2} className={botao}>Salvar perfil</button>
          <button disabled={ocupado} type="button" className={campo} onClick={()=>abrir(null)}>Cancelar</button></div>
      </form>}
    </section>
    {erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{erro}</p>}
    <section className="rounded-xl border bg-white p-5">
      <h2 className="mb-3 text-lg font-semibold">Equipe da empresa</h2>
      {membros.map(m=>{
        const vinculo=painel.equipe.find(v=>v.id===m.id);
        const local=painel.perfis.find(p=>p.id===vinculo?.perfil);
        const atual=local?.id??m.nivel_acesso;
        const valor=escolhas[m.id]??atual;
        const personalizado=painel.perfis.find(p=>p.id===valor);
        return <div key={m.id} className="flex flex-wrap items-center gap-3 border-t py-3">
          <div className="mr-auto"><strong>{m.nome}{m.id===usuario&&" (você)"}</strong>
            <p className="text-sm text-slate-600">{m.status} · {local?.nome??perfis[m.nivel_acesso]?.nome}</p></div>
          {m.id!==usuario && m.nivel_acesso!=="administrador" && m.status==="ativo" && vinculo?.ativo && <>
            <select className={campo} aria-label={"Perfil de "+m.nome} disabled={ocupado||!!editor} value={valor} onChange={e=>escolher({...escolhas,[m.id]:e.target.value})}>
              <optgroup label="Padrão">{Object.entries(perfis).filter(([id])=>id!=="administrador").map(([id,p])=><option key={id} value={id}>{p.nome}</option>)}</optgroup>
              <optgroup label="Personalizados">{painel.perfis.map(p=><option key={p.id} value={p.id}>{p.nome}</option>)}</optgroup>
            </select>
            <button className={botao} disabled={ocupado||!!editor||atual===valor} onClick={()=>salvar("atribuir",{membro:m.id,id:personalizado?.id,base:personalizado?.base??valor})}>Salvar acesso</button>
          </>}
        </div>;
      })}
    </section>
  </div>;
}
