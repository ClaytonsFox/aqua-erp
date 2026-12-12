import { dataBr } from "@/lib/financeiro";
import type { Secao } from "@/app/financeiro/relatorios/dados";
import { categoriasEstoque } from "@/lib/categorias-estoque";

export { categoriasEstoque };
const unidades = { milheiro: "Milheiro", kg: "Kg", saco: "Saco", unidade: "Unidade", litro: "Litro" } as const;
const classificacoes = {
  venda: "Venda", estorno_venda: "Estorno de venda", consumo_interno: "Consumo interno",
  perda: "Perda", quebra: "Quebra", mortalidade: "Mortalidade", outra_saida: "Outra saída",
} as const;

export const abas = {
  inventario: "Inventário",
  kardex: "Kardex",
  reposicao: "Reposição",
  giro: "Curva ABC e giro",
  perdas: "Perdas e mortalidade",
} as const;

export type Aba = keyof typeof abas;
export type Consulta = Exclude<Aba, "giro"> | "vendas" | "consumo";
export type FiltrosEstoque = { inicio: string; fim: string; categoria: string; produto: string };
type Categoria = keyof typeof categoriasEstoque;
type Unidade = keyof typeof unidades;
type Classificacao = keyof typeof classificacoes;
type Produto = { nome: string; codigo: string | null; categoria: Categoria; unidade_medida: Unidade };
type Saldo = Produto & { estoque_atual: number; estoque_minimo: number; critico: boolean };
type Inventario = Saldo & { custo_medio: number; preco_venda: number; valor_custo: number; valor_venda: number };
type Reposicao = Saldo & { falta_minimo: number; sugerido: number };
type Movimento = Produto & {
  tipo: "entrada" | "saida" | "ajuste"; quantidade: number; data_movimentacao: string; criado_em: string;
  origem: string | null; observacoes: string | null; responsavel: string | null; classificacao: Classificacao | null;
};
type Venda = Produto & {
  quantidade: number; receita: number; custo: number|null; margem: number|null; custo_atual: number; margem_atual: number; margem_pct: number | null;
  participacao: number; acumulado: number; classe: "A" | "B" | "C";
};
type Consumo = Produto & { quantidade: number; custo: number };
type PerdaProduto = Produto & { quantidade: number; ocorrencias: number; prejuizo: number };
type Perda = PerdaProduto & { classificacao: Classificacao };
type PerdaCategoria = { categoria: Categoria; ocorrencias: number; prejuizo: number };
export type Retorno = {
  emitido_em: string;
  linhas: unknown[];
  perdas_categoria: PerdaCategoria[];
  perdas_produto: PerdaProduto[];
  resumo: { cadastrados: number; custo: number; potencial: number; criticos: number } | null;
};
export type Coluna = { titulo: string; tipo?: "moeda" | "custoUnitario" | "quantidade" | "percentual" };
export type Tabela = { titulo: string; colunas: Coluna[]; linhas: Secao["linhas"] };

export const dicas: Record<Consulta, string> = {
  inventario: "Posição dos produtos ativos. O valor total usa a precisão interna, antes do arredondamento da média exibida. O período se aplica às abas de movimentação, vendas e perdas.",
  kardex: "O período usa a data efetiva do movimento. A coluna de registro mostra a data e a hora em que ele entrou no sistema.",
  reposicao: "Inclui saldos até 20% acima do mínimo. A sugestão de compra leva o saldo para acima desse limite. Confira o lote comercial antes de enviar o pedido.",
  vendas: "A margem histórica considera o custo da DRE e a receita com frete e descontos. Sem custo histórico, a margem fica em branco. A simulação usa a média atual. A classe A vai até o item que cruza 80% do faturamento e a B até o item que cruza 95%.",
  consumo: "Considera saídas manuais de rações e insumos classificadas como consumo interno. Compare quantidades entre produtos da mesma unidade.",
  perdas: "Considera saídas manuais por perda, quebra ou mortalidade. A estimativa usa o custo registrado na movimentação ou, se ausente, o custo médio atual.",
};

const texto = (titulo: string): Coluna => ({ titulo });
const moeda = (titulo: string): Coluna => ({ titulo, tipo: "moeda" });
const quantidade = (titulo: string): Coluna => ({ titulo, tipo: "quantidade" });
const percentual = (titulo: string): Coluna => ({ titulo, tipo: "percentual" });
const identificacao = [texto("Produto"), texto("Categoria"), texto("Unidade")];
const formatoDataHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

export function dataHoraEstoque(value: string) {
  return formatoDataHora.format(new Date(value));
}

export function nomeCategoria(categoria: string) {
  return categoriasEstoque[categoria as Categoria] ?? categoria;
}

function produto(p: Produto, codigo = false): string[] {
  return [p.nome, ...(codigo ? [p.codigo ?? ""] : []), nomeCategoria(p.categoria), unidades[p.unidade_medida] ?? p.unidade_medida];
}

