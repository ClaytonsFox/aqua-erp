import { reais } from "@/lib/financeiro";
import { dataHoraEstoque, nomeCategoria } from "../relatorios/dados";

export const tipos = {
  mortalidade: "Mortalidade", fuga: "Fuga", descarte_sanitario: "Descarte sanitário",
  quebra_insumo: "Quebra de insumo", roubo_extravio: "Roubo / extravio", outros: "Outros",
};

export const abas = {
  resumo: "Resumo executivo", historico: "Histórico analítico",
  causas: "Causa e viveiro", produtos: "Produto e categoria",
};

export type Aba = keyof typeof abas;
export type Ocorrencia = {
  id: string; produto_id: string; produto: string; categoria: string; unidade: string;
  tipo: keyof typeof tipos; causa: string; viveiro: string | null; lote: string | null;
  ocorrida_em: string; competencia: string; quantidade: number; saldo_anterior: number;
  custo_unitario: number; prejuizo: number; criado_por: string; responsavel: string; observacoes: string | null;
};
export type Produto = { id: string; nome: string; categoria: string; unidade: string; custo: number; saldo: number };
export type Lote = { id: string; produto_id: string; nome: string; viveiro: string; saldo: number; custo_unitario: number | null };
export type Resultado = { ocorrencias: Ocorrencia[]; produtos: Produto[]; lotes: Lote[]; receitas: Record<string, number> };
export type Secao = { titulo: string; colunas: string[]; linhas: (string | number)[][]; total?: (string | number)[] };
type Grupo = { nome: string; eventos: number; valor: number; volumes: Record<string, number>; base: Record<string, number> };

const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const centavos = (valor: number) => Math.round(valor * 100);
const porcentagem = (valor: number) => numero.format(valor * 100) + "%";

function agrupar(dados: Ocorrencia[], chave: (p: Ocorrencia) => string, nome = chave) {
  const grupos = new Map<string, Grupo>();
  for (const perda of dados) {
    const id = chave(perda);
    const item = grupos.get(id) ?? { nome: nome(perda), eventos: 0, valor: 0, volumes: {}, base: {} };
    item.eventos++;
    item.valor += centavos(perda.prejuizo);
    item.volumes[perda.unidade] = (item.volumes[perda.unidade] ?? 0) + Math.round(perda.quantidade * 1000);
    item.base[perda.unidade] = (item.base[perda.unidade] ?? 0) + Math.round(perda.saldo_anterior * 1000);
    grupos.set(id, item);
  }
  return grupos;
}

function volumes(grupo?: Grupo) {
  return Object.entries(grupo?.volumes ?? {}).map(([unidade, quantidade]) =>
    numero.format(quantidade / 1000) + " " + unidade).join(" · ") || "—";
}

function ranking(titulo: string, grupos: Iterable<Grupo>, valor: number): Secao {
  let acumulado = 0;
  return {
    titulo, colunas: ["Grupo", "Ocorrências", "Volume", "Prejuízo (R$)", "Participação", "ABC"],
    linhas: [...grupos].sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome)).map(grupo => {
      const faixa = valor && grupo.valor ? (acumulado / valor < .8 ? "A" : acumulado / valor < .95 ? "B" : "C") : "—";
      acumulado += grupo.valor;
      return [grupo.nome, grupo.eventos, volumes(grupo), grupo.valor / 100, porcentagem(valor ? grupo.valor / valor : 0), faixa];
    }),
  };
}

export function montarRelatorio(aba: Aba, dados: Ocorrencia[], receitas: Resultado["receitas"], mensal: boolean): Secao[] {
  const total = agrupar(dados, () => "total").get("total");
  const valor = total?.valor ?? 0;
  if (aba === "historico") return [{
    titulo: "Histórico de ocorrências",
    colunas: ["Data / hora", "Tipo", "Produto / lote", "Viveiro / tanque", "Causa", "Quantidade", "Unidade", "Custo (R$)", "Prejuízo (R$)", "Responsável", "Observações"],
    linhas: dados.map(p => [dataHoraEstoque(p.ocorrida_em), tipos[p.tipo], [p.produto, p.lote].filter(Boolean).join(" / "),
      p.viveiro ?? "—", p.causa, p.quantidade, p.unidade, p.custo_unitario, p.prejuizo, p.responsavel, p.observacoes ?? ""]),
    total: ["Total", dados.length, "", "", "", volumes(total), "", "", valor / 100, "", ""],
  }];

  const causas = agrupar(dados, p => p.causa.toLocaleLowerCase("pt-BR"), p => p.causa);
  if (aba === "causas") return [
    ranking("Por causa", causas.values(), valor),
    ranking("Por viveiro / tanque", agrupar(dados, p => (p.viveiro ?? "Sem local informado").toLocaleLowerCase("pt-BR"),
      p => p.viveiro ?? "Sem local informado").values(), valor),
  ];
  if (aba === "produtos") {
    const produtos = agrupar(dados, p => p.produto_id, p => p.produto + " · " + nomeCategoria(p.categoria));
    return [
      {
        titulo: "Impacto por produto",
        colunas: ["Produto / categoria", "Ocorrências", "Volume", "Prejuízo (R$)", "Receita confirmada (R$)", "Perda / receita"],
        linhas: [...produtos].sort((a, b) => b[1].valor - a[1].valor).map(([id, p]) => {
          const receita = receitas[id] ?? 0;
          return [p.nome, p.eventos, volumes(p), p.valor / 100, receita, receita > 0 ? porcentagem(p.valor / 100 / receita) : "—"];
        }),
      },
      ranking("Impacto por categoria", agrupar(dados, p => p.categoria, p => nomeCategoria(p.categoria)).values(), valor),
    ];
  }

  const taxa = (grupo?: Grupo) => Object.entries(grupo?.volumes ?? {}).map(([unidade, quantidade]) =>
    porcentagem(quantidade / (grupo?.base[unidade] || 1)) + " (" + unidade + ")").join(" · ") || "—";
  const principal = [...causas.values()].sort((a, b) => b.valor - a.valor)[0];
  const evolucao = agrupar(dados, p => mensal ? p.competencia.slice(0, 7) : p.competencia);
  return [
    { titulo: "Indicadores", colunas: ["Indicador", "Valor"], linhas: [
      ["Prejuízo total", reais(valor / 100)], ["Volume total perdido", volumes(total)],
      ["Taxa operacional de perda", taxa(total)],
      ["Taxa operacional de mortalidade", taxa(agrupar(dados.filter(p => p.tipo === "mortalidade"), () => "total").get("total"))],
      ["Principal causa de prejuízo", principal?.valor ? principal.nome : "—"],
    ] },
    { titulo: mensal ? "Evolução mensal" : "Evolução diária", colunas: ["Período", "Prejuízo (R$)"],
      linhas: [...evolucao].sort(([a], [b]) => a.localeCompare(b)).map(([dia, p]) => [dia.split("-").reverse().join("/"), p.valor / 100]) },
    ranking("Distribuição por tipo", agrupar(dados, p => p.tipo, p => tipos[p.tipo]).values(), valor),
    ranking("Distribuição por causa", causas.values(), valor),
  ];
}
