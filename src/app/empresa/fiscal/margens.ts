type Lote = { id: string; qtd: string; origem: string; tributos: string | null };
type Item = {
  produto: string;
  nome: string;
  item: string;
  qtd: string;
  lotes: Lote[] | null;
  bruto: string;
  desconto: string;
  taxa: string;
  cmv: string | null;
  cancelada_em: string | null;
  competencia: string;
};
export type Venda = {
  id: string;
  numero: number;
  devolucao?: string | null;
  itens: Item[];
  vendedor: string | null;
  cliente: string;
  cliente_id: string;
  total: string;
  retorno: boolean;
  status: string;
  tributos: string | null;
  comissao_id: string | null;
  comissao: string | null;
};
export type Campos = Record<string, string>;
export type Base = {
  indicadores?: {
    estado: string;
    cobertura: Record<string, { quantidade: number; valor: string }>;
    vendas: Record<
      string,
      {
        erro?: string;
        linhas: { grupo: Linha["grupo"]; valores: Record<string, string> }[];
        comparacoes?: Record<string, { tipo: string; margem: string; observada: string }>;
      }
    >;
    conciliacao: Record<string, string | null>;
  };
  vendas: Venda[];
  caixa: { valor: string }[];
  perdas: unknown[];
  historico: { id: string; versao: number }[];
  dados?: Record<string, Campos>;
  planos?: Record<
    string,
    { memoria: { linhas: { entrada: { volume: string }; margem_contribuicao: string }[] } }
  >;
};
const z = BigInt(0),
  cem = BigInt(100);
export function valor(s: string | null, n = 2) {
  if (typeof s !== "string" || !/^\d+([.]\d+)?$/.test(s)) throw Error("Valor não comprovado");
  const [a, b = ""] = s.split(".");
  if (/[1-9]/.test(b.slice(n))) throw Error("Precisão inválida");
  return BigInt(a + b.padEnd(n, "0").slice(0, n));
}
export const soma = (xs: bigint[]) => xs.reduce((a, b) => a + b, z);
export function ratear(v: bigint, p: bigint[]) {
  const t = soma(p);
  if (t <= z) throw Error("Sem peso de rateio");
  const a = p.map((x) => (v * x) / t);
  const ordem = p
    .map((x, i) => ({ i, r: (v * x) % t }))
    .sort((a, b) => (a.r > b.r ? -1 : a.r < b.r ? 1 : a.i - b.i));
  for (const { i } of ordem.slice(0, Number(v - soma(a)))) a[i]++;
  return a;
}
export function reais(x: bigint) {
  const s = (x < z ? -x : x).toString().padStart(3, "0");
  return (x < z ? "−" : "") + s.slice(0, -2) + "," + s.slice(-2);
}
export function percentual(m: bigint, r: bigint) {
  if (r <= z) return "—";
  const a = (m < z ? -m : m) * cem * cem;
  return reais((m < z ? -BigInt(1) : BigInt(1)) * ((a + r / BigInt(2)) / r)) + "%";
}
export function calcular(v: Venda, d: Campos) {
  if (v.devolucao) throw Error("Devolução integral R$ " + v.devolucao + " · excluída");
  if (v.itens.some((i) => i.cancelada_em) || v.status === "cancelada")
    throw Error("Cancelada · excluída");
  if (v.status !== "pedido_confirmado" || v.retorno) throw Error("Situação ou devolução a conciliar");
  if (!v.itens.length || !v.tributos) throw Error("Simulação fiscal incompleta ou desatualizada");
  if (
    d.validado !== "sim" ||
    ![d.fonte, d.atividade, d.canal, v.vendedor || d.vendedor].every((x) => x?.trim())
  )
    throw Error("Validar fonte, dimensões e ausência de duplicidade");
  const pesos = v.itens.map((i) => valor(i.bruto) - valor(i.desconto));
  if (pesos.some((x) => x < z) || soma(pesos) !== valor(v.total)) throw Error("Receita divergente");
  const comuns = [v.comissao_id ? v.comissao : d.comissao, d.comercial, d.entrega, d.fixas].map((s) =>
    ratear(valor(s), pesos),
  );
  const linhas = v.itens.flatMap((i, j) => {
    const ls = i.lotes ?? [],
      q = ls.map((l) => valor(l.qtd, 6));
    if (
      !i.competencia ||
      !ls.length ||
      new Set(ls.map((x) => x.id)).size !== ls.length ||
      q.some((x) => x <= z) ||
      soma(q) !== valor(i.qtd, 6) ||
      ls.some((l) => !["propria", "terceiros"].includes(l.origem))
    )
      throw Error("Lotes ou competência pendentes");
    const especie = d["especie" + i.item],
      fase = d["fase" + i.item];
    if (!especie?.trim() || !fase?.trim()) throw Error("Espécie ou fase pendente");
    const [br, desc, cm, tx, ...resto] = [
      valor(i.bruto),
      valor(i.desconto),
      valor(i.cmv),
      valor(i.taxa),
      ...comuns.map((a) => a[j]),
    ].map((x) => ratear(x, q));
    const fixo = valor(d["fixo" + i.item]);
    const fp =
      fixo === z
        ? q.map(() => z)
        : ratear(
            fixo,
            q.map((x, k) => (ls[k].origem === "propria" ? x : z)),
          );
    return ls.map((l, k) => {
      if (fp[k] > cm[k]) throw Error("Fixo de produção excede CMV próprio");
      const [comissao, comercial, entrega, fixas] = resto.map((a) => a[k]);
      const receita = br[k] - desc[k],
        variavel = cm[k] - fp[k],
        tributos = valor(l.tributos);
      const contribuicao = receita - variavel - tx[k] - comissao - comercial - entrega - tributos;
      return {
        grupo: {
          produto: i.nome + " · " + i.produto,
          especie,
          fase,
          procedencia: l.origem,
          lote: l.id,
          cliente: (v.cliente || "Avulso") + " · " + (v.cliente_id || v.id),
          vendedor: v.vendedor || d.vendedor,
          canal: d.canal,
          atividade: d.atividade,
          periodo: i.competencia.slice(0, 7),
        },
        valores: {
          bruta: br[k],
          desconto: desc[k],
          receita,
          cmv: cm[k],
          variavel,
          taxa: tx[k],
          comissao,
          comercial,
          entrega,
          tributos,
          contribuicao,
          producaoFixa: fp[k],
          fixas,
          resultado: contribuicao - fp[k] - fixas,
        },
      };
    });
  });
  if (soma(linhas.map((l) => l.valores.tributos)) !== valor(v.tributos))
    throw Error("Tributos divergentes");
  return linhas;
}
export type Linha = ReturnType<typeof calcular>[number];
export function ranking(ls: Linha[], por: keyof Linha["grupo"], pct: boolean) {
  const grupos = new Map<string, { nome: string; m: bigint; r: bigint; resultado: bigint }>();
  for (const l of ls) {
    const nome = l.grupo[por],
      a = grupos.get(nome) ?? { nome, m: z, r: z, resultado: z };
    a.m += l.valores.contribuicao;
    a.r += l.valores.receita;
    a.resultado += l.valores.resultado;
    grupos.set(nome, a);
  }
  return [...grupos.values()].sort((a, b) => {
    if (pct && (!a.r || !b.r)) return Number(!a.r) - Number(!b.r);
    const delta = pct ? b.m * a.r - a.m * b.r : b.m - a.m;
    return delta > z ? 1 : delta < z ? -1 : a.nome.localeCompare(b.nome);
  });
}
