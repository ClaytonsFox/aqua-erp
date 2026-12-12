export const perfis = {
  administrador: { nome: "Administrador", descricao: "Módulos operacionais, usuários e cadastro da empresa." },
  comercial: { nome: "Comercial", descricao: "Clientes, fornecedores, vendas e recibos." },
  estoque: { nome: "Estoque", descricao: "Produtos e movimentações de estoque." },
  financeiro: { nome: "Financeiro", descricao: "Títulos, contas, adquirentes, conciliação e relatórios." },
  operador: { nome: "Operador geral", descricao: "Acesso operacional a todos os módulos, preservado para contas existentes." },
  basico: { nome: "Acesso básico", descricao: "Acesso ao início, sem módulos operacionais." },
} as const;

export type Perfil = keyof typeof perfis;
export type Modulo = "administracao" | "cadastros" | "estoque" | "vendas" | "financeiro";
export const areasAcesso = ["comercial", "estoque", "financeiro"] as const;
export type AreaAcesso = (typeof areasAcesso)[number];
export type AcessoUsuario = { nivel_acesso: unknown; areas_acesso?: unknown };

const modulos: Record<Perfil, readonly Modulo[]> = {
  administrador: ["administracao", "cadastros", "estoque", "vendas", "financeiro"],
  operador: ["cadastros", "estoque", "vendas", "financeiro"],
  comercial: ["cadastros", "vendas"],
  estoque: ["estoque"],
  financeiro: ["financeiro"],
  basico: [],
};

export function ehPerfil(value: unknown): value is Perfil {
  return typeof value === "string" && Object.hasOwn(perfis, value);
}

export function podeAcessar(perfil: unknown, modulo: Modulo) {
  if (ehPerfil(perfil)) return modulos[perfil].includes(modulo);
  if (!perfil || typeof perfil !== "object" || !("nivel_acesso" in perfil)) return false;
  const acesso = perfil as AcessoUsuario;
  if (modulo === "administracao") return acesso.nivel_acesso === "administrador";
  const area = modulo === "cadastros" || modulo === "vendas" ? "comercial" : modulo;
  return areasEfetivas(acesso).includes(area);
}

export function ehAreaAcesso(value: unknown): value is AreaAcesso {
  return typeof value === "string" && (areasAcesso as readonly string[]).includes(value);
}

export function areasEfetivas(acesso: AcessoUsuario): AreaAcesso[] {
  if (acesso.nivel_acesso === "administrador" ||
    (acesso.nivel_acesso === "operador" && !Array.isArray(acesso.areas_acesso))) return [...areasAcesso];
  if (Array.isArray(acesso.areas_acesso)) return acesso.areas_acesso.filter(ehAreaAcesso);
  return ehAreaAcesso(acesso.nivel_acesso) ? [acesso.nivel_acesso] : [];
}

export function rotuloAcesso(acesso: AcessoUsuario) {
  if (acesso.nivel_acesso === "administrador") return perfis.administrador.nome;
  const areas = areasEfetivas(acesso);
  return areas.length ? areas.map(area => perfis[area].nome).join(" + ") : perfis.basico.nome;
}

export const camposUsuario = "id,nome,email,cargo,status,nivel_acesso,areas_acesso,arquivado_em,revisao_acesso";
