"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { CampoRecibo, ReciboImpressao } from "@/components/recibo-impressao";

type Produto = { id: string; nome: string; unidade_medida: string; elegivel_app: boolean };
type Cliente = { id: string; nome_razao_social: string };
type Item = { produto_id: string; quantidade: number; preco_unitario: number };
type Pedido = {
  id: string; numero: number; revisao: number; cliente_id: string; vendedor_id: string;
  caixa_ate: string | null;
  clientes_fornecedores: Cliente | null; pre_venda_itens: Item[];
};
type Ordem = { criada_em: string; id: number; pre_venda_id: string; revisao: number; tipo: "separar" | "revisar" | "cancelar" | "liberar";
  tomada_em: string | null; enviada_em: string | null; tentativa_id: string | null; confirmada_manualmente: boolean; dados: {
  pedido: number; cliente: string; empresa_nome?: string; vendedor?: string; mensagem?: string;
  frete_valor?: number; telefone?: string; numero_endereco?: string; itens: { codigo?: string; produto: string; quantidade: number; unidade: string }[];
  entrega?: boolean; endereco_entrega?: string; frete_empresa?: string; observacoes?: string;
} };
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const quantidade = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const orientacaoExpedicao = {
  separar: "Separar · Aguardando pagamento",
  revisar: "Revisar separação · Aguardando pagamento",
  cancelar: "Cancelar separação",
  liberar: "Pagamento confirmado · Liberar entrega",
};
const total = (itens: Item[]) => itens.reduce((soma, item) => soma + Math.round(item.quantidade * item.preco_unitario * 100) / 100, 0);

