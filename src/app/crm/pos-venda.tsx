import { createClient } from "@/lib/supabase/client";
import { hojeFinanceiro } from "@/lib/financeiro";
import { Campo, Formulario, Selecao, dia, numero, opcional, opcoes, painel, texto } from "./formularios";
import { categorias, chamados, statusChamado, type Chamado, type Ciclo, type Evento, type Lead,
  type Mutacao, type Produto, type Tarefa, type Usuario, type Venda } from "./tipos";

const eventos = { "entrega.concluida":"Entrega concluída", "pedido.faturado":"Pedido faturado" };

export function PosVenda({ leads, vendas, ciclos, tarefas, tickets, eventosPedido, produtos, usuarios, usuario, ocupado, executar }: {
  leads: Lead[]; vendas: Venda[]; ciclos: Ciclo[]; tarefas: Tarefa[]; tickets: Chamado[]; eventosPedido: Evento[];
  produtos: Produto[]; usuarios: Usuario[]; usuario: string; ocupado: boolean; executar: Mutacao;
}) {
  const db=createClient();
  const opcoesLead=leads.map(l=><option key={l.id} value={l.id}>{l.nome}</option>);
  return <div className="grid items-start gap-4 xl:grid-cols-2">
    <Formulario titulo="Registrar faturamento ou entrega" ocupado={ocupado} onSubmit={dados=>executar(async()=>{
      const resposta=await fetch("/api/crm/eventos",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        venda_id:texto(dados,"venda"),evento:texto(dados,"evento"),data:texto(dados,"data"),
      })});
      return resposta.ok ? {error:null} : {error:{message:(await resposta.json()).erro ?? "Falha ao registrar evento."}};
    })}>
      <Selecao nome="venda" rotulo="Pedido confirmado">
        {vendas.filter(v=>leads.some(l=>l.cliente_id===v.cliente_id)).map(v=><option key={v.id} value={v.id}>
          #{v.numero} · {leads.find(l=>l.cliente_id===v.cliente_id)?.nome}
        </option>)}
      </Selecao>
      <Selecao nome="evento" rotulo="Evento">{opcoes(eventos)}</Selecao>
      <Campo nome="data" rotulo="Data real do evento" tipo="date" maximo={hojeFinanceiro()} obrigatorio />
    </Formulario>
    <Formulario titulo="Nova tarefa de acompanhamento" ocupado={ocupado} onSubmit={dados=>executar(()=>db.from("crm_tarefas").insert({
      lead_id:texto(dados,"lead"),titulo:texto(dados,"titulo"),vence_em:texto(dados,"vence"),responsavel_id:texto(dados,"responsavel"),
    }))}>
      <Selecao nome="lead" rotulo="Produtor">{opcoesLead}</Selecao><Campo nome="titulo" rotulo="Tarefa" obrigatorio />
      <Campo nome="vence" rotulo="Vencimento" tipo="date" obrigatorio />
      <Selecao nome="responsavel" rotulo="Responsável" valor={usuario}>{usuarios.map(u=><option key={u.id} value={u.id}>{u.nome}</option>)}</Selecao>
    </Formulario>
    <section className={painel}>
      <h3 className="font-bold">Tarefas e follow-ups</h3>
      {!tarefas.length && <p className="text-sm text-slate-500">Nenhuma tarefa registrada.</p>}
      {tarefas.map(t=><label key={t.id} className="flex items-start gap-3 border-b pb-2 text-sm">
        <input className="mt-1" type="checkbox" checked={t.concluida} disabled={ocupado}
          onChange={e=>{const concluida=e.target.checked;void executar(()=>db.from("crm_tarefas").update({concluida}).eq("id",t.id));}} />
        <span><strong>{t.titulo}</strong><br />{dia(t.vence_em)} · {leads.find(l=>l.id===t.lead_id)?.nome}
        {usuarios.find(u=>u.id===t.responsavel_id) && ` · ${usuarios.find(u=>u.id===t.responsavel_id)?.nome}`}</span>
      </label>)}
    </section>
    <Formulario titulo="Abrir chamado técnico" ocupado={ocupado} onSubmit={dados=>executar(()=>db.from("crm_chamados").insert({
      lead_id:texto(dados,"lead"),assunto:texto(dados,"assunto"),categoria:texto(dados,"categoria"),
      descricao:texto(dados,"descricao"),
    }))}>
      <Selecao nome="lead" rotulo="Produtor">{opcoesLead}</Selecao><Selecao nome="categoria" rotulo="Categoria">{opcoes(chamados)}</Selecao>
      <Campo nome="assunto" rotulo="Assunto" obrigatorio /><Campo nome="descricao" rotulo="Ocorrência" obrigatorio />
    </Formulario>
    <section className={painel}>
      <h3 className="font-bold">Chamados técnicos</h3>
      {!tickets.length && <p className="text-sm text-slate-500">Nenhum chamado registrado.</p>}
      {tickets.map(t=><article key={t.id} className="space-y-2 border-b pb-3 text-sm">
        <h4 className="font-semibold">{t.assunto} · {leads.find(l=>l.id===t.lead_id)?.nome}</h4><p>{t.descricao}</p>
        <label className="block">Situação<select className="input mt-1" disabled={ocupado} value={t.status}
          onChange={e=>{const status=e.target.value;void executar(()=>db.from("crm_chamados").update({status}).eq("id",t.id));}}>
          {opcoes(statusChamado)}</select></label>
      </article>)}
    </section>
    <section className={painel}>
      <h3 className="font-bold">Eventos registrados</h3>
      {!eventosPedido.length && <p className="text-sm text-slate-500">Nenhum evento registrado.</p>}
      {eventosPedido.map(e=><p className="text-sm" key={e.venda_id+e.evento}>
        {eventos[e.evento as keyof typeof eventos]} · Pedido #{vendas.find(v=>v.id===e.venda_id)?.numero ?? "—"} · {dia(e.ocorrido_em)}
      </p>)}
    </section>
    {ciclos.map(c=>{
      const biomassa=c.biomassa_kg ?? (c.quantidade_peixes??0)*(c.peso_medio_g??0)/1000;
      const consumo=biomassa*(c.taxa_arracoamento_pct??0)/100;
      const autonomia=consumo>0 && c.saldo_racao_kg!==null ? Math.floor(c.saldo_racao_kg/consumo) : null;
      const dias=c.peso_medio_g && c.ganho_diario_g && c.peso_alvo_g ? Math.max(0,Math.ceil((c.peso_alvo_g-c.peso_medio_g)/c.ganho_diario_g)) : null;
      const marco=c.peso_medido_em && dias!==null && dias<=3650 ? new Date(Date.parse(c.peso_medido_em)+dias*86400000).toISOString().slice(0,10) : null;
      return <Formulario key={c.id+JSON.stringify(c)} ocupado={ocupado} titulo={`${categorias[c.tipo]} · ${produtos.find(p=>p.id===c.produto_id)?.nome ?? "Produto"} · ${leads.find(l=>l.id===c.lead_id)?.nome ?? ""}`}
        onSubmit={d=>executar(()=>db.from("crm_pos_venda_ciclos").update({
          ...(c.tipo==="racao" ? { biomassa_kg:numero(d,"biomassa"), taxa_arracoamento_pct:numero(d,"taxa"),
            saldo_racao_kg:numero(d,"saldo"), estoque_medido_em:opcional(d,"medicaoRacao"), antecedencia_dias:numero(d,"antecedencia") ?? 3 } : {}),
          ...(c.tipo==="racao" || c.tipo==="alevinos" ? { quantidade_peixes:numero(d,"peixes"),peso_medio_g:numero(d,"peso") } : {}),
          ...(c.tipo==="alevinos" ? {ganho_diario_g:numero(d,"ganho"),peso_alvo_g:numero(d,"alvo"),peso_medido_em:opcional(d,"medicao")} : {}),
          ...(c.tipo==="equipamentos" ? {serie:opcional(d,"serie"),garantia_ate:opcional(d,"garantia"),manutencao_em:opcional(d,"manutencao")} : {}),
          nps:numero(d,"nps"),
        }).eq("id",c.id))}>
        {(c.tipo==="alevinos" || c.tipo==="racao") && <>
          <Campo nome="peixes" rotulo="Peixes alojados" tipo="number" minimo="1" valor={c.quantidade_peixes} />
          <Campo nome="peso" rotulo="Peso médio (g)" tipo="number" minimo="0.001" passo="0.001" valor={c.peso_medio_g} />
        </>}
        {c.tipo==="alevinos" && <>
          <Campo nome="ganho" rotulo="Ganho médio estimado (g/dia)" tipo="number" minimo="0.001" passo="0.001" valor={c.ganho_diario_g} />
          <Campo nome="alvo" rotulo="Peso-alvo para revisar a granulometria (g)" tipo="number" minimo="0.001" passo="0.001" valor={c.peso_alvo_g} />
          <Campo nome="medicao" rotulo="Data da pesagem" tipo="date" valor={c.peso_medido_em} />
          {marco && <p className="self-end text-sm">Revisão estimada de granulometria em {dia(marco)}.</p>}
        </>}
        {c.tipo==="racao" && <>
          <Campo nome="biomassa" rotulo="Biomassa medida (kg)" tipo="number" minimo="0.001" passo="0.001" valor={c.biomassa_kg} />
          <Campo nome="taxa" rotulo="Taxa diária de arraçoamento (%)" tipo="number" minimo="0.0001" maximo="100" passo="0.0001" valor={c.taxa_arracoamento_pct} />
          <Campo nome="saldo" rotulo="Estoque de ração no produtor (kg)" tipo="number" minimo="0" passo="0.001" valor={c.saldo_racao_kg} />
          <Campo nome="medicaoRacao" rotulo="Data da medição de ração" tipo="date" valor={c.estoque_medido_em} />
          <Campo nome="antecedencia" rotulo="Antecedência do alerta (dias)" tipo="number" minimo="0" maximo="365" valor={c.antecedencia_dias} />
          {autonomia!==null && <p className="self-end text-sm">Autonomia de {autonomia} dia(s) na última estimativa.</p>}
        </>}
        {c.tipo==="equipamentos" && <>
          <Campo nome="serie" rotulo="Número de série" valor={c.serie} />
          <Campo nome="garantia" rotulo="Garantia até" tipo="date" valor={c.garantia_ate} />
          <Campo nome="manutencao" rotulo="Manutenção preventiva" tipo="date" valor={c.manutencao_em} />
        </>}
        <Campo nome="nps" rotulo="Satisfação (0–10)" tipo="number" minimo="0" maximo="10" valor={c.nps} />
      </Formulario>;
    })}
  </div>;
}
