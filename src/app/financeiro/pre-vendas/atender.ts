"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { podeAcessar } from "@/lib/acesso";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function atender(id: string, revisao: number, acao: string, forma?: string, conta?: string,
  adquirente?: string, parcelas?: number) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return "Sua sessão expirou.";
  const { data: perfil } = await db.from("usuarios").select("status,nivel_acesso,areas_acesso").eq("id", user.id).single();
  if (perfil?.status !== "ativo" || !podeAcessar(perfil, "financeiro")) return "Acesso exclusivo do Financeiro.";
  const homologacao = process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao";
  if (!homologacao && !process.env.SUPABASE_SERVICE_ROLE_KEY) return "Abra o Financeiro no computador do ERP para confirmar recebimentos.";
  if (typeof id !== "string" || !uuid.test(id) || !Number.isInteger(revisao) || revisao < 1 ||
      !["iniciar", "devolver", "receber"].includes(acao)) return "Dados de atendimento inválidos.";
  const cartao = forma === "cartao_debito" || forma === "cartao_credito_vencimento" || forma === "cartao_credito_parcelado";
  if (acao === "receber") {
    if (cartao) {
      if (typeof adquirente !== "string" || !uuid.test(adquirente) || parcelas === undefined ||
        !Number.isInteger(parcelas) || (forma === "cartao_credito_parcelado" ? parcelas < 2 || parcelas > 12 : parcelas !== 1)) {
        return "Selecione a adquirente e confira as parcelas.";
      }
    } else if ((forma !== "pix" && forma !== "dinheiro") || typeof conta !== "string" || !uuid.test(conta)) {
      return "Selecione uma conta de recebimento e a forma de pagamento.";
    }
  }
  if (homologacao) {
    const { error } = await db.rpc("atender_pedido_sessao", {
      p_id: id, p_revisao: revisao, p_acao: acao,
      p_forma: acao === "receber" ? forma : null,
      p_conta: acao === "receber" && !cartao ? conta : null,
      p_adquirente: acao === "receber" && cartao ? adquirente : null,
      p_parcelas: acao === "receber" && cartao ? parcelas : 1,
    });
    if (!error) return null;
    return error.code === "P0001" ? error.message : "Confira a fila e o recebimento antes de tentar novamente.";
  }
  const admin = createAdminClient();
  const { error } = acao === "receber" && cartao
    ? await admin.rpc("atender_pre_venda_cartao", {
      p_operador: user.id, p_id: id, p_revisao: revisao, p_forma: forma, p_adquirente: adquirente, p_parcelas: parcelas,
    })
    : await admin.rpc("atender_pre_venda_financeiro", {
    p_operador: user.id, p_id: id, p_revisao: revisao, p_acao: acao,
    p_forma: acao === "receber" ? forma : null, p_conta: acao === "receber" ? conta : null,
  });
  if (!error) return null;
  return error.code === "P0001" ? error.message : "Não foi possível concluir o atendimento. Atualize a fila antes de tentar novamente.";
}
