"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { areasAcesso, areasEfetivas, camposUsuario, perfis, rotuloAcesso, type AreaAcesso, type Perfil } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/client";

type Usuario = {
  id:string; nome:string; email:string; cargo:string; status:"ativo"|"inativo"; nivel_acesso:Perfil;
  areas_acesso:AreaAcesso[]|null; arquivado_em:string|null; revisao_acesso:string;
};
export type EventoAcesso = {
  id:string; usuario:string; autor:string; operacao:string; areas_anteriores:AreaAcesso[]; areas_novas:AreaAcesso[];
  perfil_anterior:string; perfil_novo:string; status_anterior:string; status_novo:string; alterado_em:string;
};
type Editor = { modo:"novo" } | { modo:"editar"; usuario:Usuario };
type Acao = "bloquear" | "reativar" | "arquivar" | "excluir";

const acoes = {
  bloquear:{ rotulo:"Bloquear", explicacao:"O acesso a todas as áreas será suspenso. Os registros do usuário serão preservados." },
  reativar:{ rotulo:"Reativar", explicacao:"O usuário poderá entrar com as permissões já configuradas." },
  arquivar:{ rotulo:"Arquivar", explicacao:"O acesso será suspenso e a conta irá para a lista de arquivados. O histórico será preservado." },
  excluir:{ rotulo:"Excluir definitivamente", explicacao:"A conta de login será removida. Só é possível excluir uma conta arquivada sem registros vinculados." },
} as const;
const operacoes:Record<string,string> = {
  alteracao:"Alteração de acesso", bloqueio:"Bloqueio", reativacao:"Reativação", arquivamento:"Arquivamento", exclusao:"Exclusão",
};
const statusAcesso:Record<string,string> = { ativo:"Ativo", inativo:"Bloqueado", excluido:"Excluído" };
const dataHora = new Intl.DateTimeFormat("pt-BR", { dateStyle:"short", timeStyle:"short", timeZone:"America/Sao_Paulo" });

function descricaoAcesso(perfil:string, areas:AreaAcesso[]) {
  return perfil === "excluido" ? "Excluído" : rotuloAcesso({nivel_acesso:perfil,areas_acesso:areas});
}

