"use client";

import { useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Evento = {
  id:string; instante:string; modulo:string; tabela:string; acao:string; registro:string|null;
  nome:string; autor:string|null; referencia:string|null; legado:boolean;
  mudancas:Record<string,[unknown,unknown]|null>;
};
type Painel = { empresa:string; autores:{id:string;nome:string}[]; eventos:Evento[] };
const modulos=["Cadastros","CRM","Vendas","Expedição","Estoque","Compras","Financeiro","Conciliação","Configurações","Acessos","Backups"];
const acoes:Record<string,string>={testar:"Teste de restauração",baixar:"Exportação solicitada",INSERT:"Inclusão",UPDATE:"Alteração",DELETE:"Exclusão",salvar:"Perfil salvo",atribuir:"Atribuição",remover:"Perfil removido"};
const nomes:Record<string,string> = {
  copias_empresa:"Cópias da empresa",configuracoes_empresa:"Configurações da empresa",empresa_usuarios:"Acesso do usuário",perfis_locais:"Perfis personalizados",
  equipe_local:"Perfil do usuário",financeiro:"Títulos",financeiro_baixas:"Baixas",itens_venda:"Itens da venda",
  clientes_fornecedores:"Clientes e fornecedores",compras_codigos:"Compras",movimentacoes_estoque:"Movimentações de estoque",
  validade_orcamento_dias:"Validade do orçamento (dias)",alerta_vencimento_dias:"Antecedência do alerta (dias)",
  desconto_maximo:"Desconto máximo (%)",preco_venda:"Preço de venda",custo_medio:"Custo médio",permissoes:"Permissões",
  perfil_id:"Código do perfil",autorizar_negativo:"Autorizar estoque negativo",rodape:"Rodapé",logo:"Logotipo"
};
const titulo=(k:string)=>nomes[k]??(k.charAt(0).toUpperCase()+k.slice(1).replaceAll("_"," "));
const data=new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"medium",timeZone:"America/Sao_Paulo"});
function valor(x:unknown):string {
  if(x==null) return "—";
  if(typeof x==="boolean") return x?"Sim":"Não";
  if(typeof x==="number") return x.toLocaleString("pt-BR",{maximumFractionDigits:12});
  if(Array.isArray(x)) return x.map(v=>titulo(String(v))).join(", ")||"Nenhuma";
  return String(x).replace(/^(\d{4})-(\d\d)-(\d\d)$/,"$3/$2/$1");
}
const vazio={inicio:"",fim:"",autor:"",modulo:"",acao:""};
const campo="mt-1 block w-full min-w-0 rounded-lg border bg-white p-2 text-sm";
const btn="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-40";