export function montarTabelas(consulta: Consulta, dados: Retorno): Tabela[] {
  switch (consulta) {
    case "inventario":
      return [{
        titulo: "Posição atual e valoração",
        colunas: [texto("Produto"), texto("Código"), texto("Categoria"), texto("Unidade"), quantidade("Estoque atual"),
          quantidade("Estoque mínimo"), {titulo:"Custo médio",tipo:"custoUnitario"}, moeda("Venda unitária"), moeda("Valor em custo"), moeda("Potencial de venda")],
        linhas: (dados.linhas as Inventario[]).map(p => [
          ...produto(p, true), p.estoque_atual, p.estoque_minimo, p.custo_medio, p.preco_venda, p.valor_custo, p.valor_venda,
        ]),
      }];
    case "kardex":
      return [{
        titulo: "Extrato de movimentações",
        colunas: [texto("Data efetiva"), texto("Data/hora do registro"), texto("Produto"), texto("Categoria"), texto("Unidade"),
          texto("Tipo"), quantidade("Quantidade"), texto("Origem / motivo"), texto("Responsável"), texto("Observação")],
        linhas: (dados.linhas as Movimento[]).map(m => [
          dataBr(m.data_movimentacao), dataHoraEstoque(m.criado_em), ...produto(m),
          { entrada: "Entrada", saida: "Saída", ajuste: "Ajuste" }[m.tipo],
          m.quantidade, [m.classificacao && classificacoes[m.classificacao], m.origem].filter(Boolean).join(" · ") || "—",
          m.responsavel ?? "—", m.observacoes ?? "",
        ]),
      }];
    case "reposicao":
      return [{
        titulo: "Alerta de reposição",
        colunas: [texto("Produto"), texto("Código"), texto("Categoria"), texto("Unidade"),
          quantidade("Saldo atual"), quantidade("Mínimo"), quantidade("Falta até o mínimo"), quantidade("Sugestão de compra"), texto("Situação")],
        linhas: (dados.linhas as Reposicao[]).map(p => [
          ...produto(p, true), p.estoque_atual, p.estoque_minimo, p.falta_minimo, p.sugerido, p.critico ? "Crítico" : "Próximo do mínimo",
        ]),
      }];
    case "vendas":
      return [{
        titulo: "Curva ABC de vendas confirmadas",
        colunas: [texto("Classe"), ...identificacao, quantidade("Quantidade vendida"), moeda("Faturamento"),
          moeda("CMV histórico"), moeda("Margem histórica"), percentual("Margem (%)"), percentual("Participação (%)"), percentual("Acumulado (%)")],
        linhas: (dados.linhas as Venda[]).map(p => [
          p.classe, ...produto(p), p.quantidade, p.receita, p.custo ?? "—", p.margem ?? "—", p.margem_pct ?? "—", p.participacao, p.acumulado,
        ]),
      }, {
        titulo: "Simulação de reposição pelo custo médio atual",
        colunas: [...identificacao, moeda("Receita"), moeda("Custo atual"), moeda("Margem simulada")],
        linhas: (dados.linhas as Venda[]).map(p=>[...produto(p),p.receita,p.custo_atual,p.margem_atual]),
      }];
    case "consumo":
      return [{
        titulo: "Giro por consumo interno",
        colunas: [...identificacao, quantidade("Quantidade consumida"), moeda("Custo estimado")],
        linhas: (dados.linhas as Consumo[]).map(p => [...produto(p), p.quantidade, p.custo]),
      }];
    case "perdas":
      return [{
        titulo: "Perdas por produto e motivo",
        colunas: [...identificacao, texto("Motivo"), quantidade("Quantidade"), quantidade("Ocorrências"), moeda("Prejuízo estimado")],
        linhas: (dados.linhas as Perda[]).map(p => [
          ...produto(p), classificacoes[p.classificacao], p.quantidade, p.ocorrencias, p.prejuizo,
        ]),
      }, {
        titulo: "Prejuízo total por produto",
        colunas: [...identificacao, quantidade("Quantidade"), quantidade("Ocorrências"), moeda("Prejuízo estimado")],
        linhas: dados.perdas_produto.map(p => [...produto(p), p.quantidade, p.ocorrencias, p.prejuizo]),
      }, {
        titulo: "Prejuízo por categoria",
        colunas: [texto("Categoria"), quantidade("Ocorrências"), moeda("Prejuízo estimado")],
        linhas: dados.perdas_categoria.map(p => [nomeCategoria(p.categoria), p.ocorrencias, p.prejuizo]),
      }];
  }
}

export function listaDeCompras(dados: Retorno): Tabela {
  return {
    titulo: "Lista de compras",
    colunas: [texto("Produto"), texto("Código"), texto("Unidade"), quantidade("Quantidade sugerida")],
    linhas: (dados.linhas as Reposicao[]).map(p => [p.nome, p.codigo ?? "", unidades[p.unidade_medida] ?? p.unidade_medida, p.sugerido]),
  };
}