export function PreVendas({ userId, operacao = false, administrador = false }: {
  userId: string; operacao?: boolean; administrador?: boolean;
}) {
  const vendedor = !operacao;
  const [db] = useState(createClient);
  const [visao, setVisao] = useState(vendedor ? "vendedor" : "expedicao");
  const [pedidos, setPedidos] = useState<(Pedido & { travado: boolean })[]>([]);
  const [ordens, setOrdens] = useState<(Ordem & { requerConferencia: boolean })[]>([]);
  const [impressao, setImpressao] = useState<Ordem>();
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [clienteBusca, setClienteBusca] = useState("");
  const [produtoBusca, setProdutoBusca] = useState("");
  const [cliente, setCliente] = useState<Cliente>();
  const [carrinho, setCarrinho] = useState<(Produto & { quantidade: string })[]>([]);
  const [editando, setEditando] = useState<Pedido>();
  const [erro, setErro] = useState("");
  const [consultaErro, setConsultaErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [revisar, setRevisar] = useState(0);

  useEffect(() => {
    let ativo = true;
    if (visao === "catalogo") return;
    async function carregar() {
      if (visao === "expedicao") {
        const campos = "id,criada_em,pre_venda_id,revisao,tipo,dados,tomada_em,enviada_em,tentativa_id,confirmada_manualmente";
        const [recentes, emProcessamento] = await Promise.all([
          db.from("expedicao_fila").select(campos).order("id",{ascending:false}).limit(30).returns<Ordem[]>(),
          db.from("expedicao_fila").select(campos).is("enviada_em",null).not("tomada_em","is",null).limit(2).returns<Ordem[]>(),
        ]);
        if (ativo) {
          setConsultaErro(recentes.error || emProcessamento.error ? "Fila da expedição indisponível." : "");
          if (recentes.data && emProcessamento.data) {
            const limite = Date.now() - 120_000;
            const emCurso = emProcessamento.data;
            const lista = [...emCurso, ...recentes.data.filter(ordem => !emCurso.some(p => p.id === ordem.id))];
            setOrdens(lista.map(ordem => ({
              ...ordem,
              requerConferencia: Boolean(ordem.tomada_em && !ordem.enviada_em && Date.parse(ordem.tomada_em) <= limite),
            })));
          }
        }
        return;
      }
      const query = db.from("pre_vendas").select("id,numero,revisao,cliente_id,vendedor_id,caixa_ate,clientes_fornecedores!inner(id,nome_razao_social),pre_venda_itens(produto_id,quantidade,preco_unitario)")
        .eq("vendedor_id",userId).eq("status","aberta").gt("expira_em",new Date().toISOString()).order("atualizada_em",{ascending:false});
      const {data,error} = await query.limit(100).returns<Pedido[]>();
      if (ativo) {
        setConsultaErro(error ? "Fila de pré-vendas indisponível." : "");
        if (data) {
          const agora = Date.now();
          setPedidos(data.map(p => ({ ...p, travado: Boolean(p.caixa_ate && Date.parse(p.caixa_ate) > agora) })));
        }
      }
    }
    void carregar();
    const timer = window.setInterval(() => { void carregar(); }, 4000);
    return () => { ativo = false; window.clearInterval(timer); };
  }, [db, visao, userId, revisar]);

  useEffect(() => {
    if (!vendedor || !clienteBusca.trim()) return;
    let ativo = true;
    const timer = window.setTimeout(async () => {
      const termo = clienteBusca.trim().replace(/[%_\\]/g,"");
      const { data } = await db.from("clientes_fornecedores").select("id,nome_razao_social").in("tipo",["cliente","ambos"])
        .eq("ativo",true).ilike("nome_razao_social", "%" + termo + "%").order("nome_razao_social").limit(12);
      if (ativo) setClientes(data ?? []);
    }, 220);
    return () => { ativo = false; window.clearTimeout(timer); };
  }, [clienteBusca, db, vendedor]);

  useEffect(() => {
    if (!produtoBusca.trim() || (visao !== "vendedor" && visao !== "catalogo")) return;
    let ativo = true;
    const timer = window.setTimeout(async () => {
      const termo = produtoBusca.trim().replace(/[%_\\]/g,"");
      let query = db.from("produtos").select("id,nome,unidade_medida,elegivel_app").eq("ativo",true)
        .ilike("nome", "%" + termo + "%").order("nome").limit(12);
      if (visao === "vendedor") query = query.eq("elegivel_app",true);
      const { data } = await query;
      if (ativo) setProdutos(data ?? []);
    }, 220);
    return () => { ativo = false; window.clearTimeout(timer); };
  }, [produtoBusca, db, visao, revisar]);

  async function executar(acao: () => PromiseLike<{error: {message: string} | null}>, mensagem: string) {
    setOcupado(true); setErro(""); setAviso("");
    try {
      const {error} = await acao();
      if (error) { setErro(error.message); return false; }
      setAviso(mensagem);
      setRevisar(value=>value+1);
      return true;
    } catch { setErro("Não foi possível concluir a operação."); return false; }
    finally { setOcupado(false); }
  }

  async function salvar(event: FormEvent) {
    event.preventDefault();
    if (!cliente || !carrinho.length) { setErro("Escolha um cliente e adicione produtos."); return; }
    if (await executar(() => db.rpc("salvar_pre_venda",{
      p_id:editando?.id ?? null, p_revisao:editando?.revisao ?? null, p_cliente:cliente.id,
      p_itens:carrinho.map(item=>({produto_id:item.id,quantidade:Number(item.quantidade)})),
    }),"Pré-venda enviada ao caixa e à expedição.")) {
      setEditando(undefined); setCliente(undefined); setCarrinho([]); setClienteBusca(""); setProdutoBusca("");
    }
  }

  async function abrir(pedido: Pedido) {
    const {data,error} = await db.from("produtos").select("id,nome,unidade_medida,elegivel_app").in("id",pedido.pre_venda_itens.map(i=>i.produto_id));
    if (error || !data || data.length !== pedido.pre_venda_itens.length) { setErro("Não foi possível carregar os itens."); return; }
    setCliente(pedido.clientes_fornecedores ?? undefined);
    setCarrinho(data.map(produto=>({...produto,quantidade:String(pedido.pre_venda_itens.find(i=>i.produto_id===produto.id)?.quantidade)})));
    setEditando(pedido);
  }

  return <main className="mx-auto grid max-w-3xl gap-4 p-4 sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-bold">{operacao ? "Expedição de pré-vendas" : "AquaERP Vendas"}</h1>
      {operacao && <Link href="/estoque" className="btn">Voltar ao Estoque</Link>}
    </header>
    {operacao && administrador && <nav className="flex flex-wrap gap-2" aria-label="Áreas da operação">
      {[["expedicao","Expedição"],["catalogo","Produtos do app"]].map(([id,label]) => <button key={String(id)} aria-pressed={visao===id} className={visao===id?"btn btn-primary":"btn"}
          onClick={()=>{setProdutoBusca("");setProdutos([]);setConsultaErro("");setErro("");setAviso("");setVisao(String(id));}}>{label}</button>)}
    </nav>}
    {(erro || consultaErro) && <p role="alert" className="text-red-700">{erro || consultaErro}</p>}
    {aviso && <p role="status" className="text-emerald-800">{aviso}</p>}
    {visao==="vendedor" && <form onSubmit={salvar} className="grid gap-3 rounded-xl bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold">{editando ? "Editar pré-venda #" + editando.numero : "Nova pré-venda"}</h2>
      <label>Cliente<input className="input" value={clienteBusca} onChange={e=>setClienteBusca(e.target.value)} placeholder="Buscar por nome" /></label>
      {cliente && <p className="font-semibold">{cliente.nome_razao_social}</p>}
      {clienteBusca && clientes.map(item=><button type="button" className="btn" key={item.id} onClick={()=>{setCliente(item);setClienteBusca("");}}>{item.nome_razao_social}</button>)}
      <label>Produto<input className="input" value={produtoBusca} onChange={e=>setProdutoBusca(e.target.value)} placeholder="Buscar produto elegível" /></label>
      {produtoBusca && produtos.map(item=><button type="button" className="btn" key={item.id} onClick={()=>{
        setCarrinho(atual=>atual.some(p=>p.id===item.id)?atual:[...atual,{...item,quantidade:"1"}]);setProdutoBusca("");
      }}>{item.nome}</button>)}
      {carrinho.map(item=><div className="flex flex-wrap items-center gap-2" key={item.id}>
        <label className="min-w-36 flex-1">{item.nome} · {item.unidade_medida}
          <input className="input" required type="number" min="0.001" step="0.001" value={item.quantidade}
            onChange={e=>setCarrinho(atual=>atual.map(p=>p.id===item.id?{...p,quantidade:e.target.value}:p))} />
        </label>
        <button type="button" className="btn" onClick={()=>setCarrinho(atual=>atual.filter(p=>p.id!==item.id))}>Remover</button>
      </div>)}
      <button className="btn btn-primary" disabled={ocupado}>Confirmar pré-venda</button>
    </form>}
    {visao==="catalogo" && <section className="grid gap-3 rounded-xl bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold">Produtos do app</h2>
      <label>Buscar produto<input className="input" value={produtoBusca} onChange={e=>setProdutoBusca(e.target.value)} /></label>
      {produtoBusca.trim() && produtos.map(produto => <div key={produto.id} className="flex flex-wrap items-center justify-between gap-2">
        <span>{produto.nome}</span>
        <button type="button" className="btn" disabled={ocupado} onClick={() => void executar(
          () => db.rpc("definir_produto_app_vendas", { p_id: produto.id, p_elegivel: !produto.elegivel_app }),
          produto.elegivel_app ? "Produto retirado do app." : "Produto disponível no app.",
        )}>{produto.elegivel_app ? "Retirar do app" : "Disponibilizar no app"}</button>
      </div>)}
    </section>}
    {visao==="vendedor" && <section className="grid gap-2">
      <h2 className="text-lg font-semibold">Pré-vendas abertas</h2>
      {pedidos.length===0 && !consultaErro && <p>Nenhuma pré-venda encontrada.</p>}
      {pedidos.map(p=>{
        const { travado } = p;
        return <article key={p.id} className="grid gap-2 rounded-xl bg-white p-4 shadow-sm">
          <h3 className="font-semibold">#{p.numero} · {p.clientes_fornecedores?.nome_razao_social}</h3>
          <p>{moeda.format(total(p.pre_venda_itens))} · Revisão {p.revisao}{travado ? " · Em atendimento" : ""}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn" disabled={ocupado || travado} onClick={()=>void abrir(p)}>Editar itens</button>
            <button className="btn" disabled={ocupado || travado} onClick={()=>{
              if (window.confirm("Cancelar esta pré-venda e liberar o estoque?")) void executar(()=>db.rpc("cancelar_pre_venda",{p_id:p.id,p_revisao:p.revisao}),"Pré-venda cancelada.");
            }}>Cancelar</button>
          </div>
        </article>;
      })}
    </section>}
    {visao==="expedicao" && <section className="grid gap-2">
      <h2 className="text-lg font-semibold">Fila da expedição</h2>
      {ordens.length===0 && !consultaErro && <p>Nenhuma ordem na fila.</p>}
      {ordens.map(o=><article key={o.id} className="rounded-xl bg-white p-4 shadow-sm">
        <h3 className="font-semibold">#{o.dados.pedido} · {o.dados.cliente}</h3>
        <p><strong>{o.tipo==="liberar"?"Caixa":"Expedição"}</strong> · {orientacaoExpedicao[o.tipo]} · Revisão {o.revisao}</p>
        <p className="mt-1 text-sm text-slate-600">{o.enviada_em
          ? o.confirmada_manualmente ? "Impressão confirmada pela expedição"
            : o.tipo === "liberar" ? "Envio automático registrado" : "Enviada ao Windows"
          : o.requerConferencia ? "Confira a Bematech e a fila do Windows antes de reenviar"
          : o.tomada_em ? "Enviando à impressora" : "Aguardando impressão automática"}</p>
        <ul className="mt-2">{o.dados.itens.map((i,index)=><li key={index}>{i.quantidade} {i.unidade} · {i.produto}</li>)}</ul>
        <button type="button" className="btn mt-3" onClick={() => setImpressao(o)}>Imprimir ordem</button>
        {o.tipo === "liberar" && o.dados.entrega && <div className="mt-2 flex flex-wrap gap-2">
          {[["liberado","Liberado"],["impedido","Impedido"],["em_transporte","Em transporte"]].map(([id,label]) =>
            <button key={id} type="button" className="btn" disabled={ocupado} onClick={() => void executar(
              () => db.rpc("atualizar_transporte_pre_venda",{p_id:o.pre_venda_id,p_situacao:id}),
              "Acompanhamento atualizado para " + label.toLowerCase() + ".",
            )}>{label}</button>)}
        </div>}
        {o.requerConferencia && o.tentativa_id && <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={ocupado} onClick={() => void executar(() => db.rpc("conferir_impressao_expedicao", {
            p_id: o.id, p_tentativa: o.tentativa_id, p_saiu: true,
          }), "Impressão confirmada.")}>A via saiu</button>
          <button type="button" className="btn" disabled={ocupado} onClick={() => {
            if (window.confirm("Confirma que nenhuma via saiu e que a ordem também não está na fila do Windows?"))
              void executar(() => db.rpc("conferir_impressao_expedicao", {
                p_id: o.id, p_tentativa: o.tentativa_id, p_saiu: false,
              }), "Ordem devolvida à fila de impressão.");
          }}>Reenviar à fila</button>
        </div>}
      </article>)}
    </section>}
    {impressao && impressao.tipo!=="liberar" && <ViaExpedicao ordem={impressao} fechar={()=>setImpressao(undefined)} />}
    {impressao && impressao.tipo==="liberar" && <ReciboImpressao title={`Ordem de expedição #${impressao.dados.pedido}`}
      company={{ name: "Ordem de expedição" }} modelo="venda" close={() => setImpressao(undefined)}>
      <p className="voucher-section text-center font-bold uppercase">{orientacaoExpedicao[impressao.tipo]}</p>
      <dl className="voucher-section">
        <CampoRecibo label="Pedido">#{impressao.dados.pedido}</CampoRecibo>
        <CampoRecibo label="Revisão">{impressao.revisao}</CampoRecibo>
        <CampoRecibo label="Cliente">{impressao.dados.cliente}</CampoRecibo>
        <CampoRecibo label="Endereço">{impressao.dados.endereco_entrega}</CampoRecibo>
        <CampoRecibo label="Transportadora">{impressao.dados.frete_empresa}</CampoRecibo>
        <CampoRecibo label="Observações">{impressao.dados.observacoes}</CampoRecibo>
      </dl>
    </ReciboImpressao>}
  </main>;
}

function ViaExpedicao({ordem,fechar}:{ordem:Ordem;fechar:()=>void}) {
  const d=ordem.dados;
  const instante=new Date(ordem.criada_em);
  const timeZone="America/Sao_Paulo";
  return <ReciboImpressao title={"Expedição #"+d.pedido} company={{name:d.empresa_nome||"AquaERP"}} modelo="venda" close={fechar}>
    <div className="break-words text-left">
      <h3 className="my-2 border-t pt-1 text-center font-bold underline">EXPEDIÇÃO</h3>
      {process.env.NEXT_PUBLIC_AQUA_AMBIENTE==="homologacao" && <p className="text-center text-xs">HOMOLOGAÇÃO - SEM VALOR FISCAL</p>}
      {ordem.tipo!=="separar" && <strong>{orientacaoExpedicao[ordem.tipo]} · Revisão {ordem.revisao}</strong>}
      <div className="grid grid-cols-2"><span>Data: {instante.toLocaleDateString("pt-BR",{timeZone})}</span>
        <span>Hora: {instante.toLocaleTimeString("pt-BR",{timeZone,hour:"2-digit",minute:"2-digit"})}</span></div>
      <p>Pedido: #{d.pedido}</p><p>Vendedor: {d.vendedor}</p><p>Cliente: {d.cliente}</p>
      {Number(d.frete_valor)>0 && <div className="mt-3 border-t pt-1">
        <h3 className="mb-2 text-center font-bold underline">DELIVERY</h3>
        <p>Rua: {d.endereco_entrega}</p>
        <div className="flex justify-between"><span>Nº: {d.numero_endereco}</span><span>Telefone: {d.telefone}</span></div>
        <p>Transportadora: {d.frete_empresa}</p><p>Obs.: {d.observacoes}</p>
      </div>}
      {ordem.tipo!=="cancelar" && <>
        <table className="mt-3 w-full table-fixed border-y border-black text-xs">
          <thead><tr className="divide-x divide-black border-b border-black text-center"><th className="w-[29%]">Cód.</th><th>Descrição</th><th className="w-1/4">Qtd.</th></tr></thead>
          <tbody>{d.itens.map((item,i)=><tr key={i} className="divide-x divide-black align-top [break-inside:avoid]">
            <td className="py-2">{item.codigo}</td><td className="p-2">{item.produto}</td>
            <td className="py-2 text-center">{quantidade.format(item.quantidade)} {item.unidade}</td></tr>)}</tbody>
        </table>
        {d.mensagem && <p className="border-b border-black py-2 text-center whitespace-pre-wrap">{d.mensagem}</p>}
      </>}
    </div>
  </ReciboImpressao>;
}
