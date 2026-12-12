export const condicoesPagamento = [
  { value: "a_vista", label: "À vista" },
  { value: "quinze_dias", label: "15 dias" },
  { value: "trinta_dias", label: "30 dias" },
  { value: "trinta_sessenta", label: "30/60 dias" },
  { value: "pix", label: "PIX" },
  { value: "boleto", label: "Boleto" },
  { value: "dinheiro", label: "Dinheiro" },
  { value: "cartao_debito", label: "Cartão de débito — vencimento" },
  { value: "cartao_credito_vencimento", label: "Cartão crédito — vencimento" },
  { value: "cartao_credito_parcelado", label: "Cartão crédito — parcelado" },
  { value: "cartao_alimentacao", label: "Cartão alimentação" },
  { value: "cartao_refeicao", label: "Cartão refeição" },
];

export const condicoesNovaVenda = condicoesPagamento.filter(item =>
  item.value !== "cartao_alimentacao" && item.value !== "cartao_refeicao");

export function planoAceitaCondicao(plano: { modalidade: string | null }, condicao: string) {
  return plano.modalidade === null || plano.modalidade === condicao;
}

export function rotuloPagamento(value: string) {
  return condicoesPagamento.find(option => option.value === value)?.label ?? value;
}
