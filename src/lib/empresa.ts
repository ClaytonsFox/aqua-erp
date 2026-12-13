import type { Configuracoes } from "./configuracoes";
import type { createClient } from "@/lib/supabase/server";

export const camposEmpresa = [
  ["razao_social", "Razão social / Nome do produtor"],
  ["nome_fantasia", "Nome fantasia"],
  ["cpf_cnpj", "CPF/CNPJ"],
  ["endereco", "Logradouro"],
  ["numero", "Número"],
  ["complemento", "Complemento"],
  ["bairro", "Bairro"],
  ["cidade", "Cidade"],
  ["uf", "UF"],
  ["cep", "CEP"],
  ["telefone", "Telefone"],
  ["email", "E-mail"],
] as const;

export type CadastroEmpresa = Record<(typeof camposEmpresa)[number][0], string | null>;
export type CabecalhoEmpresa = { impressao?: Pick<Configuracoes, "logo" | "cor" | "rodape" | "formato_venda" | "formato_baixa">; name: string; document?: string; address?: string; city?: string; phone?: string; email?: string };

export async function lerEmpresa(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase.from("empresa").select("*").eq("id", 1)
    .overrideTypes<CadastroEmpresa[], { merge: false }>();
  return { data: data?.[0] ?? null, error };
}

export function cabecalhoEmpresa(company: CadastroEmpresa | null, config?: Configuracoes | null): CabecalhoEmpresa {
  if (!company) return {
    name: process.env.RECIBO_EMPRESA_NOME?.trim() || process.env.FINANCEIRO_EMPRESA_NOME?.trim() || "AquaERP",
    address: process.env.RECIBO_EMPRESA_ENDERECO?.trim(),
    city: process.env.RECIBO_EMPRESA_CIDADE_UF_CEP?.trim(),
    phone: process.env.RECIBO_EMPRESA_TELEFONE?.trim(),
  };

  const address = [[company.endereco, company.numero].filter(Boolean).join(", "), company.complemento, company.bairro]
    .filter(Boolean).join(" - ");
  const city = [[company.cidade, company.uf].filter(Boolean).join(" - "), company.cep].filter(Boolean).join(", ");

  return {
    impressao: config ? { logo: config.logo, cor: config.cor, rodape: config.rodape, formato_venda: config.formato_venda, formato_baixa: config.formato_baixa } : undefined,
    name: company.nome_fantasia?.trim() || company.razao_social?.trim() || "AquaERP",
    document: company.cpf_cnpj ?? undefined,
    address,
    city,
    phone: company.telefone ?? undefined,
    email: company.email ?? undefined,
  };
}
