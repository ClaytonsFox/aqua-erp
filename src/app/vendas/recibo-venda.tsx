"use client";

import { CampoRecibo as Campo, ReciboImpressao } from "@/components/recibo-impressao";
import { createClient } from "@/lib/supabase/client";
import { condicoesPagamento } from "@/lib/vendas";
import type { CabecalhoEmpresa } from "@/lib/empresa";

type Relation<T> = T | T[] | null;
type Cliente = {
  nome_razao_social: string;
  cpf_cnpj: string | null;
};

export type DadosRecibo = {
  numero: number;
  data_venda: string;
  criado_em: string;
  status: string;
  condicao_pagamento: string;
  parcelas: number;
  subtotal: number;
  desconto: number;
  total: number;
  frete_valor: number;
  observacoes: string | null;
  clientes_fornecedores: Relation<Cliente>;
  usuarios: Relation<{ nome: string }>;
  itens_venda: {
    id: string;
    quantidade: number;
    preco_unitario: number;
    desconto: number;
    total_item: number;
    produtos: Relation<{ codigo: string | null; nome: string; unidade_medida: string }>;
  }[];
};

const amount = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat("pt-BR", { useGrouping: false, maximumFractionDigits: 3 });
const related = <T,>(value: Relation<T>) => Array.isArray(value) ? value[0] : value;

const horaLocal = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

export async function carregarReciboVenda(id: string): Promise<DadosRecibo> {
  const { data, error } = await createClient().from("vendas").select(
    "numero,data_venda,criado_em,status,condicao_pagamento,parcelas,total,subtotal,desconto,frete_valor,observacoes," +
    "clientes_fornecedores(nome_razao_social,cpf_cnpj)," +
    "usuarios(nome),itens_venda(id,quantidade,preco_unitario,desconto,total_item,produtos(codigo,nome,unidade_medida))",
  ).eq("id", id).order("id", { referencedTable: "itens_venda" })
    .overrideTypes<DadosRecibo[], { merge: false }>();
  if (error) throw new Error(error.message);
  if (!data?.[0]) throw new Error("Venda não encontrada ou sem acesso.");
  return data[0];
}

export function ReciboVenda({ receipt, company, close }: {
  receipt: DadosRecibo; company: CabecalhoEmpresa; close: () => void;
}) {
  const cliente = related(receipt.clientes_fornecedores);
  const primeiroNomeVendedor = related(receipt.usuarios)?.nome.trim().split(/\s+/, 1)[0];
  const condicao = condicoesPagamento.find(opcao => opcao.value === receipt.condicao_pagamento)?.label
    ?? receipt.condicao_pagamento;
  const pagamento = receipt.condicao_pagamento === "cartao_credito_parcelado" && receipt.parcelas > 1
    ? `${condicao} (${receipt.parcelas}x)` : condicao;
  const subtotal = receipt.subtotal > 0 ? receipt.subtotal
    : receipt.itens_venda.reduce((soma, item) => soma + item.quantidade * item.preco_unitario, 0);
  const frete = receipt.frete_valor ?? 0;
  const desconto = Math.max(0, Math.round((subtotal + frete - receipt.total) * 100) / 100);
  const totalItens = receipt.itens_venda.reduce((soma, item) => soma + item.quantidade, 0);
  const unidades = new Set(receipt.itens_venda.map(item => related(item.produtos)?.unidade_medida));
  const orcamento = ["orcamento", "rascunho"].includes(receipt.status);
  const data = receipt.data_venda.split("-").reverse().join("/");
  const hora = new Date(receipt.criado_em);
  const titulo = orcamento ? "Orçamento" : "Cupom de compra / Comprovante de venda";

  return (
    <ReciboImpressao title={`${titulo} #${receipt.numero}`} company={company} close={close} modelo="venda">
      <div className="voucher-heading">
        <h3 className={orcamento ? "voucher-title" : "voucher-title voucher-sale-title"}>{titulo}</h3>
        {!orcamento && <p className="voucher-non-fiscal">COMPROVANTE NÃO FISCAL</p>}
      </div>
      <dl className="voucher-section">
        <div className="voucher-meta">
          <Campo label="Data">{data}</Campo>
          <Campo label="Hora">{Number.isNaN(hora.valueOf()) ? null : <time dateTime={hora.toISOString()}>{horaLocal.format(hora)}</time>}</Campo>
        </div>
        <Campo label={orcamento ? "Orçamento" : "Pedido/Venda"}>#{receipt.numero}</Campo>
        <Campo label="Vendedor">{primeiroNomeVendedor}</Campo>
        <Campo label="Cliente">{cliente?.nome_razao_social}</Campo>
        <Campo label="CPF/CNPJ">{cliente?.cpf_cnpj}</Campo>
        <Campo label="Obs.">{receipt.observacoes}</Campo>
        {receipt.status === "cancelada" && <Campo label="Situação">Venda cancelada</Campo>}
      </dl>
      <div className="voucher-section">
        <table className="voucher-items">
          <thead><tr>
            <th scope="col">Cód.</th><th scope="col">Descrição</th><th scope="col">Qtd.</th>
            <th scope="col">Vl. un.</th><th scope="col">Total</th>
          </tr></thead>
          <tbody>{receipt.itens_venda.map(item => {
            const produto = related(item.produtos);
            return <tr key={item.id}>
              <td>{produto?.codigo || "—"}</td>
              <td>{produto?.nome || "Produto não disponível"}</td>
              <td>{quantity.format(item.quantidade)}{produto?.unidade_medida && <small>{produto.unidade_medida}</small>}</td>
              <td>{amount.format(item.preco_unitario)}</td>
              <td>{amount.format(item.total_item)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <dl className="voucher-section voucher-totals">
        <Campo label={unidades.size === 1 && !unidades.has(undefined) ? "Qtd. total de itens" : "Itens listados"}>
          {quantity.format(unidades.size === 1 && !unidades.has(undefined) ? totalItens : receipt.itens_venda.length)}
        </Campo>
        <Campo label="Subtotal">R$ {amount.format(subtotal)}</Campo>
        <Campo label="Desconto">R$ {amount.format(desconto)}</Campo>
        {frete > 0 && <Campo label="Frete">R$ {amount.format(frete)}</Campo>}
        <Campo label={orcamento ? "Total do orçamento" : "Total a pagar"}>R$ {amount.format(receipt.total)}</Campo>
      </dl>
      <dl className="voucher-section voucher-totals">
        <Campo label="Condição de pagamento">{pagamento}</Campo>
      </dl>
      <footer className="voucher-section voucher-footer">
        <p>Obrigado pela preferência!</p>
        <p>Volte sempre!</p>
      </footer>
    </ReciboImpressao>
  );
}