export function Central({inicial}:{inicial:Painel}) {
  const [painel,definir]=useState(inicial);
  const [f,editar]=useState(vazio);
  const [aplicado,aplicar]=useState(vazio);
  const [cursores,paginar]=useState<{id:string;instante:string}[]>([]);
  const [ocupado,aguardar]=useState(false);
  const [erro,avisar]=useState("");
  async function buscar(filtro:typeof f,paginas:typeof cursores=[]) {
    if(ocupado)return;
    if(filtro.inicio&&filtro.fim&&filtro.inicio>filtro.fim){avisar("A data inicial deve ser anterior ou igual à final.");return;}
    aguardar(true);
    avisar("");
    const ultimo=paginas.at(-1);
    try {
      const {data:res,error}=await createClient().rpc("central_auditoria",{
        p_inicio:filtro.inicio||null,p_fim:filtro.fim||null,p_modulo:filtro.modulo||null,
        p_acao:filtro.acao||null,p_autor:filtro.autor||null,p_cursor:ultimo?.instante??null,p_id:ultimo?.id??null
      });
      if(error||res?.empresa!==inicial.empresa) throw new Error();
      definir(res); aplicar(filtro); editar(filtro); paginar(paginas);
    } catch {avisar("Consulta indisponível. Confira a empresa ativa e recarregue a página.");}
    finally {aguardar(false);}
  }
  const pagina=painel.eventos.slice(0,25);
  return <div className="space-y-5">
    <form onSubmit={e=>{e.preventDefault();buscar(f);}} className="rounded-xl border bg-white p-5">
      <fieldset disabled={ocupado} className="grid min-w-0 gap-3 text-sm font-medium md:grid-cols-2 xl:grid-cols-5">
        <label>De<input type="date" className={campo} value={f.inicio} onChange={e=>editar({...f,inicio:e.target.value})}/></label>
        <label>Até<input type="date" className={campo} value={f.fim} onChange={e=>editar({...f,fim:e.target.value})}/></label>
        <label>Usuário<select className={campo} value={f.autor} onChange={e=>editar({...f,autor:e.target.value})}>
          <option value="">Todos</option><option value="sistema">Sem identificação</option>
          {painel.autores.map(a=><option key={a.id} value={a.id}>{a.nome} · {a.id.slice(-6)}</option>)}
        </select></label>
        <label>Módulo<select className={campo} value={f.modulo} onChange={e=>editar({...f,modulo:e.target.value})}>
          <option value="">Todos</option>{modulos.map(m=><option key={m}>{m}</option>)}
        </select></label>
        <label>Ação<select className={campo} value={f.acao} onChange={e=>editar({...f,acao:e.target.value})}>
          <option value="">Todas</option>{Object.entries(acoes).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
      </fieldset>
      <div className="mt-4 flex gap-2">
        <button disabled={ocupado} className="flex items-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white"><Search size={16}/>{ocupado?"Buscando…":"Consultar"}</button>
        <button disabled={ocupado} type="button" className={btn} onClick={()=>buscar(vazio)}>Limpar filtros</button>
      </div>
    </form>
    {erro?<p role="alert" className="text-red-800">{erro}</p>:<section aria-busy={ocupado} className="divide-y rounded-xl border bg-white">
      <h2 className="px-5 py-4 font-semibold">Histórico de operações</h2>
      {!pagina.length&&<p className="p-5 text-sm text-slate-600">Nenhum registro encontrado para esta consulta.</p>}
      {pagina.map(ev=><details key={ev.id} className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 hover:bg-slate-50">
          <div className="grid min-w-0 flex-1 items-center gap-2 break-words text-sm lg:grid-cols-[1fr_1.6fr_1fr]">
            <div><time dateTime={ev.instante}>{data.format(new Date(ev.instante))}</time><p className="text-slate-500">{ev.nome}</p></div>
            <div><b>{titulo(ev.tabela)} {ev.referencia}</b><p className="text-slate-500">{ev.modulo}{ev.legado?" · Histórico anterior":""}</p></div>
            <span className={"w-fit rounded-full px-3 py-1 text-xs font-medium "+(ev.acao==="DELETE"?"bg-red-50 text-red-800":"bg-teal-50 text-teal-800")}>{acoes[ev.acao]??ev.acao}</span>
          </div><ChevronDown size={18} className="group-open:rotate-180"/>
        </summary>
        <div className="space-y-3 bg-slate-50 p-5 text-sm">
          <p className="break-all text-xs text-slate-600">Registro {ev.registro??"sem código"} · Usuário {ev.autor??"sem identificação"}</p>
          {Object.keys(ev.mudancas).length?<table className="w-full table-fixed text-left [overflow-wrap:anywhere]">
            <thead><tr><th>Campo</th><th>Antes</th><th>Depois</th></tr></thead>
            <tbody>{Object.entries(ev.mudancas).map(([k,par])=><tr className="border-t" key={k}><td className="py-2">{titulo(k)}</td>
              {par?<><td>{valor(par[0])}</td><td>{valor(par[1])}</td></>:<td colSpan={2} className="text-slate-500">Valor oculto</td>}
            </tr>)}</tbody>
          </table>:<p>Sem detalhes de campos disponíveis.</p>}
        </div>
      </details>)}
      <div className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
        <button className={btn} disabled={ocupado||!cursores.length} onClick={()=>buscar(aplicado,cursores.slice(0,-1))}>Anterior</button>
        Página {cursores.length+1}
        <button className={btn} disabled={ocupado||painel.eventos.length<=25} onClick={()=>buscar(aplicado,[...cursores,{id:pagina[24].id,instante:pagina[24].instante}])}>Próxima</button>
      </div>
    </section>}
    <p className="text-xs text-slate-600">O histórico anterior inclui os registros disponíveis de financeiro, configurações e acessos. Os demais módulos registram alterações desde a ativação da central. Uma operação pode afetar vários registros.</p>
  </div>;
}
