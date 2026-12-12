import { centavos, dataBr, gruposDre, type GrupoDre, type TipoTitulo } from "@/lib/financeiro";

type Caixa = { data: string; entradas: number; saidas: number; entradas_previstas: number; saidas_previstas: number };
type Titulo = {
  id: string; tipo: TipoTitulo; descricao: string; vencimento: string; categoria: string; centro: string;
  parceiro_id: string | null; parceiro: string; adquirente_id: string | null; adquirente: string;
  grupo: GrupoDre | null; conciliado: boolean; status: string;
  classificacao?: string | null;
  bruto: number; taxa: number; liquido: number; principal_baixado: number;
};
export type Dados = {
  perdasOperacionais?: number;
  saldoInicial: number;
  diario: Caixa[];
  titulos: Titulo[];
  pendencias: { id: string; data: string; descricao: string; valor: number; conta: string }[];
};
export type Filtros = { inicio: string; fim: string; conta: string };
export type Secao = { titulo: string; colunas: string[]; linhas: (string | number)[][] };
export type Relatorio = "caixa" | "dre" | "grupos" | "cartoes";
export type Agrupamento = "categoria" | "centro" | "parceiro";

export const nomes: Record<Relatorio, string> = {
  caixa: "Fluxo de caixa",
  dre: "DRE gerencial",
  grupos: "Categorias, centros e parceiros",
  cartoes: "Taxas de cartão e conciliação",
};

export function criarRelatorio(tipo: Relatorio, dados: Dados, filtros: Filtros, mensal: boolean, agrupar: Agrupamento): Secao[] {
  switch (tipo) {
    case "caixa": return [fluxo(dados, filtros, mensal)];
    case "dre": {
      const resumo = dre(dados.titulos, dados.perdasOperacionais ?? 0);
      const detalhes = classificacoesDre(dados.titulos);
      return detalhes.linhas.length ? [resumo, detalhes] : [resumo];
    }
    case "grupos": return [grupos(dados.titulos, agrupar)];
    case "cartoes": return cartoes(dados);
  }
}

function classificacoesDre(titulos: Titulo[]): Secao {
  const totais = new Map<string, { grupo: string; nome: string; valor: number }>();
  for (const t of titulos) {
    if (t.tipo !== "pagar") continue;
    const grupo = gruposDre[t.grupo ?? "administrativo"];
    const nome = t.classificacao ?? "Sem detalhamento";
    const chave = JSON.stringify([grupo,nome]);
    const item = totais.get(chave) ?? { grupo, nome, valor:0 };
    item.valor += centavos(t.liquido);
    totais.set(chave,item);
  }
  return { titulo:"Despesas por classificação na DRE", colunas:["Grupo","Classificação","Valor"],
    linhas:[...totais.values()].sort((a,b)=>a.grupo.localeCompare(b.grupo,"pt-BR")||a.nome.localeCompare(b.nome,"pt-BR"))
      .map(item=>[item.grupo,item.nome,item.valor/100]) };
}

function fluxo(dados: Dados, filtros: Filtros, mensal: boolean): Secao {
  const dias = new Map(dados.diario.map(linha => [linha.data, linha]));
  const buckets = new Map<string, number[]>();
  let realizado = centavos(dados.saldoInicial);
  let projetado = realizado;
  const linhas: Secao["linhas"] = [["Saldo de abertura", 0, 0, 0, 0, realizado / 100, projetado / 100]];
  const ultimo = new Date(`${filtros.fim}T00:00:00Z`).getTime();
  for (let instante = new Date(`${filtros.inicio}T00:00:00Z`).getTime(); instante <= ultimo; instante += 86_400_000) {
    const dia = new Date(instante).toISOString().slice(0, 10);
    const registro = dias.get(dia);
    const chave = mensal ? `${dia.slice(5, 7)}/${dia.slice(0, 4)}` : dataBr(dia);
    const totais = buckets.get(chave) ?? [0, 0, 0, 0];
    totais[0] += centavos(registro?.entradas ?? 0);
    totais[1] += centavos(registro?.saidas ?? 0);
    totais[2] += centavos(registro?.entradas_previstas ?? 0);
    totais[3] += centavos(registro?.saidas_previstas ?? 0);
    buckets.set(chave, totais);
  }
  for (const [chave, valores] of buckets) {
    const [entradas, saidas, previstas, previstasSaida] = valores;
    realizado += entradas - saidas;
    projetado += entradas - saidas + previstas - previstasSaida;
    linhas.push([chave, ...valores.map(valor => valor / 100), realizado / 100, projetado / 100]);
  }
  return {
    titulo: mensal ? "Fluxo de caixa mensal" : "Fluxo de caixa diário",
    colunas: ["Período", "Entradas realizadas", "Saídas realizadas", "Entradas previstas", "Saídas previstas", "Saldo realizado", "Saldo projetado"],
    linhas,
  };
}

