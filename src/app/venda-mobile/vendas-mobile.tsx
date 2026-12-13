"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ClipboardList, Fish, Grid2X2, House, Plus, RefreshCw, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { categoriasEstoque } from "@/lib/categorias-estoque";
import { camposFaixas, cotarProduto, lerQuantidade, totalEmCentavos, type ProdutoComPrecos } from "@/lib/precos-progressivos";

// Em redes locais sem HTTPS, randomUUID pode estar indisponível no celular.
function novaChaveEnvio() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

type Cliente = { id: string; nome_razao_social: string; endereco: string | null; cidade: string | null; estado: string | null };
type Produto = ProdutoComPrecos & { id: string; nome: string; codigo: string | null; categoria: string; unidade_medida: string };
type Linha = { produto: Produto; quantidade: number; desconto: number };
type DadosPedido = {
  condicao_sugerida: string; entrega: boolean; endereco_entrega: string; frete_empresa: string;
  frete_valor: number; observacoes: string;
};
type Pedido = DadosPedido & {
  id: string; numero: number; revisao: number; status: string; status_entrega: string | null; caixa_ate: string | null; expira_em: string;
  clientes_fornecedores: Cliente; pre_venda_itens: { produto_id: string; quantidade: number; preco_unitario: number; desconto: number }[];
};
type Venda = { id: string; numero: number; cliente_id: string; data_venda: string; total: number; status: string };
type Titulo = { descricao: string; vencimento: string; situacao: string };
type Campanha = { id: string; titulo: string; descricao: string | null; fim: string };
type Comissao = { id: string; valor: number; situacao: string; competencia: string };

const pagamentos = [
  ["dinheiro","DINHEIRO"],["pix","PIX"],["credito","CRÉDITO"],["debito","DÉBITO"],["a_combinar","A COMBINAR"],
];
const categorias = { ...categoriasEstoque, racao: "Rações" };
const situacoesEntrega: Record<string, string> = { impedido: "Impedido", em_transporte: "Em transporte" };
const dadosIniciais: DadosPedido = { condicao_sugerida: "", entrega: false, endereco_entrega: "", frete_empresa: "", frete_valor: 0, observacoes: "" };
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const exibir = (centavos: number) => moeda.format(centavos / 100);
const enderecoCliente = (cliente?: Cliente) => cliente?.endereco
  ? [cliente.endereco, [cliente.cidade, cliente.estado].filter(Boolean).join(" - ")].filter(Boolean).join(", ") : "";
