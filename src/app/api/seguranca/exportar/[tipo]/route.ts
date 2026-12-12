import Papa from "papaparse";
import { acessoNegado, cabecalhosDownload, sessaoAdministrativa } from "@/lib/seguranca-admin";

const exportacoes = {
  pagar: {
    tabela: "financeiro", filtros: { tipo: "pagar" },
    colunas: { id:"ID", descricao:"Descrição", status:"Situação", competencia:"Competência", vencimento:"Vencimento",
      pagamento:"Data do pagamento", valor_original:"Valor original (R$)", valor_pago:"Valor pago (R$)",
      forma_pagamento:"Forma de pagamento", parceiros:"Fornecedor", contas_financeiras:"Conta" },
    relacoes: ",parceiros:clientes_fornecedores(nome_razao_social),contas_financeiras(nome)", monetarias: ["valor_original","valor_pago"],
  },
  receber: {
    tabela: "financeiro", filtros: { tipo: "receber" },
    colunas: { id:"ID", descricao:"Descrição", status:"Situação", competencia:"Competência", vencimento:"Vencimento",
      pagamento:"Data do pagamento", valor_original:"Valor original (R$)", valor_pago:"Valor recebido (R$)",
      forma_pagamento:"Forma de pagamento", parceiros:"Cliente", contas_financeiras:"Conta" },
    relacoes: ",parceiros:clientes_fornecedores(nome_razao_social),contas_financeiras(nome)", monetarias: ["valor_original","valor_pago"],
  },
  estoque: {
    tabela: "produtos", filtros: {},
    colunas: { id:"ID", codigo:"Código", nome:"Produto", categoria:"Categoria", unidade_medida:"Unidade",
      estoque_atual:"Saldo atual", estoque_minimo:"Estoque mínimo", custo_medio:"Custo médio (R$)",
      preco_venda:"Preço de venda (R$)", ativo:"Ativo" },
    relacoes: "", monetarias: ["custo_medio","preco_venda"],
  },
  clientes: {
    tabela: "clientes_fornecedores", filtros: {},
    colunas: { id:"ID", nome_razao_social:"Nome / Razão social", nome_fantasia:"Nome fantasia", cpf_cnpj:"CPF/CNPJ",
      inscricao_estadual:"Inscrição estadual", telefone:"Telefone", email:"E-mail", endereco:"Logradouro", numero:"Número",
      bairro:"Bairro", cidade:"Cidade", estado:"UF", cep:"CEP", ativo:"Ativo" },
    relacoes: "", monetarias: [],
  },
} as const;

type Dado = string | number | boolean | null;
type Linha = Record<string, Dado | { nome?: string; nome_razao_social?: string }>;
const decimal = new Intl.NumberFormat("pt-BR", { useGrouping:false, maximumFractionDigits:4 });
const reais = new Intl.NumberFormat("pt-BR", { useGrouping:false, minimumFractionDigits:2, maximumFractionDigits:2 });

function celula(valor: Linha[string], monetario: boolean, chave: string) {
  if (typeof valor === "number") return (monetario ? reais : decimal).format(valor);
  if (typeof valor === "boolean") return valor ? "Sim" : "Não";
  if (typeof valor === "object" && valor !== null) return valor.nome ?? valor.nome_razao_social ?? "";
  if (typeof valor === "string" && chave === "cpf_cnpj") {
    return valor.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
      .replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  }
  if (typeof valor === "string" && chave === "cep") return valor.replace(/^(\d{5})(\d{3})$/, "$1-$2");
  return valor ?? "";
}

export async function GET(request: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const sessao = await sessaoAdministrativa();
  if (!sessao.autorizado) return acessoNegado(sessao.status);
  if (request.headers.get("sec-fetch-site") === "cross-site") return acessoNegado(403);
  if (!Object.hasOwn(exportacoes, tipo)) return Response.json({ erro: "Exportação não encontrada." }, { status: 404 });

  const regra = exportacoes[tipo as keyof typeof exportacoes];
  const campos = Object.entries(regra.colunas);
  const selecao = campos.map(([chave]) => chave).filter(chave => !["parceiros","contas_financeiras"].includes(chave)).join(",") + regra.relacoes;
  const dados: Linha[] = [];
  const lote = 500;
  let ultimoId: string | undefined;
  for (;;) {
    let consulta = sessao.supabase.from(regra.tabela).select(selecao).match(regra.filtros).order("id").limit(lote);
    if (ultimoId) consulta = consulta.gt("id", ultimoId);
    if (tipo === "estoque") consulta = consulta.in("categoria", ["alevinos","racao"]);
    if (tipo === "clientes") consulta = consulta.in("tipo", ["cliente","ambos"]);
    const { data, error } = await consulta.overrideTypes<Linha[], { merge:false }>();
    if (error) return Response.json({ erro: "Não foi possível carregar os dados da exportação." }, { status: 502 });
    if (!data?.length) break;
    dados.push(...data);
    if (data.length < lote) break;
    ultimoId = String(data[data.length - 1].id);
  }
  const monetarias: readonly string[] = regra.monetarias;
  const csv = Papa.unparse({
    fields: campos.map(([, rotulo]) => rotulo),
    data: dados.map(linha => campos.map(([chave]) => {
      const valor = linha[chave];
      const pronto = celula(valor, monetarias.includes(chave), chave);
      return typeof valor !== "number" && /^[\s\uFEFF]*[=+\-@\t\r\n]/u.test(pronto) ? "'" + pronto : pronto;
    })),
  }, { delimiter: ";" });
  return new Response("\uFEFF" + csv, { headers: cabecalhosDownload(`aqua-erp-${tipo}.csv`, "text/csv; charset=utf-8") });
}
