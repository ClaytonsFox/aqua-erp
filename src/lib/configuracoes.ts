import type { SupabaseClient } from "@supabase/supabase-js";

export type Formato = "a4" | "bobina";
export type Configuracoes = {
  empresa_id: string;
  revisao: string;
  validade_orcamento_dias: number;
  alerta_vencimento_dias: number;
  desconto_maximo: number;
  bloquear_inadimplente: boolean;
  autorizar_negativo: boolean;
  alertar_estoque: boolean;
  formato_venda: Formato;
  formato_baixa: Formato;
  rodape: string;
  mensagem_expedicao?: string;
  cor: string;
  logo: string | null;
};

export async function lerConfiguracoes(db: SupabaseClient): Promise<Configuracoes | null> {
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE !== "homologacao") return null;
  const { data, error } = await db.from("configuracoes_empresa").select("*").single<Configuracoes>();
  if (error || !data?.revisao) return null;
  return data;
}

export function validadePadrao(data: string, dias?: number) {
  if (!data || !dias) return "";
  const d = new Date(data + "T12:00:00Z");
  if (!Number.isFinite(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
