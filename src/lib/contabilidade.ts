import type { GrupoDre } from "./financeiro";

type Cadastro = { id: string; codigo: string; nome: string; ativo: boolean };
export type CategoriaFinanceira = Cadastro & { conta_gerencial?: string | null; compra_estoque?: boolean };
export type Classificacao = Cadastro & { grupo: GrupoDre; conta_gerencial?: string | null };
export type CentroCusto = Cadastro & { classificacao_dre_id: string | null };
export type FormaPagamento = Cadastro & { conta_financeira_id: string | null; adquirente_id: string | null };
export type ContaContabil = { id: string; nome: string; ativo: boolean };
export type AdquirenteContabil = ContaContabil & { conta_financeira_id: string | null };
export type CatalogosContabeis = {
  categorias: CategoriaFinanceira[]; centros: CentroCusto[]; classes: Classificacao[];
  formas: FormaPagamento[]; adquirentes: AdquirenteContabil[];
};
