import { centavos, dataBr } from "@/lib/financeiro";
import { rotuloPagamento } from "@/lib/vendas";
import { nomeCategoria } from "@/app/estoque/relatorios/dados";

export const abas = {
  resumo: "Resumo executivo", analitico: "Vendas detalhadas", clientes: "Curva ABC de clientes",
  mix: "Produtos e categorias", pagamentos: "Pagamentos e orçamentos",
} as const;
export type Aba = keyof typeof abas;
export type Periodicidade = "diaria" | "mensal";
export type Filtros = { inicio: string; fim: string; cliente: string; produto: string; status: string; pagamento: string; vendedor: string };
export type Opcao = { id: string; nome: string; codigo?: string | null };
export type Opcoes = { clientes: Opcao[]; produtos: Opcao[]; vendedores: Opcao[]; pagamentos: string[] };

export const statusVenda: Record<string, string> = {
  pedido_confirmado: "Pedido confirmado", orcamento: "Orçamento", cancelada: "Cancelado",
  rascunho: "Rascunho", confirmada: "Confirmada (legado)",
};
export const notas: Record<Aba, string> = {
  resumo: "A conversão é a proporção de pedidos confirmados entre pedidos confirmados e orçamentos em aberto no recorte. Cancelamentos ficam em um indicador separado.",
  analitico: "Os totais do rodapé abrangem todas as linhas filtradas. O total de pedidos confirmados é mostrado separadamente.",
  clientes: "A última compra considera todo o histórico de pedidos confirmados. O volume é separado por unidade. A classe A vai até o cliente que cruza 80% do faturamento e a B até o que cruza 95%.",
  mix: "A margem histórica usa o CMV da DRE e a receita com frete e descontos. Sem custo registrado, a margem fica em branco. O preço médio exclui frete. A simulação usa o custo médio atual.",
  pagamentos: "O faturamento por condição considera pedidos confirmados. A lista reúne orçamentos ainda nesse status, inclusive vencidos.",
};

type Resumo = {
  faturamento: number; ticket: number; pedidos: number; orcamentos: number;
  valor_orcamentos: number; cancelados: number; valor_cancelado: number; conversao: number;
};
type Analitico = {
  numero: number; data: string; cliente: string; cidade: string | null; uf: string | null;
  itens: string; pagamento: string; desconto: number; frete: number; total: number; status: string; vendedor: string | null;
};
type Ranking = {
  classe: string; cliente: string; cidade: string | null; uf: string | null; pedidos: number; receita: number;
  ticket: number; ultima_compra: string | null; participacao: number; volumes: { unidade: string; quantidade: number }[];
};
type Mix = {
  produto: string; categoria: string; unidade: string; quantidade: number; preco_medio: number;
  faturamento_bruto: number; faturamento_liquido: number; custo: number|null; margem: number|null; custo_atual:number; margem_atual:number; margem_percentual: number | null;
};
type Pagamento = { pagamento: string; pedidos: number; faturamento: number; participacao: number };
type Orcamento = {
  numero: number; data: string; validade: string | null; total: number; cliente: string;
  telefone: string | null; vendedor: string | null; situacao: string;
};
export type Dados = {
  emitido_em: string;
  resumo: Resumo | null;
  evolucao: { data: string; faturamento: number }[];
  linhas: unknown[];
  totais: { desconto: number; frete: number; total: number; confirmado: number } | null;
  orcamentos: Orcamento[];
};
export type Coluna = { titulo: string; tipo?: "moeda" | "quantidade" | "percentual" | "telefone" };
type Linha = (string | number)[];
export type Tabela = { titulo: string; colunas: Coluna[]; linhas: Linha[]; rodape?: Linha[] };
export type Ponto = { label: string; valor: number };

const texto = (titulo: string): Coluna => ({ titulo });
const moeda = (titulo: string): Coluna => ({ titulo, tipo: "moeda" });
const quantidade = (titulo: string): Coluna => ({ titulo, tipo: "quantidade" });
const percentual = (titulo: string): Coluna => ({ titulo, tipo: "percentual" });
const localidade = (cidade: string | null, uf: string | null) => [cidade, uf?.trim()].filter(Boolean).join(" / ");
const unidade: Record<string, string> = { milheiro: "milheiro", kg: "kg", unidade: "un.", saco: "saco", litro: "litro" };

export const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
export const porcentagem = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
export const emissao = (value: string) => dataHora.format(new Date(value));

export function montarEvolucao(dados: Dados, filtros: Filtros, periodo: Periodicidade): Ponto[] {
  const diarios = new Map(dados.evolucao.map(item => [item.data, centavos(item.faturamento)]));
  const agrupados = new Map<string, number>();
  const fim = new Date(`${filtros.fim}T00:00:00Z`).getTime();
  for (let instante = new Date(`${filtros.inicio}T00:00:00Z`).getTime(); instante <= fim; instante += 86_400_000) {
    const data = new Date(instante).toISOString().slice(0, 10);
    const label = periodo === "mensal" ? `${data.slice(5, 7)}/${data.slice(0, 4)}` : dataBr(data);
    agrupados.set(label, (agrupados.get(label) ?? 0) + (diarios.get(data) ?? 0));
  }
  return [...agrupados].map(([label, value]) => ({ label, valor: value / 100 }));
}

