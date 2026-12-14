"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { Boxes, Printer, ShoppingCart, Wallet, Save } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Configuracoes, Formato } from "@/lib/configuracoes";

const painel = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const titulo = "mb-4 flex items-center gap-2 text-lg font-bold text-teal-950";
const ajuda = "mt-2 text-sm font-normal leading-5 text-slate-600";

export function Preferencias({ inicial, nome }: { inicial: Configuracoes; nome: string }) {
  const [base, atualizar] = useState(inicial);
  const [logo, definirLogo] = useState(base.logo);
  const [cor, definirCor] = useState(base.cor);
  const [rodape, definirRodape] = useState(base.rodape);
  const [ocupado, aguardar] = useState(false);
  const [alterado, marcar] = useState(false);
  const [aviso, avisar] = useState("");
  const [erro, falha] = useState("");
  const [invalido, bloquear] = useState(false);

  async function escolher(file?: File) {
    if (!file) return;
    aguardar(true);
    falha("");
    try {
      if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 204800) throw Error();
      const url = await new Promise<string>((resolve, reject) => {
        const leitor = new FileReader();
        leitor.onload = () => resolve(String(leitor.result));
        leitor.onerror = reject;
        leitor.readAsDataURL(file);
      });
      const imagem = new window.Image();
      imagem.src = url;
      await imagem.decode();
      if (imagem.naturalWidth > 2000 || imagem.naturalHeight > 2000) throw Error();
      definirLogo(url);
      marcar(true);
    } catch {
      falha("Use um logotipo PNG ou JPG de até 200 KB e 2.000 pixels por lado. A imagem anterior foi mantida.");
    } finally {
      aguardar(false);
    }
  }

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ocupado || invalido) return;
    const dados = new FormData(event.currentTarget);
    const valores = {
      validade_orcamento_dias: Number(dados.get("validade")),
      alerta_vencimento_dias: Number(dados.get("alerta")),
      desconto_maximo: Number(dados.get("desconto")),
      bloquear_inadimplente: dados.has("inadimplente"),
      autorizar_negativo: dados.has("negativo"),
      alertar_estoque: dados.has("estoque"),
      formato_venda: dados.get("venda") as Formato,
      formato_baixa: dados.get("baixa") as Formato,
      cor, logo, rodape,
      mensagem_expedicao: String(dados.get("mensagem_expedicao") ?? "").trim(),
    };
    aguardar(true);
    falha("");
    avisar("");
    try {
      const { data, error } = await createClient().from("configuracoes_empresa").update(valores)
        .eq("empresa_id", base.empresa_id).eq("revisao", base.revisao).select("revisao").maybeSingle();
      if (error) throw error;
      if (!data) {
        bloquear(true);
        falha("Os parâmetros ou seu acesso mudaram. Recarregue a página antes de editar.");
        return;
      }
      atualizar({ ...base, ...valores, revisao: data.revisao });
      marcar(false);
      avisar("Configurações salvas para " + nome + ".");
    } catch {
      falha("Não foi possível confirmar a gravação. Recarregue a página e confira os parâmetros.");
    } finally {
      aguardar(false);
    }
  }

  return <form onSubmit={salvar} onChange={() => { marcar(true); avisar(""); }}>
    <fieldset disabled={ocupado || invalido} className="grid min-w-0 gap-4 text-sm font-semibold lg:grid-cols-2">
      <section className={painel}>
        <h2 className={titulo}><ShoppingCart size={20}/>Vendas</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <label>Validade do orçamento (dias)
            <input className="input mt-1" type="number" min="1" max="365" required name="validade" defaultValue={base.validade_orcamento_dias}/>
          </label>
          <label>Desconto máximo por item (%)
            <input className="input mt-1" type="number" min="0" max="100" step="0.01" required name="desconto" defaultValue={base.desconto_maximo}/>
          </label>
        </div>
        <p className={ajuda}>A validade sugerida pode ser alterada no orçamento. Apenas administradores podem conceder desconto manual, dentro do limite do item.</p>
        <label className="mt-5 flex gap-2"><input type="checkbox" name="inadimplente" defaultChecked={base.bloquear_inadimplente}/>Bloquear pedidos de clientes inadimplentes</label>
        <p className={ajuda}>Impede a confirmação quando há dívida do cliente vencida e em aberto. Repasses de cartão ficam de fora.</p>
      </section>
      <div className="grid gap-4">
        <section className={painel}>
          <h2 className={titulo}><Wallet size={20}/>Financeiro</h2>
          <label>Antecedência do alerta de vencimento (dias)
            <input className="input mt-1" name="alerta" type="number" min="0" max="90" required defaultValue={base.alerta_vencimento_dias}/>
          </label>
          <p className={ajuda}>O Dashboard mostra contas a pagar e a receber até essa data. Use zero para ver apenas os vencimentos de hoje.</p>
        </section>
        <section className={painel}>
          <h2 className={titulo}><Boxes size={20}/>Estoque</h2>
          <label className="flex gap-2"><input name="negativo" type="checkbox" defaultChecked={base.autorizar_negativo}/>Permitir autorização de venda sem saldo</label>
          <p className={ajuda}>Cada pedido com saldo insuficiente ainda exige confirmação explícita.</p>
          <label className="mt-3 flex gap-2"><input name="estoque" type="checkbox" defaultChecked={base.alertar_estoque}/>Alertar sobre ração abaixo do mínimo no Dashboard</label>
        </section>
      </div>
      <section className={painel+" lg:col-span-2"}>
        <h2 className={titulo}><Printer size={20}/>Impressão e identidade visual</h2>
        <div className="grid gap-5 md:grid-cols-[1fr_16rem]">
          <div className="grid min-w-0 gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {(["venda","baixa"] as const).map(tipo => <label key={tipo}>{tipo==="venda"?"Vendas e orçamentos":"Recibos de baixa"}
                <select name={tipo} className="input mt-1" defaultValue={base[`formato_${tipo}`]}>
                  <option value="bobina">Bobina 80 mm</option><option value="a4">A4 / PDF</option>
                </select></label>)}
            </div>
            <label>Logotipo em PNG ou JPG, até 200 KB
              <input className="input mt-1 block max-w-full" type="file" accept="image/png,image/jpeg" onChange={ev=>{
                const file = ev.target.files?.[0]; ev.target.value=""; void escolher(file);
              }}/>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-3">Cor do nome em A4
                <input type="color" value={cor} onChange={ev=>definirCor(ev.target.value)}/>
              </label>
              {logo&&<button type="button" className="btn" onClick={()=>{definirLogo(null);marcar(true);avisar("");}}>Remover logotipo</button>}
            </div>
            <label>Mensagem da Expedição
              <textarea name="mensagem_expedicao" className="input mt-1 block w-full" rows={3} maxLength={240}
                defaultValue={base.mensagem_expedicao ?? ""} placeholder="Ex. Confira as quantidades antes de entregar." />
              <span className={ajuda}>Até 240 caracteres. Aparece abaixo dos itens nas novas ordens. Deixe em branco para omitir.</span>
            </label>
            <label>Rodapé dos recibos
              <textarea className="input mt-1 block w-full" maxLength={180} rows={2} value={rodape} onChange={ev=>definirRodape(ev.target.value)}/>
            </label>
          </div>
          <div className="rounded-xl bg-slate-100 p-4 text-center">
            <p className="mb-4 text-xs font-semibold text-slate-600">Prévia da marca em A4</p>
            <div className="min-h-52 break-words rounded-md bg-white p-4 shadow-sm">
              {logo&&<Image src={logo} alt="Logotipo" width={120} height={56} unoptimized className="mx-auto mb-2 h-14 object-contain"/>}
              <p style={{color:cor}}>{nome}</p>
              <div className="my-6 space-y-3" aria-hidden><div className="h-2 rounded bg-slate-100"/><div className="h-2 w-3/4 rounded bg-slate-100"/><div className="h-2 rounded bg-slate-100"/></div>
              <p className="border-t pt-2 text-xs font-normal whitespace-pre-wrap">{rodape}</p>
            </div>
          </div>
        </div>
      </section>
    </fieldset>
    <div className="sticky bottom-0 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
      <p role="status" className="text-sm text-teal-900">{aviso || (alterado ? "Alterações ainda não salvas" : nome)}</p>
      <button className="btn btn-primary" disabled={!alterado||ocupado||invalido}><Save size={16}/>{ocupado?"Aguarde…":"Salvar configurações"}</button>
      {erro&&<p className="w-full text-sm text-red-700" role="alert">{erro}</p>}
    </div>
  </form>;
}
