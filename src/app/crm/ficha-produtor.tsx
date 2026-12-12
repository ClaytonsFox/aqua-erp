import { createClient } from "@/lib/supabase/client";
import { Campo, Formulario, Selecao, numero, opcional, opcoes, painel, texto } from "./formularios";
import { canais, sistemas, type Cliente, type Contato, type Interacao, type Lead, type Mutacao, type Propriedade, type Tanque, type Usuario } from "./tipos";

const horario = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export function FichaProdutor({ lead, clientes, usuarios, usuario, propriedades, tanques, contatos, interacoes, executar, ocupado }: {
  lead?: Lead; clientes: Cliente[]; usuarios: Usuario[]; usuario: string;
  propriedades: Propriedade[]; tanques: Tanque[]; contatos: Contato[]; interacoes: Interacao[]; executar: Mutacao; ocupado: boolean;
}) {
  const db = createClient();
  const propriedadesLead = propriedades.filter(p => p.lead_id === lead?.id);
  return <div className="grid items-start gap-4 xl:grid-cols-2">
    <Formulario key={lead?.id ?? "novo"} titulo={lead ? "Ficha do produtor" : "Novo lead"} ocupado={ocupado}
      onSubmit={dados => executar(() => {
        const campos = {
          nome: texto(dados,"nome"), cliente_id: opcional(dados,"cliente"), documento: opcional(dados,"documento"),
          inscricao_estadual: opcional(dados,"ie"), caepf: opcional(dados,"caepf"), origem: opcional(dados,"origem"),
          responsavel_id: texto(dados,"responsavel"),
        };
        return lead ? db.from("crm_leads").update(campos).eq("id",lead.id) : db.from("crm_leads").insert(campos);
      })}>
      <Campo nome="nome" rotulo="Nome do lead ou produtor" valor={lead?.nome} obrigatorio />
      <Selecao nome="cliente" rotulo="Cliente no AquaERP" obrigatorio={false} valor={lead?.cliente_id ?? undefined}>
        {clientes.map(c => <option key={c.id} value={c.id}>{c.nome_razao_social}</option>)}
      </Selecao>
      <Campo nome="documento" rotulo="CPF/CNPJ do lead" valor={lead?.documento} />
      <Campo nome="ie" rotulo="Inscrição estadual" valor={lead?.inscricao_estadual} />
      <Campo nome="caepf" rotulo="CAEPF" valor={lead?.caepf} />
      <Campo nome="origem" rotulo="Origem do lead" valor={lead?.origem} />
      <Selecao nome="responsavel" rotulo="Responsável" valor={lead?.responsavel_id ?? usuario}>
        {usuarios.map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}
      </Selecao>
    </Formulario>
    {lead && <>
      <Formulario titulo="Adicionar propriedade" ocupado={ocupado} onSubmit={dados => executar(() => db.from("crm_propriedades").insert({
        lead_id:lead.id, nome:texto(dados,"nome"), endereco:opcional(dados,"endereco"), distancia_km:numero(dados,"distancia"),
        restricoes_acesso:opcional(dados,"restricoes"), requer_aeracao:dados.aeracao === "on", janela_recebimento:opcional(dados,"janela"),
      }))}>
        <Campo nome="nome" rotulo="Propriedade" obrigatorio />
        <Campo nome="endereco" rotulo="Endereço ou referência" />
        <Campo nome="distancia" rotulo="Distância (km)" tipo="number" minimo="0" passo="0.01" />
        <Campo nome="restricoes" rotulo="Restrições de acesso do caminhão" />
        <Campo nome="janela" rotulo="Janela ideal de recebimento" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="aeracao" />Requer oxigênio/aeração</label>
      </Formulario>
      {propriedadesLead.length > 0 && <Formulario titulo="Adicionar tanque ou viveiro" ocupado={ocupado}
        onSubmit={dados => executar(() => db.from("crm_tanques").insert({
          propriedade_id:texto(dados,"propriedade"), nome:texto(dados,"nome"), sistema:texto(dados,"sistema"),
          especie:opcional(dados,"especie"), fase:opcional(dados,"fase"), area_m2:numero(dados,"area"),
          volume_m3:numero(dados,"volume"), capacidade_peixes:numero(dados,"capacidade"),
        }))}>
        <Selecao nome="propriedade" rotulo="Propriedade">{propriedadesLead.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</Selecao>
        <Campo nome="nome" rotulo="Tanque ou viveiro" obrigatorio />
        <Selecao nome="sistema" rotulo="Tipo de cultivo">{opcoes(sistemas)}</Selecao>
        <Campo nome="especie" rotulo="Espécie" />
        <Campo nome="fase" rotulo="Fase atual" />
        <Campo nome="area" rotulo="Lâmina d'água (m²)" tipo="number" passo="0.001" minimo="0.001" />
        <Campo nome="volume" rotulo="Volume (m³)" tipo="number" passo="0.001" minimo="0.001" />
        <Campo nome="capacidade" rotulo="Capacidade (peixes)" tipo="number" minimo="1" />
      </Formulario>}
      <Formulario titulo="Adicionar contato" ocupado={ocupado} onSubmit={dados => executar(() => db.from("crm_contatos").insert({
        lead_id:lead.id, propriedade_id:opcional(dados,"propriedade"), nome:texto(dados,"nome"),
        funcao:opcional(dados,"funcao"), telefone:opcional(dados,"telefone"), email:opcional(dados,"email"),
      }))}>
        <Campo nome="nome" rotulo="Nome" obrigatorio /><Campo nome="funcao" rotulo="Função na propriedade" />
        <Campo nome="telefone" rotulo="Telefone/WhatsApp" tipo="tel" /><Campo nome="email" rotulo="E-mail" tipo="email" />
        <Selecao nome="propriedade" rotulo="Propriedade" obrigatorio={false}>{propriedadesLead.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</Selecao>
      </Formulario>
      <Formulario titulo="Registrar interação" ocupado={ocupado} onSubmit={dados => executar(() => db.from("crm_interacoes").insert({
        lead_id:lead.id, canal:texto(dados,"canal"), descricao:texto(dados,"descricao"),
      }))}>
        <Selecao nome="canal" rotulo="Canal">{opcoes(canais)}</Selecao><Campo nome="descricao" rotulo="Resumo da interação" obrigatorio />
      </Formulario>
      <section className={painel}><h3 className="font-bold">Propriedades e contatos</h3>
        {propriedadesLead.map(p => <div key={p.id} className="border-b pb-3 text-sm">
          <h4 className="font-semibold">{p.nome}</h4>
          <p>{[p.endereco, p.distancia_km === null ? null : p.distancia_km + " km", p.janela_recebimento,
            p.requer_aeracao ? "Necessita aeração" : null, p.restricoes_acesso].filter(Boolean).join(" · ")}</p>
          <ul className="mt-2 space-y-1">{tanques.filter(t => t.propriedade_id === p.id).map(t =>
            <li key={t.id}>{[t.nome, sistemas[t.sistema as keyof typeof sistemas], t.especie, t.fase,
              t.area_m2 && t.area_m2+" m²", t.volume_m3 && t.volume_m3+" m³",
              t.capacidade_peixes && t.capacidade_peixes+" peixes"].filter(Boolean).join(" · ")}</li>)}</ul>
        </div>)}
        {contatos.filter(c => c.lead_id === lead.id).map(c => <p className="text-sm" key={c.id}>{[c.nome,c.funcao,c.telefone,c.email].filter(Boolean).join(" · ")}</p>)}
        {!propriedadesLead.length && !contatos.some(c => c.lead_id === lead.id) && <p className="text-sm text-slate-500">Sem propriedades ou contatos cadastrados.</p>}
      </section>
      <section className={painel}><h3 className="font-bold">Linha do tempo</h3>
        {interacoes.filter(i => i.lead_id === lead.id).map(i => <div key={i.id} className="border-b pb-2 text-sm">
          <p className="font-semibold">{canais[i.canal as keyof typeof canais]} · {horario.format(new Date(i.ocorrida_em))}</p><p>{i.descricao}</p>
        </div>)}
        {!interacoes.some(i => i.lead_id === lead.id) && <p className="text-sm text-slate-500">Sem interações registradas.</p>}
      </section>
    </>}
  </div>;
}
