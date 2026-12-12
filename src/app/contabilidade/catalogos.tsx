"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { gruposDre } from "@/lib/financeiro";
import type { ContaGerencial } from "@/lib/dre-gerencial";
import type { CatalogosContabeis, CategoriaFinanceira, CentroCusto, Classificacao, ContaContabil, FormaPagamento } from "@/lib/contabilidade";

const abas = { centros:"Centros de custo", classes:"Classificações na DRE", categorias:"Categorias", formas:"Formas de pagamento" } as const;
const tabelas = { centros:"centros_custo", classes:"classificacoes_dre", categorias:"categorias_financeiras", formas:"formas_pagamento" } as const;
type Aba = keyof typeof abas;
type Registro = CategoriaFinanceira | CentroCusto | Classificacao | FormaPagamento;
const ehCentro = (item?: Registro): item is CentroCusto => Boolean(item && "classificacao_dre_id" in item);
const ehClasse = (item?: Registro): item is Classificacao => Boolean(item && "grupo" in item);
const ehForma = (item?: Registro): item is FormaPagamento => Boolean(item && "adquirente_id" in item);

export function Catalogos({ initial, contas, plano }: { initial: CatalogosContabeis; contas: ContaContabil[]; plano: ContaGerencial[] }) {
  const [aba,setAba] = useState<Aba>("centros");
  const [dados,setDados] = useState(initial);
  const [edicao,setEdicao] = useState<Registro | "novo">();
  const [vinculo,setVinculo] = useState("nenhum");
  const [salvando,setSalvando] = useState(false);
  const [erro,setErro] = useState("");
  const [aviso,setAviso] = useState("");
  const [compraEstoque,setCompraEstoque] = useState(false);
  const registro = edicao==="novo" ? undefined : edicao;
  const centro = ehCentro(registro) ? registro : undefined;
  const classe = ehClasse(registro) ? registro : undefined;
  const forma = ehForma(registro) ? registro : undefined;

  function editar(item?: Registro) {
    setErro("");setAviso("");
    setEdicao(item ?? "novo");
    setCompraEstoque(Boolean(item && "compra_estoque" in item && item.compra_estoque));
    setVinculo(ehForma(item)
      ? item.adquirente_id ? "adquirente" : item.conta_financeira_id ? "conta" : "nenhum" : "nenhum");
  }

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nome = String(form.get("nome") ?? "").trim();
    if (!nome) { setErro("Informe o nome."); return; }
    const ativo = form.has("ativo");
    const values = {
      nome, ativo,
      ...(!registro && aba!=="classes" ? { codigo:nome } : {}),
      ...(aba==="centros" ? { classificacao_dre_id:form.get("classificacao") || null } : {}),
      ...(aba==="classes" ? {
        grupo:String(form.get("contaGerencial")).startsWith("2.") ? "impostos" : classe?.grupo ?? "administrativo",
        conta_gerencial:form.get("contaGerencial") || null,
      } : {}),
      ...(aba==="categorias" ? {
        conta_gerencial:compraEstoque ? null : form.get("contaGerencial") || null,
        compra_estoque:compraEstoque,
      } : {}),
      ...(aba==="formas" ? {
        conta_financeira_id:vinculo==="conta" ? form.get("conta") || null : null,
        adquirente_id:vinculo==="adquirente" ? form.get("adquirente") || null : null,
      } : {}),
    };
    setSalvando(true);setErro("");setAviso("");
    try {
      const table = createClient().from(tabelas[aba]);
      const mutation = registro ? table.update(values).eq("id",registro.id) : table.insert(values);
      const {data,error} = await mutation.select().single();
      if (error || !data) {
        setErro(error?.code==="23505" ? "Já existe um cadastro com esse nome." : error?.message ?? "Cadastro não confirmado.");
        return;
      }
      setDados(current => ({
        ...current,
        [aba]:[...current[aba].filter(item=>item.id!==data.id),data].sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR")),
      }));
      setEdicao(undefined);setAviso("Cadastro salvo.");
    } catch { setErro("Falha ao salvar. Confira a conexão."); }
    finally { setSalvando(false); }
  }

  function descrever(item: Registro) {
    if ("conta_gerencial" in item && item.conta_gerencial) {
      const conta = plano.find(c=>c.codigo===item.conta_gerencial);
      if (conta) return `${conta.codigo} ${conta.nome}`;
    }
    if ("compra_estoque" in item && item.compra_estoque) return "Compra para estoque";
    if (ehClasse(item)) return gruposDre[item.grupo];
    if (ehCentro(item)) return dados.classes.find(c=>c.id===item.classificacao_dre_id)?.nome ?? "Sem classificação padrão";
    if (!ehForma(item)) return "";
    if (item.adquirente_id) return initial.adquirentes.find(a=>a.id===item.adquirente_id)?.nome ?? "Adquirente";
    return contas.find(c=>c.id===item.conta_financeira_id)?.nome ?? "Conta escolhida na baixa";
  }

  return <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
    <nav className="flex flex-wrap gap-2" aria-label="Cadastros contábeis">
      {(Object.keys(abas) as Aba[]).map(id=><button type="button" key={id} aria-pressed={aba===id}
        disabled={salvando} className={aba===id?"btn btn-primary":"btn"} onClick={()=>{
          setAba(id);setEdicao(undefined);setErro("");setAviso("");
        }}>{abas[id]}</button>)}
      <Link href="#adquirentes" className="btn">Adquirentes</Link>
    </nav>
    <button type="button" className="btn btn-primary" onClick={()=>editar()} disabled={salvando}>Novo cadastro</button>
    {edicao && <form key={registro?.id ?? aba} className="grid gap-3 rounded-xl border p-4 md:grid-cols-2" onSubmit={salvar}>
      <label className="grid gap-1">Nome<input className="input" name="nome" maxLength={120} required defaultValue={registro?.nome} /></label>
      {aba==="centros" && <label className="grid gap-1">Classificação padrão na DRE
        <select className="input" name="classificacao" defaultValue={centro?.classificacao_dre_id ?? ""}>
          <option value="">Escolher no lançamento</option>
          {dados.classes.filter(item=>item.ativo||item.id===centro?.classificacao_dre_id)
            .map(item=><option key={item.id} value={item.id}>{item.nome}</option>)}
        </select></label>}
      {aba==="categorias" && <label className="flex items-center gap-2">
        <input type="checkbox" checked={compraEstoque} onChange={e=>setCompraEstoque(e.target.checked)} />
        Compra para estoque
      </label>}
      {(aba==="classes" || aba==="categorias") && <label className="grid gap-1">Conta analítica na DRE
        <select className="input" name="contaGerencial" required={aba==="classes"} disabled={aba==="categorias" && compraEstoque}
          defaultValue={registro && "conta_gerencial" in registro ? registro.conta_gerencial ?? "" : ""}>
          <option value="">Selecione uma conta</option>
          {plano.filter(item=>item.analitica && (aba==="categorias" || !/^(1\.|5\.01\.|6\.01\.)/.test(item.codigo)))
            .map(item=><option key={item.codigo} value={item.codigo}>{item.codigo} {item.nome}</option>)}
        </select></label>}
      {aba==="formas" && <>
        <label className="grid gap-1">Vínculo<select className="input" value={vinculo} onChange={e=>setVinculo(e.target.value)}>
          <option value="nenhum">Conta escolhida na baixa</option><option value="conta">Conta financeira padrão</option>
          <option value="adquirente">Adquirente de cartão</option>
        </select></label>
        {vinculo==="conta" && <label className="grid gap-1">Conta financeira<select className="input" name="conta" required defaultValue={forma?.conta_financeira_id ?? ""}>
          <option value="">Selecione</option>{contas.filter(c=>c.ativo||c.id===forma?.conta_financeira_id)
            .map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}
        </select></label>}
        {vinculo==="adquirente" && <label className="grid gap-1">Adquirente<select className="input" name="adquirente" required defaultValue={forma?.adquirente_id ?? ""}>
          <option value="">Selecione</option>{initial.adquirentes.filter(a=>a.ativo||a.id===forma?.adquirente_id)
            .map(a=><option key={a.id} value={a.id}>{a.nome} · {contas.find(c=>c.id===a.conta_financeira_id)?.nome ?? "Sem conta"}</option>)}
        </select></label>}
      </>}
      <label className="flex items-center gap-2"><input type="checkbox" name="ativo" defaultChecked={registro?.ativo ?? true} /> Ativo</label>
      <div className="flex gap-2 md:col-span-2"><button className="btn btn-primary" disabled={salvando}>Salvar</button>
        <button type="button" className="btn" disabled={salvando} onClick={()=>setEdicao(undefined)}>Cancelar</button></div>
    </form>}
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
    {aviso && <p role="status" className="text-emerald-800">{aviso}</p>}
    <ul className="divide-y">
      {dados[aba].map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div><strong>{item.nome}</strong><p className="text-sm text-slate-600">
          {aba !== "categorias" && <>{descrever(item)} · </>}{item.ativo ? "Ativo" : "Inativo"}
        </p></div>
        <button type="button" className="btn" disabled={salvando} onClick={()=>editar(item)}>Editar</button>
      </li>)}
    </ul>
  </section>;
}
