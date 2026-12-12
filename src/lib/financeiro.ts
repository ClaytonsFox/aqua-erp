export type TipoTitulo = "pagar" | "receber";
export type GrupoDre = "impostos" | "producao" | "administrativo";

export const gruposDre: Record<GrupoDre, string> = {
  impostos: "Impostos e deduções",
  producao: "Custos de produção",
  administrativo: "Despesas administrativas",
};

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const reais = (value: number) => currency.format(value);
export const dataBr = (value: string) => value.split("-").reverse().join("/");
export const hojeFinanceiro = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());

export function centavos(value: number) {
  return Math.round((value + Number.EPSILON) * 100);
}
