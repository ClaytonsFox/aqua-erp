"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { atender } from "./atender";
import { totalEmCentavos } from "@/lib/precos-progressivos";
import { planoAceitaCondicao, rotuloPagamento } from "@/lib/vendas";

type Conta = { id: string; nome: string };
type Adquirente = Conta & { parcelas_exclusivas: number | null; modalidade: string|null; prazo_recebimento_dias: number|null };
type Pedido = {
  id: string; numero: number; revisao: number; caixa_id: string | null; caixa_ate: string | null;
  clientes_fornecedores: { nome_razao_social: string };
  frete_valor: number; condicao_sugerida: string | null;
  pre_venda_itens: { quantidade: number; preco_unitario: number; desconto: number }[];
};
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const sugerida: Record<string, string> = { pix: "pix", dinheiro: "dinheiro", debito: "cartao_debito" };

export function FilaFinanceira({ operador }: { operador: string }) {
  const [db] = useState(createClient);
  const [pedidos, setPedidos] = useState<(Pedido & { travado: boolean })[]>([]);
  const [contas, setContas] = useState<Conta[]>([]);
  const [adquirentes, setAdquirentes] = useState<Adquirente[]>([]);
  const [busca, setBusca] = useState("");
  const [conta, setConta] = useState("");
  const [forma, setForma] = useState("");
  const [adquirente, setAdquirente] = useState("");
  const [parcelas, setParcelas] = useState(2);
  const [pedidoConfigurado, setPedidoConfigurado] = useState<string>();
  const [erro, setErro] = useState("");
  const [consultaErro, setConsultaErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [revisar, setRevisar] = useState(0);

  useEffect(() => {
    let ativo = true;
    void Promise.all([
      db.from("contas_financeiras").select("id,nome").eq("ativo",true).order("nome"),
      db.from("adquirentes_cartoes").select("id,nome,parcelas_exclusivas,modalidade,prazo_recebimento_dias,contas_financeiras!inner(ativo)").eq("ativo",true)
        .eq("exibir_em_vendas",true)
        .eq("contas_financeiras.ativo",true).order("nome"),
    ]).then(([bancos, cartoes]) => {
      if (!ativo) return;
      if (bancos.error || cartoes.error) setErro("Não foi possível carregar todas as opções de recebimento.");
      if (bancos.data) setContas(bancos.data);
      if (cartoes.data) setAdquirentes(cartoes.data);
    });
    return () => { ativo = false; };
  }, [db]);

  useEffect(() => {
    let ativo = true;
    async function listar() {
      let query = db.from("pre_vendas").select("id,numero,revisao,caixa_id,caixa_ate,frete_valor,condicao_sugerida,clientes_fornecedores!inner(nome_razao_social),pre_venda_itens(quantidade,preco_unitario,desconto)")
        .eq("status","aberta").gt("expira_em",new Date().toISOString()).order("atualizada_em",{ascending:false});
      const termo = busca.trim().replace(/[%_\\]/g,"");
      if (termo) query = query.ilike("clientes_fornecedores.nome_razao_social", "%" + termo + "%");
      const { data, error } = await query.limit(100).returns<Pedido[]>();
      if (!ativo) return;
      setConsultaErro(error ? "Fila de pré-vendas indisponível." : "");
      if (data) {
        const agora = Date.now();
        setPedidos(data.map(p => ({ ...p, travado: Boolean(p.caixa_ate && Date.parse(p.caixa_ate) > agora) })));
      }
    }
    void listar();
    const timer = window.setInterval(() => void listar(), 4000);
    return () => { ativo = false; window.clearInterval(timer); };
  }, [db, busca, revisar]);

  async function executar(pedido: Pedido, acao: "iniciar" | "devolver" | "receber", meio?: string) {
    setOcupado(true); setErro(""); setAviso("");
    try {
      const falha = await atender(pedido.id, pedido.revisao, acao, meio, conta, adquirente,
        meio === "cartao_credito_parcelado" ? parcelas : 1);
      if (falha) setErro(falha);
      else {
        if (acao === "iniciar") {
          setPedidoConfigurado(pedido.id); setForma(sugerida[pedido.condicao_sugerida ?? ""] ?? "");
          setConta(""); setAdquirente(""); setParcelas(2);
        } else setPedidoConfigurado(undefined);
        setAviso(acao === "receber" && meio?.startsWith("cartao_") ? "Venda confirmada. Consulte os recebíveis da adquirente em Contas a Receber."
          : { iniciar: "Atendimento iniciado. Confira o pagamento no pedido abaixo.", devolver: "Pré-venda devolvida ao vendedor.", receber: "Recebimento registrado." }[acao]);
      }
      setRevisar(valor => valor + 1);
    } catch { setErro("Não foi possível concluir. Confira a fila antes de tentar novamente."); }
    finally { setOcupado(false); }
  }

  return <>
    <div className="grid gap-2 rounded-xl bg-white p-4 shadow-sm">
      <label>Localizar cliente<input className="input" value={busca} onChange={e => setBusca(e.target.value)} /></label>
    </div>
    {(erro || consultaErro) && <p role="alert" className="text-red-700">{erro || consultaErro}</p>}
    {aviso && <p role="status">{aviso}</p>}
    {pedidos.length === 0 && !consultaErro && <p>Nenhuma pré-venda aberta.</p>}
    {pedidos.map(p => {
      const meio = pedidoConfigurado === p.id ? forma : sugerida[p.condicao_sugerida ?? ""] ?? "";
      const cartao = meio.startsWith("cartao_");
      const configuracaoAtual = pedidoConfigurado === p.id;
      const opcoesAdquirentes = adquirentes.filter(a => planoAceitaCondicao(a,meio)
        && (a.parcelas_exclusivas === null || meio === "cartao_credito_parcelado"));
      const plano = configuracaoAtual ? opcoesAdquirentes.find(a => a.id === adquirente) : undefined;
      const total = moeda.format(p.pre_venda_itens.reduce((soma, item) =>
        soma + totalEmCentavos(item.quantidade, item.preco_unitario) - Math.round(item.desconto * 100),
      Math.round(p.frete_valor * 100)) / 100);
      return <article key={p.id} className="grid gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">#{p.numero} · {p.clientes_fornecedores.nome_razao_social}</h2>
        <p>{total} · Revisão {p.revisao}{p.travado ? " · Em atendimento" : ""}</p>
        {p.condicao_sugerida && <p>Condição indicada: {p.condicao_sugerida.replace("_"," ").toUpperCase()}</p>}
        {p.frete_valor > 0 && <p>Frete incluído: {moeda.format(p.frete_valor)}</p>}
        <div className="flex flex-wrap gap-2">
          {p.travado && p.caixa_id === operador ? <>
            <fieldset className="grid w-full gap-2 rounded-xl border p-3">
              <legend className="px-1 font-semibold">Finalizar pedido #{p.numero}</legend>
              <label>Forma de pagamento<select className="input" value={meio} onChange={e => {
                setPedidoConfigurado(p.id); setForma(e.target.value); setConta(""); setAdquirente(""); setParcelas(2);
              }}>
                <option value="">Selecione</option><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option>
                {["cartao_debito","cartao_credito_vencimento","cartao_credito_parcelado"]
                  .map(codigo=><option key={codigo} value={codigo}>{rotuloPagamento(codigo)}</option>)}
              </select></label>
              {cartao ? <>
                <label>Adquirente<select className="input" value={plano?.id ?? ""} onChange={e => {
                  const escolhida = opcoesAdquirentes.find(a => a.id === e.target.value);
                  setPedidoConfigurado(p.id); setForma(meio); setAdquirente(e.target.value);
                  setParcelas(escolhida?.parcelas_exclusivas ?? 2);
                }}>
                  <option value="">Selecione a adquirente</option>{opcoesAdquirentes.map(item => <option key={item.id} value={item.id}>
                    {item.nome}{item.prazo_recebimento_dias === null ? " · prazo pendente" : ""}
                  </option>)}
                </select></label>
                {adquirentes.length === 0 && <p>Cadastre uma adquirente ativa com conta de repasse no Financeiro.</p>}
                {adquirentes.length > 0 && opcoesAdquirentes.length === 0 && <p>Nenhuma adquirente cadastrada para esta modalidade. Confira a forma aprovada na maquininha.</p>}
                {meio === "cartao_credito_parcelado" && <label>Número de parcelas<select className="input" value={plano?.parcelas_exclusivas ?? parcelas}
                  disabled={plano?.parcelas_exclusivas != null} onChange={e => setParcelas(Number(e.target.value))}>
                  {(plano?.parcelas_exclusivas ? [plano.parcelas_exclusivas] : Array.from({length:11},(_,i)=>i+2))
                    .map(n=><option key={n} value={n}>{n}x</option>)}
                </select></label>}
                <p className="text-sm">Confirme após a aprovação na maquininha. A venda ficará recebida. Acompanhe a operadora em Repasses de cartão.</p>
              </> : meio && <label>Conta de recebimento<select className="input" value={configuracaoAtual ? conta : ""} onChange={e => {
                setPedidoConfigurado(p.id); setForma(meio); setConta(e.target.value);
              }}>
                <option value="">Selecione a conta</option>{contas.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
              </select></label>}
            </fieldset>
            <button className="btn" disabled={ocupado} onClick={() => void executar(p, "devolver")}>Devolver ao vendedor</button>
            <button className="btn btn-primary" disabled={ocupado || !configuracaoAtual || !meio || (cartao ? !plano || plano.prazo_recebimento_dias === null : !conta)} onClick={() => {
              if (window.confirm(cartao ? "A maquininha aprovou " + total + "?" : "Confirma que recebeu " + total + "?")) void executar(p, "receber", meio);
            }}>{cartao ? "Registrar cartão aprovado" : "Confirmar recebimento"}</button>
          </> : <button className="btn" disabled={ocupado || p.travado} onClick={() => void executar(p, "iniciar")}>Iniciar atendimento</button>}
        </div>
      </article>;
    })}
  </>;
}
