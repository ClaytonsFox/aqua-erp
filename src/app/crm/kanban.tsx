import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Campo, Formulario, Selecao, brl, numero, opcoes, painel, texto } from "./formularios";
import { categorias, motivos, type Etapa, type Funil, type Lead, type Mutacao, type Negocio } from "./tipos";

export function Kanban({ leads, funis, etapas, negocios, ocupado, administra, executar }: {
  leads: Lead[]; funis: Funil[]; etapas: Etapa[]; negocios: Negocio[]; ocupado: boolean; administra: boolean; executar: Mutacao;
}) {
  const [selecionado, setSelecionado] = useState("");
  const [perda, setPerda] = useState<{ negocio: Negocio; etapa: Etapa }>();
  const db = createClient();
  const funil = funis.find(item => item.id === selecionado) ?? funis[0];
  const colunas = etapas.filter(e => e.funil_id === funil?.id);
  const cards = negocios.filter(n => n.funil_id === funil?.id);
  const previsao = cards.reduce((soma,n) => {
    const etapa = colunas.find(e => e.id===n.etapa_id);
    return soma + (etapa?.tipo === "aberta" ? n.valor_estimado * etapa.probabilidade / 100 : 0);
  },0);

  function mover(negocio: Negocio, etapa: Etapa) {
    if (ocupado || negocio.etapa_id === etapa.id) return;
    if (etapa.tipo === "perdida") { setPerda({ negocio, etapa }); return; }
    void executar(() => db.from("crm_oportunidades").update({etapa_id:etapa.id,motivo_perda:null}).eq("id",negocio.id));
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <label className="block text-sm font-medium">Funil
        <select className="input mt-1" value={funil?.id ?? ""} onChange={event=>setSelecionado(event.target.value)}>
          {funis.map(f => <option value={f.id} key={f.id}>{f.nome}</option>)}
        </select>
      </label>
      <p className="text-sm">Previsão ponderada <strong className="ml-2 text-lg">{brl.format(previsao)}</strong></p>
    </div>
    <div className="flex gap-3 overflow-x-auto pb-3" aria-label="Quadro de oportunidades">
      {colunas.map(etapa => <section key={etapa.id} className="w-64 shrink-0 space-y-2 rounded-xl bg-slate-100 p-3"
        onDragOver={event=>event.preventDefault()} onDrop={event=>{
          event.preventDefault();
          const card=cards.find(n=>n.id===event.dataTransfer.getData("text/plain"));
          if (card) mover(card,etapa);
        }}>
        <h3 className="font-semibold">{etapa.nome} <span className="text-xs text-slate-500">{etapa.probabilidade}%</span></h3>
        {cards.filter(n=>n.etapa_id===etapa.id).map(n=><article key={n.id} draggable={!ocupado}
          onDragStart={event=>event.dataTransfer.setData("text/plain",n.id)} className="space-y-2 rounded-lg bg-white p-3 text-sm">
          <h4 className="font-semibold">{n.titulo}</h4>
          <p>{leads.find(l=>l.id===n.lead_id)?.nome} · {categorias[n.categoria as keyof typeof categorias]}</p>
          <p>{brl.format(n.valor_estimado)}</p>
          {n.motivo_perda && <p>Perda {motivos[n.motivo_perda as keyof typeof motivos]}</p>}
          <label className="block text-xs">Mover para
            <select className="input mt-1" value={n.etapa_id} disabled={ocupado}
              onChange={event=>{ const destino=colunas.find(e=>e.id===event.target.value); if(destino) mover(n,destino); }}>
              {colunas.map(e=><option key={e.id} value={e.id}>{e.nome}</option>)}
            </select>
          </label>
        </article>)}
      </section>)}
    </div>
    {perda && <div className="space-y-2">
      <Formulario titulo={`Motivo da perda · ${perda.negocio.titulo}`} ocupado={ocupado} onSubmit={async dados=>{
        const ok=await executar(()=>db.from("crm_oportunidades").update({etapa_id:perda.etapa.id,motivo_perda:texto(dados,"motivo")}).eq("id",perda.negocio.id));
        if(ok) setPerda(undefined);
        return ok;
      }}><Selecao nome="motivo" rotulo="Motivo">{opcoes(motivos)}</Selecao></Formulario>
      <button type="button" className="btn" onClick={()=>setPerda(undefined)}>Cancelar mudança</button>
    </div>}
    <div className="grid items-start gap-4 xl:grid-cols-2">
      {funil && <Formulario key={funil.id} titulo="Nova oportunidade" ocupado={ocupado} onSubmit={dados=>executar(()=>db.from("crm_oportunidades").insert({
        lead_id:texto(dados,"lead"),funil_id:funil.id,etapa_id:texto(dados,"etapa"),titulo:texto(dados,"titulo"),
        categoria:texto(dados,"categoria"),valor_estimado:numero(dados,"valor") ?? 0,
      }))}>
        <Campo nome="titulo" rotulo="Oportunidade" obrigatorio />
        <Selecao nome="lead" rotulo="Produtor">{leads.map(l=><option key={l.id} value={l.id}>{l.nome}</option>)}</Selecao>
        <Selecao nome="etapa" rotulo="Etapa">{colunas.filter(e=>e.tipo==="aberta").map(e=><option key={e.id} value={e.id}>{e.nome}</option>)}</Selecao>
        <Selecao nome="categoria" rotulo="Categoria">{opcoes(categorias)}</Selecao>
        <Campo nome="valor" rotulo="Valor estimado (R$)" tipo="number" passo="0.01" minimo="0" />
      </Formulario>}
      {administra && <details className={painel}>
        <summary className="cursor-pointer font-bold">Configurar funis e etapas</summary>
        <Formulario titulo="Novo funil" ocupado={ocupado} onSubmit={dados=>executar(()=>db.from("crm_funis").insert({nome:texto(dados,"nome")}))}>
          <Campo nome="nome" rotulo="Nome do funil" obrigatorio />
        </Formulario>
        {funil && <><Formulario titulo={`Nova etapa · ${funil.nome}`} ocupado={ocupado}
          onSubmit={dados=>executar(()=>db.from("crm_etapas").insert({
            funil_id:funil.id,nome:texto(dados,"nome"),ordem:numero(dados,"ordem"),probabilidade:numero(dados,"probabilidade"),tipo:texto(dados,"tipo"),
          }))}>
          <Campo nome="nome" rotulo="Nome" obrigatorio />
          <Campo nome="ordem" rotulo="Ordem" tipo="number" minimo="1" obrigatorio />
          <Campo nome="probabilidade" rotulo="Probabilidade (%)" tipo="number" minimo="0" maximo="100" obrigatorio />
          <Selecao nome="tipo" rotulo="Tipo" valor="aberta">{opcoes({aberta:"Aberta",ganha:"Ganha (100%)",perdida:"Perdida (0%)"})}</Selecao>
        </Formulario>
        {colunas.map(e=><Formulario key={e.id+e.nome+e.ordem+e.probabilidade} titulo={`Editar etapa · ${e.nome}`} ocupado={ocupado}
          onSubmit={dados=>executar(()=>db.from("crm_etapas").update({
            nome:texto(dados,"nome"),ordem:numero(dados,"ordem"),probabilidade:numero(dados,"probabilidade"),
          }).eq("id",e.id))}>
          <Campo nome="nome" rotulo="Nome" valor={e.nome} obrigatorio />
          <Campo nome="ordem" rotulo="Ordem" tipo="number" minimo="1" valor={e.ordem} obrigatorio />
          <Campo nome="probabilidade" rotulo="Probabilidade (%)" tipo="number" minimo="0" maximo="100" valor={e.probabilidade} obrigatorio />
        </Formulario>)}</>}
      </details>}
    </div>
  </div>;
}
