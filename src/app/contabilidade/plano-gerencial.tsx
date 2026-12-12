"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { categoriasEstoque } from "@/lib/categorias-estoque";
import type { ContaGerencial } from "@/lib/dre-gerencial";

type Centro = { id:string; nome:string };
type Mapa = { categoria:string; receita:string; cmv:string; centro_id:string };
type Produto = { id:string; nome:string; categoria:string; dre_receita:string|null; dre_cmv:string|null; dre_centro_id:string|null };
type Props = { initial:ContaGerencial[]; centros:Centro[]; mapas:Mapa[]; produtos:Produto[] };

export function PlanoGerencial({ initial, centros, mapas, produtos }: Props) {
  const [contas,setContas] = useState(initial);
  const [ocupado,setOcupado] = useState(false);
  const [aviso,setAviso] = useState("");
  const [erro,setErro] = useState("");
  const [chave,setChave] = useState("");
  const [mapeamentos,setMapeamentos] = useState(mapas);
  const [listaProdutos,setListaProdutos] = useState(produtos);
  const [produtoId,setProdutoId] = useState("");
  const [padrao,setPadrao] = useState(false);
  const produto = listaProdutos.find(item=>item.id===produtoId);
  const mapa = mapeamentos.find(item=>item.categoria===(produto?.categoria ?? chave));

  async function salvar(event: FormEvent<HTMLFormElement>, conta?: ContaGerencial) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nome = String(form.get("nome") ?? "").trim();
    const vinculo = { categoria:chave, receita:String(form.get("receita") ?? ""),
      cmv:String(form.get("cmv") ?? ""), centro_id:String(form.get("centro") ?? "") };
    setOcupado(true);
    setErro("");
    setAviso("");
    try {
      const db = createClient();
      const { error } = conta
        ? await db.from("plano_contas_gerencial").update({nome}).eq("codigo",conta.codigo).select("codigo").single()
        : produto ? await db.rpc("configurar_dre_produto", {
          p_produto:produto.id, p_receita:padrao ? null : vinculo.receita,
          p_cmv:padrao ? null : vinculo.cmv, p_centro:padrao ? null : vinculo.centro_id,
        })
        : await db.from("classificacao_produto_dre").upsert(vinculo).select("categoria").single();
      if (error) throw new Error(error.message);
      if (conta) setContas(atual=>atual.map(item=>item.codigo===conta.codigo ? {...item,nome} : item));
      else if (produto) setListaProdutos(atual=>atual.map(item=>item.id===produto.id ? {
        ...item,dre_receita:padrao ? null : vinculo.receita,dre_cmv:padrao ? null : vinculo.cmv,
        dre_centro_id:padrao ? null : vinculo.centro_id,
      } : item));
      else setMapeamentos(atual=>[...atual.filter(item=>item.categoria!==chave),vinculo]);
      setAviso("Alteração salva.");
    } catch (failure) {
      setErro(failure instanceof Error ? failure.message : "Falha ao salvar.");
    } finally {
      setOcupado(false);
    }
  }

  function arvore(pai: string | null) {
    return <ul className="space-y-2 pl-4">{contas.filter(conta=>conta.pai_codigo===pai).map(conta=><li key={conta.codigo}>
      <details>
        <summary className="cursor-pointer">{conta.codigo} {conta.nome} <span className="text-xs text-slate-600">
          {conta.analitica ? "Analítica" : "Sintética"}</span></summary>
        <form onSubmit={e=>salvar(e,conta)} className="my-2 flex flex-wrap items-end gap-2">
          <label className="grid gap-1">Nome da conta<input name="nome" required maxLength={120} className="input" defaultValue={conta.nome} /></label>
          <button className="btn" disabled={ocupado}>Salvar nome</button>
        </form>
        {!conta.analitica && arvore(conta.codigo)}
      </details>
    </li>)}</ul>;
  }

  return <section className="space-y-4 rounded-xl bg-white p-5 shadow-sm">
    <h2 className="text-xl font-semibold">Plano de Contas Gerencial</h2>
    {arvore(null)}
    <h3 className="text-lg font-semibold">Classificação de produtos</h3>
    <label className="grid max-w-sm gap-1">Categoria do estoque<select className="input" value={chave} disabled={ocupado} onChange={e=>{setChave(e.target.value);setProdutoId("");setPadrao(false);}}>
      <option value="">Selecione</option>
      {Object.entries(categoriasEstoque).map(([codigo,nome])=><option key={codigo} value={codigo}>{nome}</option>)}
    </select></label>
    <label className="grid max-w-sm gap-1">Produto<select className="input" value={produtoId} disabled={ocupado} onChange={e=>{
      const id=e.target.value;
      setProdutoId(id);
      setChave("");
      setPadrao(Boolean(id && !listaProdutos.find(p=>p.id===id)?.dre_receita));
    }}>
      <option value="">Selecione para personalizar</option>
      {listaProdutos.map(item=><option key={item.id} value={item.id}>{item.nome}</option>)}
    </select></label>
    {produto && <label className="flex items-center gap-2"><input type="checkbox" checked={padrao}
      onChange={e=>setPadrao(e.target.checked)} /> Usar a classificação da categoria</label>}
    {(chave || produto) && <form key={produtoId || chave} onSubmit={salvar} className="grid items-end gap-3 lg:grid-cols-4">
      {(["receita","cmv"] as const).map(campo=><label key={campo} className="grid gap-1">
        {campo==="receita" ? "Conta de receita" : "Conta de CMV"}
        <select className="input" name={campo} required disabled={padrao}
          defaultValue={(campo==="receita" ? produto?.dre_receita : produto?.dre_cmv) ?? mapa?.[campo] ?? ""}>
          <option value="">Selecione</option>
          {contas.filter(c=>c.analitica && c.pai_codigo===(campo==="receita" ? "1" : "3") && c.codigo!=="3.04")
            .map(c=><option key={c.codigo} value={c.codigo}>{c.codigo} {c.nome}</option>)}
        </select>
      </label>)}
      <label className="grid gap-1">Centro de custo<select name="centro" required disabled={padrao} className="input"
        defaultValue={produto?.dre_centro_id ?? mapa?.centro_id ?? ""}>
        <option value="">Selecione</option>
        {centros.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}
      </select></label>
      <button className="btn btn-primary" disabled={ocupado}>Salvar classificação</button>
    </form>}
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
    {aviso && <p role="status">{aviso}</p>}
  </section>;
}