function dre(titulos: Titulo[], perdasOperacionais: number): Secao {
  const perdas = centavos(perdasOperacionais);
  let bruto = 0, taxas = 0, impostos = 0, producao = 0, administrativo = 0;
  for (const item of titulos) {
    if (item.tipo === "receber") {
      bruto += centavos(item.bruto);
      taxas += centavos(item.taxa);
    } else if (item.grupo === "impostos") impostos += centavos(item.liquido);
    else if (item.grupo === "producao") producao += centavos(item.liquido);
    else administrativo += centavos(item.liquido);
  }
  const liquido = bruto - taxas - impostos;
  return {
    titulo: "Resultado por competência",
    colunas: ["Conta gerencial", "Valor"],
    linhas: [
      ["Receita bruta", bruto / 100], ["Taxas de cartão", -taxas / 100], ["Impostos e deduções", -impostos / 100],
      ["Receita líquida", liquido / 100], ["Custos de produção", -producao / 100],
      ["Despesas administrativas", -administrativo / 100], ["Perdas operacionais sem efeito caixa", -perdas / 100],
      ["Lucro ou prejuízo líquido", (liquido - producao - administrativo - perdas) / 100],
    ],
  };
}

function grupos(titulos: Titulo[], agrupar: Agrupamento): Secao {
  const labels = { categoria: "Categoria", centro: "Centro de custo", parceiro: "Cliente ou fornecedor" };
  const acumulado = new Map<string, { nome: string; receber: number; pagar: number; baixadoReceber: number; baixadoPagar: number }>();
  for (const item of titulos) {
    const nome = item[agrupar];
    const chave = agrupar === "parceiro" ? item.parceiro_id ?? "" : nome;
    const valor = acumulado.get(chave) ?? { nome, receber: 0, pagar: 0, baixadoReceber: 0, baixadoPagar: 0 };
    if (item.tipo === "receber") {
      valor.receber += centavos(item.liquido);
      valor.baixadoReceber += centavos(item.principal_baixado);
    } else {
      valor.pagar += centavos(item.liquido);
      valor.baixadoPagar += centavos(item.principal_baixado);
    }
    acumulado.set(chave, valor);
  }
  return {
    titulo: `Valores por ${labels[agrupar].toLowerCase()}`,
    colunas: [labels[agrupar], "Receitas líquidas", "Despesas", "Principal recebido", "Principal pago", "Resultado"],
    linhas: [...acumulado.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
      .map(item => [item.nome, item.receber / 100, item.pagar / 100, item.baixadoReceber / 100, item.baixadoPagar / 100, (item.receber - item.pagar) / 100]),
  };
}

function cartoes(dados: Dados): Secao[] {
  const recebimentos = dados.titulos.filter(titulo => titulo.tipo === "receber" && titulo.adquirente_id);
  const taxas = new Map<string, { nome: string; bruto: number; taxa: number; liquido: number }>();
  for (const item of recebimentos) {
    const acumulado = taxas.get(item.adquirente) ?? { nome: item.adquirente, bruto: 0, taxa: 0, liquido: 0 };
    acumulado.bruto += centavos(item.bruto);
    acumulado.taxa += centavos(item.taxa);
    acumulado.liquido += centavos(item.liquido);
    taxas.set(item.adquirente, acumulado);
  }

  return [
    {
      titulo: "Taxas de cartão por adquirente e competência",
      colunas: ["Adquirente", "Bruto", "Taxas", "Líquido"],
      linhas: [...taxas.values()].map(item => [item.nome, item.bruto / 100, item.taxa / 100, item.liquido / 100]),
    },
    {
      titulo: "Títulos de cartão aguardando conciliação",
      colunas: ["Vencimento", "Título", "Adquirente", "Bruto", "Taxa", "Líquido"],
      linhas: recebimentos.filter(item => !item.conciliado)
        .map(item => [dataBr(item.vencimento), item.descricao, item.adquirente, item.bruto, item.taxa, item.liquido]),
    },
    {
      titulo: "Movimentos bancários sem vínculo",
      colunas: ["Data", "Descrição", "Conta", "Valor"],
      linhas: dados.pendencias.map(item => [dataBr(item.data), item.descricao, item.conta, item.valor]),
    },
  ];
}

function celulaCsv(value: string | number, decimals: number) {
  if (typeof value === "number") return value.toFixed(decimals).replace(".", ",");
  // Protege células de texto que o Excel poderia interpretar como fórmula.
  const text = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function gerarCsv(company: string, title: string, range: string, account: string, sections: Secao[],
  options: { decimals?: number; filterLabel?: string; emittedAt?: string } = {}) {
  const lines: (string | number)[][] = [[company], [title], ["Período", range], [options.filterLabel ?? "Conta", account]];
  if (options.emittedAt) lines.push(["Emissão", options.emittedAt]);
  for (const section of sections) lines.push([], [section.titulo], section.colunas, ...section.linhas);
  return "\uFEFF" + lines.map(line => line.map(value => celulaCsv(value, options.decimals ?? 2)).join(";")).join("\r\n");
}