export function UsuariosForm({ users:initial, currentUserId, historico, erroHistorico }: {
  users:Usuario[]; currentUserId:string; historico:EventoAcesso[]; erroHistorico:boolean;
}) {
  const router = useRouter();
  const [usuarios,setUsuarios] = useState(initial);
  const [editor,setEditor] = useState<Editor>();
  const [confirmacao,setConfirmacao] = useState<{ usuario:Usuario; acao:Acao }>();
  const [areas,setAreas] = useState<AreaAcesso[]>([]);
  const [administrador,setAdministrador] = useState(false);
  const [arquivados,setArquivados] = useState(false);
  const [erro,setErro] = useState("");
  const [mensagem,setMensagem] = useState("");
  const [salvando,setSalvando] = useState(false);
  const editando=editor?.modo === "editar" ? editor.usuario : undefined;
  const propriaConta=editando?.id === currentUserId;
  const adminsAtivos=usuarios.filter(u=>u.nivel_acesso==="administrador" && u.status==="ativo").length;
  const visiveis=usuarios.filter(u=>Boolean(u.arquivado_em)===arquivados);

  function abrir(usuario?:Usuario) {
    setErro(""); setMensagem("");
    setAreas(usuario ? areasEfetivas(usuario) : []);
    setAdministrador(usuario?.nivel_acesso === "administrador");
    setEditor(usuario ? {modo:"editar",usuario} : {modo:"novo"});
  }

  function atualizarLista(salvo: Usuario) {
    setUsuarios(pessoas=>[...pessoas.filter(u=>u.id!==salvo.id),salvo].sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR")));
  }

  async function alterar(usuario: Usuario, campos: Record<string,unknown>) {
    const { data,error } = await createClient().from("usuarios").update(campos)
      .eq("id",usuario.id).eq("revisao_acesso",usuario.revisao_acesso)
      .select(camposUsuario).overrideTypes<Usuario[],{merge:false}>();
    if(error) throw new Error(error.message);
    if(!data?.[0]) throw new Error("O usuário mudou. Atualize a página e tente novamente.");
    atualizarLista(data[0]);
  }

  async function executar(operacao:()=>Promise<void>, sucesso:string) {
    if(salvando) return;
    setSalvando(true); setErro(""); setMensagem("");
    try {
      await operacao();
      setEditor(undefined);setConfirmacao(undefined);setMensagem(sucesso);
      router.refresh();
    } catch(falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível concluir a operação.");
    } finally {
      setSalvando(false);
    }
  }

  function salvar(evento:FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const dados=Object.fromEntries(new FormData(evento.currentTarget));
    const campos={nome:String(dados.nome??"").trim(),cargo:String(dados.cargo??"").trim()};
    if(!campos.nome || !campos.cargo) { setErro("Informe nome e cargo."); return; }
    void executar(async()=>{
      if(editando) {
        const houveMudanca = administrador !== (editando.nivel_acesso === "administrador") ||
          areasAcesso.some(area => areas.includes(area) !== areasEfetivas(editando).includes(area));
        await alterar(editando, propriaConta || !houveMudanca ? campos : {
          ...campos, nivel_acesso:administrador?"administrador":"basico",areas_acesso:areas,
        });
        return;
      }
      const resposta=await fetch("/api/users",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...dados,...campos,areas_acesso:areas,administrador,status:"ativo"})});
      const resultado=await resposta.json().catch(()=>null);
      if(!resposta.ok || !resultado?.user) {
        throw new Error(resultado?.error ?? "O servidor não confirmou o cadastro. Confira a lista de usuários antes de tentar novamente.");
      }
      atualizarLista(resultado.user as Usuario);
    },editando?"Usuário atualizado.":"Usuário cadastrado.");
  }

  function solicitar(usuario:Usuario,acao:Acao) {
    setErro("");setMensagem("");setConfirmacao({usuario,acao});
  }

  function confirmar() {
    if(!confirmacao) return;
    const {usuario,acao}=confirmacao;
    void executar(async()=>{
      if(acao==="excluir") {
        const {error}=await createClient().rpc("excluir_usuario_sem_vinculos",{p_id:usuario.id,p_revisao:usuario.revisao_acesso});
        if(error) throw new Error(error.message);
        setUsuarios(itens=>itens.filter(u=>u.id!==usuario.id));
        return;
      }
      const campos=acao==="reativar" ? {status:"ativo",arquivado_em:null} :
        acao==="arquivar" ? {status:"inativo",arquivado_em:new Date().toISOString()} : {status:"inativo"};
      await alterar(usuario,campos);
    }, {bloquear:"Acesso bloqueado.",reativar:"Acesso reativado.",arquivar:"Usuário arquivado.",excluir:"Usuário excluído."}[acao]);
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <button onClick={()=>abrir()} className="btn btn-primary"><Plus size={18} aria-hidden="true" />Novo usuário</button>
      <button className="btn" aria-pressed={!arquivados} onClick={()=>setArquivados(false)}>Usuários da equipe</button>
      <button className="btn" aria-pressed={arquivados} onClick={()=>setArquivados(true)}>Arquivados</button>
    </div>
    {mensagem && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm">{mensagem}</p>}
    <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-slate-50"><tr>{["Usuário","Cargo","Áreas de acesso","Status","Ações"].map(rotulo=>
          <th scope="col" key={rotulo} className="px-5 py-3">{rotulo}</th>)}</tr></thead>
        <tbody>{visiveis.map(usuario=>{
          const propria=usuario.id===currentUserId;
          const protegido=usuario.nivel_acesso==="administrador" && usuario.status==="ativo" && adminsAtivos===1;
          return <tr key={usuario.id} className="border-t border-slate-100">
            <td className="px-5 py-4"><b>{usuario.nome}</b>{propria && <span className="ml-2 text-xs text-slate-500">Sua conta</span>}
              <p className="text-xs text-slate-600">{usuario.email}</p></td>
            <td className="px-5 py-4">{usuario.cargo}</td>
            <td className="px-5 py-4">{rotuloAcesso(usuario)}</td>
            <td className="px-5 py-4">{usuario.arquivado_em?"Arquivado":statusAcesso[usuario.status]}</td>
            <td className="px-5 py-4"><div className="flex flex-wrap gap-2">
              <button className="btn btn-compact" onClick={()=>abrir(usuario)}>{propria?"Editar meus dados":"Editar"}</button>
              {!propria && !protegido && <>
                <button className="btn btn-compact" onClick={()=>solicitar(usuario,usuario.status==="ativo"?"bloquear":"reativar")}>
                  {usuario.status==="ativo"?"Bloquear":"Reativar"}
                </button>
                <button className={arquivados?"btn btn-compact btn-danger":"btn btn-compact"}
                  onClick={()=>solicitar(usuario,arquivados?"excluir":"arquivar")}>
                  {arquivados?"Excluir definitivamente":"Arquivar"}
                </button>
              </>}
            </div></td>
          </tr>;
        })}
        {!visiveis.length && <tr><td colSpan={5} className="p-5 text-slate-600">Nenhuma conta nesta lista.</td></tr>}
        </tbody>
      </table>
    </div>
    <section className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold">Histórico de acessos</h2>
      {erroHistorico ? <p role="alert" className="text-sm text-red-700">Não foi possível consultar o histórico.</p>
        : !historico.length ? <p className="text-sm text-slate-600">Nenhuma alteração registrada.</p>
        : historico.map(e=><details key={e.id} className="rounded-lg border border-slate-200 p-3 text-sm">
          <summary className="cursor-pointer"><strong>{operacoes[e.operacao] ?? e.operacao} · {e.usuario}</strong>
            <span className="ml-2 text-slate-600">{dataHora.format(new Date(e.alterado_em))} · {e.autor}</span></summary>
          <dl className="mt-2 space-y-1">
            <div><dt className="inline font-semibold">Antes </dt><dd className="inline">{descricaoAcesso(e.perfil_anterior,e.areas_anteriores)} · {statusAcesso[e.status_anterior] ?? e.status_anterior}</dd></div>
            <div><dt className="inline font-semibold">Depois </dt><dd className="inline">{descricaoAcesso(e.perfil_novo,e.areas_novas)} · {statusAcesso[e.status_novo] ?? e.status_novo}</dd></div>
          </dl>
        </details>)}
    </section>
    {editor && <div className="fixed inset-0 z-20 overflow-y-auto bg-slate-950/40 p-4">
      <form onSubmit={salvar} role="dialog" aria-modal="true" aria-labelledby="usuario-editor"
        className="mx-auto my-10 max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="usuario-editor" className="text-xl font-bold">{editando ? `Editar ${editando.nome}` : "Cadastrar usuário"}</h2>
        <fieldset disabled={salvando} className="mt-4 space-y-4">
          <label className="block text-sm font-semibold">Nome<input required className="input mt-1" name="nome" defaultValue={editando?.nome} /></label>
          <label className="block text-sm font-semibold">Cargo<input required className="input mt-1" name="cargo" defaultValue={editando?.cargo} /></label>
          {!editando && <>
            <label className="block text-sm font-semibold">E-mail<input required className="input mt-1" name="email" type="email" /></label>
            <label className="block text-sm font-semibold">Senha inicial<input required className="input mt-1" name="senha" type="password" minLength={8} autoComplete="new-password" /></label>
          </>}
          {propriaConta ? <p className="text-sm text-slate-600">Outro administrador pode alterar seu acesso.</p> :
            <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
              <legend className="px-1 text-sm font-bold">Áreas de acesso</legend>
              {areasAcesso.map(area=><label key={area} className="flex gap-3 text-sm">
                <input type="checkbox" checked={administrador || areas.includes(area)} disabled={administrador}
                  onChange={e=>setAreas(atual=>e.target.checked?[...atual,area]:atual.filter(item=>item!==area))} />
                <span><strong>{perfis[area].nome}</strong><br />{perfis[area].descricao}</span>
              </label>)}
              <label className="flex gap-3 border-t pt-3 text-sm">
                <input type="checkbox" checked={administrador} onChange={e=>setAdministrador(e.target.checked)} />
                <span><strong>Administrador</strong><br />Todas as áreas, gestão de usuários e Segurança e Backups.</span>
              </label>
            </fieldset>}
          {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={()=>setEditor(undefined)}>Cancelar</button>
            <button className="btn btn-primary">{salvando?"Salvando…":"Salvar"}</button>
          </div>
        </fieldset>
      </form>
    </div>}
    {confirmacao && <div className="fixed inset-0 z-20 overflow-y-auto bg-slate-950/40 p-4">
      <section role="alertdialog" aria-modal="true" aria-labelledby="confirmar-usuario"
        className="mx-auto my-10 max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="confirmar-usuario" className="text-xl font-bold">{acoes[confirmacao.acao].rotulo} {confirmacao.usuario.nome}?</h2>
        <p className="text-sm text-slate-600">{acoes[confirmacao.acao].explicacao}</p>
        {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn" disabled={salvando} onClick={()=>setConfirmacao(undefined)}>Cancelar</button>
          <button className={"btn "+(confirmacao.acao==="excluir"?"btn-danger":"btn-primary")} disabled={salvando} onClick={confirmar}>
            {salvando?"Processando…":acoes[confirmacao.acao].rotulo}
          </button>
        </div>
      </section>
    </div>}
  </div>;
}
