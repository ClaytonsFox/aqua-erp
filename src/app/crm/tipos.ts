import type { ProdutoComPrecos } from "@/lib/precos-progressivos";

export type Cliente = { id: string; nome_razao_social: string };
export type Usuario = { id: string; nome: string };
export type Lead = { id: string; nome: string; cliente_id: string | null; origem: string | null; responsavel_id: string; documento: string | null; inscricao_estadual: string | null; caepf: string | null };
export type Propriedade = { id: string; lead_id: string; nome: string; endereco: string | null; distancia_km: number | null; restricoes_acesso: string | null; requer_aeracao: boolean; janela_recebimento: string | null };
export type Tanque = { id: string; propriedade_id: string; nome: string; sistema: string; especie: string | null; fase: string | null; area_m2: number | null; volume_m3: number | null; capacidade_peixes: number | null };
export type Contato = { id: string; lead_id: string; nome: string; funcao: string | null; telefone: string | null; email: string | null };
export type Interacao = { id: string; lead_id: string; canal: string; descricao: string; ocorrida_em: string };
export type Funil = { id: string; nome: string };
export type Etapa = { id: string; funil_id: string; nome: string; tipo: "aberta" | "ganha" | "perdida"; probabilidade: number; ordem: number };
export type Negocio = { id: string; lead_id: string; funil_id: string; etapa_id: string; titulo: string; categoria: string; valor_estimado: number; motivo_perda: string | null };
export type Produto = ProdutoComPrecos & { id: string; nome: string; unidade_medida: string };
export type Item = { produto_id: string; descricao: string; quantidade: number; preco_unitario: number; unidade: string; especificacao: string | null };
export type Proposta = {
  id: string; oportunidade_id: string; status: "rascunho" | "aprovada" | "convertida";
  venda_id: string | null; validade: string | null; condicao_pagamento: string;
  frete_modalidade: string; observacoes: string | null; crm_proposta_itens: Item[];
};
export type Venda = { id: string; cliente_id: string; numero: number; data_venda: string; total: number; itens_venda: { produtos: { categoria: string } | null }[] };
export type Tarefa = { id: string; lead_id: string; titulo: string; vence_em: string; concluida: boolean; responsavel_id: string };
export type Ciclo = {
  id: string; lead_id: string; produto_id: string; tipo: "alevinos" | "racao" | "equipamentos"; iniciado_em: string;
  quantidade_peixes: number | null; peso_medio_g: number | null; biomassa_kg: number | null; taxa_arracoamento_pct: number | null;
  ganho_diario_g: number | null; peso_alvo_g: number | null; peso_medido_em: string | null;
  estoque_medido_em: string | null; saldo_racao_kg: number | null; antecedencia_dias: number; serie: string | null; garantia_ate: string | null;
  manutencao_em: string | null; nps: number | null;
};
export type Chamado = { id: string; lead_id: string; assunto: string; categoria: string; descricao: string; status: string };
export type Evento = { venda_id: string; evento: string; ocorrido_em: string };
export type Mutacao = (executar: () => PromiseLike<{ error: { message: string } | null }>, mensagem?: string) => Promise<boolean>;

export const categorias = { alevinos: "Alevinos", racao: "Ração", equipamentos: "Equipamentos", mista: "Mista", outros: "Outros" };
export const motivos = { preco: "Preço", frete: "Frete", prazo: "Prazo", lote_indisponivel: "Lote indisponível", concorrencia: "Concorrência", outro: "Outro" };
export const canais = { ligacao: "Ligação", whatsapp: "WhatsApp", visita: "Visita técnica", email: "E-mail", outro: "Outro" };
export const sistemas = { tanque_rede: "Tanque-rede", viveiro_escavado: "Viveiro escavado", ras: "RAS", outro: "Outro" };
export const chamados = { agua: "Qualidade da água", mortalidade: "Mortalidade", equipamento: "Equipamento", assistencia: "Assistência em campo", outro: "Outro" };
export const statusChamado = { aberto: "Aberto", em_andamento: "Em andamento", resolvido: "Resolvido" };