const camposCliente = "id,nome_razao_social,endereco,cidade,estado";
const camposProduto = "id,nome,codigo,categoria,unidade_medida,preco_venda," + camposFaixas;
const classeCard = "grid gap-3 rounded-2xl border border-slate-200 bg-white p-4";
const classeCampo = "input w-full";
const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function VendasMobile({ usuario, nome, podeDescontar }: { usuario: string; nome: string; podeDescontar: boolean }) {
  const [db] = useState(createClient);
  const [tela, setTela] = useState("inicio");
  const [produtoBusca, setProdutoBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [produto, setProduto] = useState<Produto>();
  const [qtd, setQtd] = useState("1");
  const [desconto, setDesconto] = useState("");
  const [modoDesconto, setModoDesconto] = useState("valor");
  const [clienteBusca, setClienteBusca] = useState("");
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cliente, setCliente] = useState<Cliente>();
  const [ficha, setFicha] = useState<Cliente>();
  const [retornoCadastro, setRetornoCadastro] = useState("pedido");
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [catalogoCarregado, setCatalogoCarregado] = useState(false);
  const [itens, setItens] = useState<Linha[]>([]);
  const [dados, setDados] = useState(dadosIniciais);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [vendas, setVendas] = useState<Venda[]>([]);
  const [titulos, setTitulos] = useState<Titulo[]>([]);
  const [campanhasAtivas, setCampanhasAtivas] = useState<Campanha[]>([]);
  const [comissoes, setComissoes] = useState<Comissao[]>([]);
  const [chaveEnvio, setChaveEnvio] = useState<string>();
  const [editando, setEditando] = useState<Pedido>();
  const [recuperando, setRecuperando] = useState(false);
  const [agora, setAgora] = useState(0);
  const [revisao, setRevisao] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [erroConsulta, setErroConsulta] = useState("");
  const [aviso, setAviso] = useState("");
  const [ultimaAtualizacao, setUltimaAtualizacao] = useState<string>();
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const atualizar = () => setOnline(navigator.onLine);
    atualizar();
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);

  useEffect(() => {
    let ativo = true;
    async function carregar() {
      const [ped, vend, prod, ofertas, extrato] = await Promise.all([
        db.from("pre_vendas").select(`id,numero,revisao,status,status_entrega,caixa_ate,expira_em,condicao_sugerida,entrega,endereco_entrega,frete_empresa,frete_valor,observacoes,clientes_fornecedores!inner(${camposCliente}),pre_venda_itens(produto_id,quantidade,preco_unitario,desconto)`)
          .eq("vendedor_id",usuario).order("atualizada_em",{ascending:false}).limit(60).returns<Pedido[]>(),
        db.from("vendas").select("id,numero,cliente_id,data_venda,total,status").eq("criado_por",usuario)
          .order("data_venda",{ascending:false}).order("numero",{ascending:false}).limit(100).returns<Venda[]>(),
        db.from("produtos").select(camposProduto).eq("ativo",true).eq("elegivel_app",true)
          .order("nome").limit(200).returns<Produto[]>(),
        db.from("campanhas_vendas_app").select("id,titulo,descricao,fim").order("fim").limit(30).returns<Campanha[]>(),
        db.from("comissoes_vendas_app").select("id,valor,situacao,competencia").order("competencia",{ascending:false}).limit(50).returns<Comissao[]>(),
      ]);
      if (!ativo) return;
      setAgora(Date.now());
      if (ped.data) setPedidos(ped.data);
      if (vend.data) setVendas(vend.data);
      if (prod.data) {
        setProdutos(prod.data);
        setCatalogoCarregado(true);
      }
      if (ofertas.data) setCampanhasAtivas(ofertas.data);
      if (extrato.data) setComissoes(extrato.data);
      const falha = ped.error || vend.error || prod.error || ofertas.error || extrato.error;
      setErroConsulta(falha ? "Não foi possível sincronizar todos os dados." : "");
      if (!falha) setUltimaAtualizacao(new Date().toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}));
    }
    void carregar();
    const timer = window.setInterval(() => void carregar(), 8000);
    return () => { ativo=false; window.clearInterval(timer); };
  }, [db, usuario, revisao]);

  useEffect(() => {
    let ativo = true;
    if (clienteBusca.trim().length < 2) return;
    const timer = window.setTimeout(async () => {
      const { data } = await db.rpc("buscar_clientes_app",{p_busca:clienteBusca.trim()});
      if (ativo) setClientes(Array.isArray(data) ? data as Cliente[] : []);
    }, 200);
    return () => { ativo=false; window.clearTimeout(timer); };
  }, [db, clienteBusca]);

  useEffect(() => {
    if (!ficha) return;
    let ativo = true;
    void db.rpc("consulta_financeira_app",{p_cliente:ficha.id}).then(({data,error}) => {
      if (!ativo) return;
      if (error) setErro("Consulta financeira indisponível.");
      setTitulos(Array.isArray(data) ? data as Titulo[] : []);
    });
    return () => { ativo=false; };
  }, [db,ficha]);

  const subtotal = itens.reduce((soma,linha) => soma + totalEmCentavos(linha.quantidade,cotarProduto(linha.produto,linha.quantidade).preco) - linha.desconto,0);
  const frete = dados.entrega ? Math.round(dados.frete_valor * 100) : 0;
  const total = subtotal + frete;
  const cotacao = produto ? cotarProduto(produto,lerQuantidade(qtd) ?? 1) : undefined;
  const termoProduto = normalizar(produtoBusca.trim());
  const opcoesProdutos = produtos.filter(p => (!categoria || p.categoria===categoria) &&
    normalizar(p.nome+" "+(p.codigo ?? "")).includes(termoProduto));
  const mostrarProdutos = Boolean(categoria || termoProduto);
  const campanhas = produtos.flatMap(p => p.produto_faixas_preco.filter(f => f.ativo && f.preco_unitario<p.preco_venda).map(f => ({produto:p.nome,faixa:f})));

  function ir(destino: string) {
    setTela(destino); setErro(""); setAviso(""); setClienteBusca(""); setClientes([]);
  }

  function limparPedido() {
    setEditando(undefined); setItens([]); setDados(dadosIniciais); setCliente(undefined);
    setRecuperando(false);
    setChaveEnvio(undefined);
    setProduto(undefined); setProdutoBusca(""); setQtd("1"); setDesconto(""); setCategoria("");
  }

  function selecionarCliente(selecionado: Cliente) {
    setCliente(selecionado); setClienteBusca(""); setClientes([]);
    setDados(atual => ({ ...atual, endereco_entrega: atual.entrega ? enderecoCliente(selecionado) : "" }));
  }

  function filtrarCategoria(novaCategoria: string) {
    setCategoria(novaCategoria);
    setProdutoBusca("");
    setProduto(undefined);
    setQtd("1");
    setDesconto("");
  }

  function adicionar(event: FormEvent) {
    event.preventDefault();
    setErro("");
    const quantidade = lerQuantidade(qtd);
    if (!produto || !quantidade) { setErro("Selecione um produto e informe a quantidade."); return; }
    if (itens.some(item => item.produto.id === produto.id)) {
      setErro("Este produto já está no pedido. Abra o item para editar a quantidade."); return;
    }
    const bruto = totalEmCentavos(quantidade,cotarProduto(produto,quantidade).preco);
    const valor = Number(desconto.replace(",",".") || "0");
    const reducao = modoDesconto === "percentual" ? Math.round(bruto * valor / 100) : Math.round(valor * 100);
    if (!Number.isFinite(valor) || reducao < 0 || reducao > bruto || (reducao && !podeDescontar)) {
      setErro("Confira o desconto do item."); return;
    }
    setItens(atual => [...atual,{produto,quantidade,desconto:reducao}]);
    setProduto(undefined); setProdutoBusca(""); setQtd("1"); setDesconto("");
  }

  async function enviar() {
    if (ocupado || !cliente || !itens.length || !dados.condicao_sugerida || (dados.entrega && !dados.endereco_entrega.trim())) return;
    if (!online) { setErro("Sem conexão. Mantenha o pedido aberto e tente novamente quando estiver online."); return; }
    setErro(""); setOcupado(true);
    const chave = chaveEnvio ?? novaChaveEnvio();
    setChaveEnvio(chave);
    try {
      const { error } = await db.rpc(recuperando ? "recuperar_pedido_app" : "salvar_pedido_app",{
        p_id:editando?.id ?? null,p_revisao:editando?.revisao ?? null,p_cliente:cliente.id,p_detalhes:{...dados,chave_envio:chave},
        p_itens:itens.map(i=>({produto_id:i.produto.id,quantidade:i.quantidade,desconto:i.desconto/100,
          preco_unitario:cotarProduto(i.produto,i.quantidade).preco})),
      });
      if (error) { setErro(error.code==="P0001" ? error.message : "O ERP não confirmou o envio. Confira a fila antes de tentar novamente."); return; }
      limparPedido(); ir("pedidos");
      setAviso(recuperando ? "Pedido recuperado. A nova revisão foi enviada ao ERP e à expedição." : "Pedido enviado ao ERP e à expedição.");
      setRevisao(n=>n+1);
    } catch { setErro("Conexão interrompida. Confira Meus pedidos antes de reenviar."); }
    finally { setOcupado(false); }
  }

  async function abrir(pedido: Pedido, recuperar = false) {
    const { data } = await db.from("produtos").select(camposProduto).in("id",pedido.pre_venda_itens.map(i=>i.produto_id)).returns<Produto[]>();
    if (!data || (!recuperar && data.length !== pedido.pre_venda_itens.length)) { setErro("Não foi possível abrir os itens."); return; }
    limparPedido();
    setEditando(pedido); setRecuperando(recuperar); setCliente(pedido.clientes_fornecedores);
    setDados({ condicao_sugerida:pedido.condicao_sugerida ?? "",entrega:pedido.entrega,endereco_entrega:pedido.endereco_entrega ?? "",
      frete_empresa:pedido.frete_empresa ?? "",frete_valor:pedido.frete_valor,observacoes:pedido.observacoes ?? "" });
    const linhas = pedido.pre_venda_itens.flatMap(item => {
      const produto = data.find(p=>p.id===item.produto_id);
      return produto ? [{ produto,quantidade:item.quantidade,desconto:Math.round(item.desconto*100) }] : [];
    });
    setItens(linhas);
    ir("pedido");
    if (recuperar && linhas.length !== pedido.pre_venda_itens.length) setAviso("Há produtos indisponíveis. Revise os itens antes de recuperar o pedido.");
  }

  async function cancelar(pedido: Pedido) {
    if (!window.confirm("Cancelar este pedido e liberar a reserva?")) return;
    setOcupado(true);
    try {
      const { error } = await db.rpc("cancelar_pre_venda",{p_id:pedido.id,p_revisao:pedido.revisao});
      if (error) setErro(error.message); else { setAviso("Pedido cancelado."); setRevisao(n=>n+1); }
    } finally { setOcupado(false); }
  }

  async function cadastrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const campos = new FormData(event.currentTarget);
    setOcupado(true); setErro("");
    try {
      const { data, error } = await db.rpc("cadastrar_cliente_app",{
        p_nome:campos.get("nome"),p_documento:campos.get("documento"),p_telefone:campos.get("telefone"),p_endereco:campos.get("endereco"),
      });
      const cadastro = Array.isArray(data) ? data[0] as Cliente | undefined : undefined;
      if (error || !cadastro) { setErro(error?.code==="P0001" ? error.message : "Cadastro não confirmado pelo ERP."); return; }
      if (retornoCadastro==="pedido") selecionarCliente(cadastro); else setFicha(cadastro);
      ir(retornoCadastro==="pedido" ? "pedido" : "ficha"); setAviso("Cliente cadastrado no ERP.");
    } finally { setOcupado(false); }
  }

  function abrirCadastro(retorno: string) { setRetornoCadastro(retorno); ir("cadastro"); }
  function abrirFicha(item: Cliente) { setTitulos([]); setFicha(item); ir("ficha"); }

  const buscaCliente = (escolher: (selecionado: Cliente) => void) => <>
    <label className="grid gap-1">Cliente
      <input className={classeCampo} type="search" value={clienteBusca}
        onChange={e=>{setClientes([]);setClienteBusca(e.target.value);}} placeholder="Nome, CPF/CNPJ ou telefone" />
    </label>
    {clienteBusca.trim().length>=2 && clientes.map(c => <button type="button" key={c.id} className="btn justify-start" onClick={()=>escolher(c)}>{c.nome_razao_social}</button>)}
  </>;

  return <main className="mx-auto grid max-w-md gap-4 px-3 pb-4 text-[#102a24] sm:px-4">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 py-3">
      <strong className="flex items-center gap-2 text-[#087f6a]"><Fish size={20}/> AquaERP Vendas</strong>
      <button type="button" className="btn" onClick={()=>ir("sync")}><RefreshCw size={15}/>{online ? "Sincronização" : "Sem conexão"}</button>
    </header>
    {(erro || erroConsulta) && <p role="alert" className="text-sm text-red-700">{erro || erroConsulta}</p>}
    {aviso && <p role="status" className="text-sm text-emerald-800">{aviso}</p>}

    {tela==="inicio" && <section className={classeCard}>
      <h1 className="text-xl font-bold">Olá, {nome}!</h1>
      <button className="btn btn-primary" onClick={()=>ir("pedido")}><Plus size={18}/> Novo pedido</button>
      <button className="btn" onClick={()=>ir("pedidos")}>Acompanhar meus pedidos</button>
      <button className="btn" onClick={()=>ir("promocoes")}>Promoções e campanhas</button>
      {campanhasAtivas[0] && <p><strong>{campanhasAtivas[0].titulo}</strong> · Até {campanhasAtivas[0].fim.split("-").reverse().join("/")}</p>}
      <button className="btn" onClick={()=>ir("comissoes")}>Minhas comissões</button>
    </section>}

    {tela==="pedido" && <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{editando ? (recuperando ? "Recuperar pedido #" : "Editar pedido #") + editando.numero : "Novo pedido"}</h1>
        <button className="btn" onClick={()=>ir("pedidos")}>Meus pedidos</button>
      </div>
      {recuperando && <p className="text-sm">Revise os itens e valores. Ao confirmar, o ERP verifica o estoque e cria uma nova reserva para o mesmo pedido.</p>}
      <div className={classeCard}>
        {buscaCliente(selecionarCliente)}
        {cliente && <strong>{cliente.nome_razao_social}</strong>}
        <button className="btn" onClick={()=>abrirCadastro("pedido")}>Cadastrar cliente</button>
      </div>
      <form onSubmit={adicionar} className={classeCard}>
        <div className="flex flex-wrap gap-2" aria-label="Categorias">
          <button type="button" aria-pressed={!categoria} className={categoria ? "btn" : "btn btn-primary"} onClick={()=>filtrarCategoria("")}>Todos</button>
          {Object.entries(categorias).map(([id,label])=><button type="button" key={id} aria-pressed={categoria===id}
            className={categoria===id ? "btn btn-primary" : "btn"} onClick={()=>filtrarCategoria(id)}>{label}</button>)}
        </div>
        <label>Produto<input className={classeCampo} type="search" value={produtoBusca} onChange={e=>{setProdutoBusca(e.target.value);setProduto(undefined);}} placeholder="Nome ou código" /></label>
        {mostrarProdutos ? <div className="grid max-h-64 gap-2 overflow-y-auto" aria-label="Produtos encontrados">
          {opcoesProdutos.length === 0 && <p role="status" className="text-sm text-slate-600">
            {!catalogoCarregado ? "Catálogo ainda indisponível." : "Nenhum produto liberado para este filtro."}
          </p>}
          {opcoesProdutos.map(p => <button key={p.id} type="button" className="btn justify-start whitespace-normal text-left"
            aria-pressed={produto?.id===p.id} onClick={()=>setProduto(p)}>
            {p.nome}
          </button>)}
        </div> : <label>Selecionar produto<select className={classeCampo} value={produto?.id ?? ""} onChange={e=>setProduto(produtos.find(p=>p.id===e.target.value))}>
          <option value="">Escolha um produto</option>{opcoesProdutos.map(p=><option value={p.id} key={p.id}>{p.nome}</option>)}
        </select></label>}
        <div className="grid grid-cols-2 gap-2">
          <label>Quantidade<input className={classeCampo} inputMode="decimal" required value={qtd} onChange={e=>setQtd(e.target.value)} /></label>
          <label>Preço unitário (R$)<input className={classeCampo} readOnly value={cotacao ? cotacao.preco.toFixed(2).replace(".",",") : ""} /></label>
        </div>
        {podeDescontar && <div className="grid grid-cols-2 gap-2">
          <label>Desconto<input className={classeCampo} inputMode="decimal" value={desconto} onChange={e=>setDesconto(e.target.value)} /></label>
          <label>Tipo de desconto<select className={classeCampo} value={modoDesconto} onChange={e=>setModoDesconto(e.target.value)}><option value="valor">Valor (R$)</option><option value="percentual">Percentual (%)</option></select></label>
        </div>}
        <button className="btn btn-primary" disabled={!produto}><Plus size={16}/> Adicionar produto</button>
      </form>
      <div className={classeCard}>
        <h2 className="font-semibold">Itens do pedido</h2>
        {!itens.length && <p className="text-sm text-slate-600">Nenhum item adicionado.</p>}
        {itens.map(i=><article key={i.produto.id} className="grid gap-2 border-t border-slate-100 pt-2">
          <strong>{i.produto.nome}</strong>
          <p className="text-sm">{i.quantidade} {i.produto.unidade_medida} · {exibir(totalEmCentavos(i.quantidade,cotarProduto(i.produto,i.quantidade).preco)-i.desconto)}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={()=>{setProduto(i.produto);setProdutoBusca("");setCategoria("");setQtd(String(i.quantidade));setDesconto(String(i.desconto/100));setModoDesconto("valor");setItens(a=>a.filter(j=>j!==i));}}>Editar item</button>
            <button className="btn" onClick={()=>setItens(a=>a.filter(j=>j!==i))}>Remover</button>
          </div>
        </article>)}
      </div>
      <div className={classeCard}>
        <label>Condição de pagamento<select className={classeCampo} value={dados.condicao_sugerida} onChange={e=>setDados(d=>({...d,condicao_sugerida:e.target.value}))}>
          <option value="">Selecione</option>{pagamentos.map(([id,label])=><option value={id} key={id}>{label}</option>)}
        </select></label>
        <label>Pedido para entrega?<select className={classeCampo} value={dados.entrega?"sim":"nao"} onChange={e=>{
          const entrega=e.target.value==="sim";
          setDados(d=>entrega ? {...d,entrega,endereco_entrega:d.endereco_entrega || enderecoCliente(cliente)} : {...d,entrega,endereco_entrega:"",frete_empresa:"",frete_valor:0});
        }}><option value="nao">Não</option><option value="sim">Sim</option></select></label>
        {dados.entrega && <>
          <label>Endereço de entrega<input className={classeCampo} maxLength={500} value={dados.endereco_entrega} onChange={e=>setDados(d=>({...d,endereco_entrega:e.target.value}))} /></label>
          {enderecoCliente(cliente) && <button className="btn" onClick={()=>setDados(d=>({...d,endereco_entrega:enderecoCliente(cliente)}))}>Usar endereço do cadastro</button>}
          <label>Valor do frete (R$)<input className={classeCampo} type="number" min="0" max="99999999" step=".01" inputMode="decimal" value={dados.frete_valor || ""} placeholder="0,00" onChange={e=>setDados(d=>({...d,frete_valor:Number(e.target.value)}))} /></label>
          <label>Empresa de frete<input className={classeCampo} maxLength={160} value={dados.frete_empresa} onChange={e=>setDados(d=>({...d,frete_empresa:e.target.value}))} /></label>
        </>}
        <label>Observações do pedido<textarea className={classeCampo} rows={2} maxLength={1000} value={dados.observacoes} onChange={e=>setDados(d=>({...d,observacoes:e.target.value}))} /></label>
        <p className="flex justify-between gap-2">Subtotal dos produtos <strong>{exibir(subtotal)}</strong></p>
        {dados.entrega && <p className="flex justify-between gap-2">Frete <strong>{exibir(frete)}</strong></p>}
        <p className="flex justify-between gap-2 border-t pt-2 font-semibold" aria-live="polite">Total do pedido <strong>{exibir(total)}</strong></p>
        <button className="btn btn-primary" disabled={ocupado || !cliente || !itens.length || !dados.condicao_sugerida ||
          frete<0 || (dados.entrega && !dados.endereco_entrega.trim())} onClick={()=>void enviar()}>
          {ocupado ? "Enviando…" : recuperando ? "Recuperar e enviar pedido" : editando ? "Salvar alterações" : "Finalizar e enviar pedido"}
        </button>
        {editando && <button className="btn" onClick={()=>{limparPedido();ir("pedidos");}}>Descartar alterações</button>}
      </div>
    </section>}

    {tela==="pedidos" && <section className={classeCard}>
      <h1 className="text-xl font-bold">Meus pedidos</h1>
      {!pedidos.length && <p>Nenhum pedido encontrado.</p>}
      {pedidos.map(p=>{
        const travado=Boolean(p.caixa_ate && Date.parse(p.caixa_ate)>agora);
        const aberto=p.status==="aberta" && Date.parse(p.expira_em)>agora;
        const expirado=p.status==="expirada" || (p.status==="aberta" && !aberto);
        const situacao=p.status==="convertida" ? (situacoesEntrega[p.status_entrega ?? ""] ?? "Liberado")
          : p.status==="cancelada" ? "Cancelado" : !aberto ? "Expirado" : travado ? "Em atendimento pelo Financeiro" : "Aguardando pagamento";
        const valor=p.pre_venda_itens.reduce((sum,i)=>sum+totalEmCentavos(i.quantidade,i.preco_unitario)-Math.round(i.desconto*100),Math.round(p.frete_valor*100));
        return <article className="grid gap-2 border-t border-slate-100 py-2" key={p.id}>
          <strong>#{p.numero} · {p.clientes_fornecedores.nome_razao_social}</strong><p className="text-sm">{exibir(valor)} · {situacao}</p>
          {aberto && !travado && <div className="flex flex-wrap gap-2"><button className="btn" onClick={()=>void abrir(p)}>Editar itens</button>
            <button className="btn" disabled={ocupado} onClick={()=>void cancelar(p)}>Cancelar</button></div>}
          {expirado && <button className="btn" disabled={ocupado} onClick={()=>void abrir(p,true)}>Recuperar pedido</button>}
        </article>;
      })}
    </section>}

    {tela==="clientes" && <section className={classeCard}><h1 className="text-xl font-bold">Clientes</h1>
      {buscaCliente(abrirFicha)}<button className="btn btn-primary" onClick={()=>abrirCadastro("clientes")}>Cadastrar cliente</button>
    </section>}
    {tela==="cadastro" && <form className={classeCard} onSubmit={cadastrar}><h1 className="text-xl font-bold">Cadastrar cliente</h1>
      <label>Nome ou razão social<input className={classeCampo} name="nome" maxLength={160} required /></label>
      <label>CPF/CNPJ<input className={classeCampo} name="documento" inputMode="numeric" required /></label>
      <label>Telefone<input className={classeCampo} name="telefone" type="tel" required /></label>
      <label>Endereço<input className={classeCampo} name="endereco" maxLength={500} /></label>
      <button className="btn btn-primary" disabled={ocupado || !online}>Salvar cliente</button>
    </form>}
    {tela==="ficha" && ficha && <section className={classeCard}><h1 className="text-xl font-bold">{ficha.nome_razao_social}</h1>
      <h2 className="font-semibold">Histórico de compras</h2>
      {vendas.filter(v=>v.cliente_id===ficha.id && v.status==="pedido_confirmado").map(v=><p key={v.id}>Venda #{v.numero} · {moeda.format(v.total)}</p>)}
      {!vendas.some(v=>v.cliente_id===ficha.id && v.status==="pedido_confirmado") && <p className="text-sm text-slate-600">Nenhuma venda confirmada na sua carteira.</p>}
      <h2 className="border-t pt-2 font-semibold">Histórico financeiro · Consulta</h2>
      {titulos.map((t,i)=><p key={i}>{t.descricao} · {t.vencimento.split("-").reverse().join("/")} · {t.situacao}</p>)}
      {!titulos.length && <p className="text-sm text-slate-600">Nenhum título disponível para consulta.</p>}
    </section>}

    {tela==="mais" && <section className={classeCard}><h1 className="text-xl font-bold">Área comercial</h1>
      {[["historico","Histórico de vendas"],["clientes","Financeiro · Consulta por cliente"],["comissoes","Comissões"],["promocoes","Promoções e campanhas"],["sync","Sincronização"]].map(([id,label])=>
        <button className="btn justify-start" key={id} onClick={()=>ir(id)}>{label}</button>)}
    </section>}
    {tela==="historico" && <section className={classeCard}><h1 className="text-xl font-bold">Histórico de vendas</h1>
      {!vendas.length && <p>Nenhuma venda registrada.</p>}
      {vendas.map(v=><p key={v.id} className="border-t py-2">Venda #{v.numero} · {v.data_venda.split("-").reverse().join("/")} · {moeda.format(v.total)}</p>)}
    </section>}
    {tela==="promocoes" && <section className={classeCard}><h1 className="text-xl font-bold">Promoções e campanhas</h1>
      {campanhasAtivas.map(c=><article key={c.id}><strong>{c.titulo}</strong>{c.descricao && <p>{c.descricao}</p>}<p>Até {c.fim.split("-").reverse().join("/")}</p></article>)}
      {!campanhas.length && !campanhasAtivas.length && <p>Nenhuma campanha ou faixa promocional ativa.</p>}
      {campanhas.map(({produto:n,faixa:f})=><p key={f.id}><strong>{n}</strong> · {moeda.format(f.preco_unitario)} a partir de {f.qtd_minima}</p>)}
    </section>}
    {tela==="comissoes" && <section className={classeCard}><h1 className="text-xl font-bold">Minhas comissões</h1>
      {!comissoes.length && <p>Nenhuma comissão lançada para sua conta.</p>}
      {comissoes.map(c=><p key={c.id}>{c.competencia.split("-").reverse().join("/")} · {moeda.format(c.valor)} · {c.situacao.replaceAll("_"," ")}</p>)}
    </section>}
    {tela==="sync" && <section className={classeCard}><h1 className="text-xl font-bold">Sincronização</h1>
      <p>{online ? "Conectado" : "Sem conexão"}{ultimaAtualizacao ? " · Última atualização às " + ultimaAtualizacao : ""}</p>
      {!!itens.length && <p>Há um pedido em edição. Finalize o envio na tela Pedidos.</p>}
      <button className="btn" disabled={!online} onClick={()=>setRevisao(n=>n+1)}>Atualizar dados do ERP</button>
    </section>}

    <nav className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-white p-1" aria-label="Menu principal">
      {([["inicio","Início",House],["pedido","Pedidos",ClipboardList],["clientes","Clientes",Users],["mais","Mais",Grid2X2]] as const)
        .map(([id,label,Icon])=>{
          const ativo=tela===id || (id==="pedido" && tela==="pedidos") || (id==="clientes" && ["cadastro","ficha"].includes(tela)) ||
            (id==="mais" && ["historico","comissoes","promocoes","sync"].includes(tela));
          return <button key={id} aria-current={ativo?"page":undefined} onClick={()=>ir(id)}
            className={`grid min-h-12 justify-items-center rounded-lg px-1 py-2 text-xs ${ativo?"bg-emerald-50 font-semibold text-emerald-800":""}`}>
            <Icon size={17}/>{label}</button>;
        })}
    </nav>
  </main>;
}
