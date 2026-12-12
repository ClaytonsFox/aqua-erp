export type FaixaPreco = {
  id: string;
  qtd_minima: number;
  qtd_maxima: number | null;
  preco_unitario: number;
  ativo: boolean;
};

export type ProdutoComPrecos = {
  preco_venda: number;
  produto_faixas_preco: FaixaPreco[];
};

export function lerQuantidade(valor: string) {
  const texto = valor.trim().replace(",", ".");
  const quantidade = Number(texto);
  return /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(texto) && quantidade > 0 && quantidade < 1e11
    ? quantidade : null;
}

export function cotarProduto(produto: ProdutoComPrecos, quantidade: number) {
  const base = produto.preco_venda;
  const faixas = produto.produto_faixas_preco.filter(faixa => faixa.ativo && faixa.preco_unitario < base);
  const faixa = faixas.find(faixa => faixa.qtd_minima <= quantidade &&
    (faixa.qtd_maxima === null || faixa.qtd_maxima >= quantidade));
  const preco = faixa?.preco_unitario ?? base;
  const proxima = faixas.filter(faixa => faixa.qtd_minima > quantidade && faixa.preco_unitario < preco)
    .sort((a, b) => a.qtd_minima - b.qtd_minima)[0];

  return {
    faixa,
    preco,
    economia: totalEmCentavos(quantidade, base) - totalEmCentavos(quantidade, preco),
    proxima,
  };
}

export function totalEmCentavos(quantidade: number, preco: number) {
  const milesimos = BigInt(Math.round(quantidade * 1000));
  const centavos = BigInt(Math.round(preco * 100));
  return Number((milesimos * centavos + BigInt(500)) / BigInt(1000));
}

export const camposFaixas = "produto_faixas_preco(id,qtd_minima,qtd_maxima,preco_unitario,ativo)";