export function montarRelatorios(aba: Aba, dados: Dados, evolucao: Ponto[]): Tabela[] {
  switch (aba) {
    case "resumo": {
      const r = dados.resumo;
      if (!r) return [];
      return [{
        titulo: "Indicadores executivos",
        colunas: [moeda("Faturamento"), moeda("Ticket médio"), quantidade("Confirmados"), quantidade("Orçamentos"),
          moeda("Valor orçado"), percentual("Conversão (%)"), quantidade("Cancelados"), moeda("Valor cancelado")],
        linhas: [[r.faturamento, r.ticket, r.pedidos, r.orcamentos, r.valor_orcamentos, r.conversao, r.cancelados, r.valor_cancelado]],
      }, {
        titulo: "Evolução do faturamento confirmado", colunas: [texto("Período"), moeda("Faturamento")],
        linhas: evolucao.map(item => [item.label, item.valor]),
      }];
    }
    case "analitico":
      return [{
        titulo: "Vendas por período",
        colunas: [texto("Nº do pedido"), texto("Data"), texto("Cliente"), texto("Cidade/UF"), texto("Itens"),
          texto("Pagamento"), moeda("Desconto"), moeda("Frete"), moeda("Valor total"), texto("Status"), texto("Vendedor")],
        linhas: (dados.linhas as Analitico[]).map(v => [
          `#${v.numero}`, dataBr(v.data), v.cliente, localidade(v.cidade, v.uf), v.itens,
          rotuloPagamento(v.pagamento), v.desconto, v.frete, v.total, statusVenda[v.status] ?? v.status, v.vendedor ?? "",
        ]),
        rodape: dados.totais ? [
          ["Total filtrado", "", "", "", "", "", dados.totais.desconto, dados.totais.frete, dados.totais.total, "", ""],
          ["Líquido confirmado", "", "", "", "", "", "", "", dados.totais.confirmado, "", ""],
        ] : undefined,
      }];
    case "clientes":
      return [{
        titulo: "Ranking de clientes por faturamento",
        colunas: [texto("Classe"), texto("Cliente"), texto("Cidade/UF"), quantidade("Pedidos"), texto("Volume comprado"),
          moeda("Total comprado"), moeda("Ticket médio"), texto("Última compra"), percentual("Participação (%)")],
        linhas: (dados.linhas as Ranking[]).map(c => [
          c.classe, c.cliente, localidade(c.cidade, c.uf), c.pedidos,
          c.volumes.map(v => `${numero.format(v.quantidade)} ${unidade[v.unidade] ?? v.unidade}`).join(" · "),
          c.receita, c.ticket, c.ultima_compra ? dataBr(c.ultima_compra) : "", c.participacao,
        ]),
      }];
    case "mix":
      return [{
        titulo: "Mix comercial por produto e categoria",
        colunas: [texto("Produto"), texto("Categoria"), texto("Unidade"), quantidade("Quantidade vendida"), moeda("Preço médio"),
          moeda("Faturamento bruto"), moeda("Faturamento líquido"), moeda("CMV histórico"), moeda("Margem histórica"), percentual("Margem (%)")],
        linhas: (dados.linhas as Mix[]).map(p => [
          p.produto, nomeCategoria(p.categoria), unidade[p.unidade] ?? p.unidade, p.quantidade, p.preco_medio,
          p.faturamento_bruto, p.faturamento_liquido, p.custo ?? "—", p.margem ?? "—", p.margem_percentual ?? "—",
        ]),
      }, {
        titulo: "Simulação de reposição pelo custo médio atual",
        colunas: [texto("Produto"),texto("Categoria"),moeda("Receita"),moeda("Custo atual"),moeda("Margem simulada")],
        linhas: (dados.linhas as Mix[]).map(p=>[p.produto,nomeCategoria(p.categoria),p.faturamento_liquido,p.custo_atual,p.margem_atual]),
      }];
    case "pagamentos":
      return [{
        titulo: "Faturamento por condição de pagamento",
        colunas: [texto("Pagamento"), quantidade("Pedidos confirmados"), moeda("Faturamento"), percentual("Participação (%)")],
        linhas: (dados.linhas as Pagamento[]).map(p => [rotuloPagamento(p.pagamento), p.pedidos, p.faturamento, p.participacao]),
      }, {
        titulo: "Orçamentos pendentes",
        colunas: [texto("Nº do orçamento"), texto("Data"), texto("Validade"), texto("Cliente"), texto("Vendedor"),
          { titulo: "Telefone / WhatsApp", tipo: "telefone" }, moeda("Valor"), texto("Situação")],
        linhas: dados.orcamentos.map(o => [
          `#${o.numero}`, dataBr(o.data), o.validade ? dataBr(o.validade) : "", o.cliente, o.vendedor ?? "",
          o.telefone ?? "", o.total, o.situacao,
        ]),
      }];
  }
}

export function linkWhatsApp(contact: string) {
  const digits = contact.replace(/\D/g, "");
  if (/^\+/.test(contact.trim()) && digits.length >= 10 && digits.length <= 15) return `https://wa.me/${digits}`;
  if (/^55\d{10,11}$/.test(digits)) return `https://wa.me/${digits}`;
  if (/^\d{10,11}$/.test(digits)) return `https://wa.me/55${digits}`;
  return undefined;
}
