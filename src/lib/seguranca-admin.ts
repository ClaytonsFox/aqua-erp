import { createClient } from "@/lib/supabase/server";
import { podeAcessar } from "@/lib/acesso";

export async function sessaoAdministrativa() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { autorizado: false, status: 401 } as const;
  const { data: perfil, error } = await supabase.from("usuarios").select("nivel_acesso,status").eq("id", user.id).maybeSingle();
  if (error) return { autorizado: false, status: 503 } as const;
  if (perfil?.status !== "ativo" || !podeAcessar(perfil.nivel_acesso, "administracao")) {
    return { autorizado: false, status: 403 } as const;
  }
  return { autorizado: true, supabase, perfil: perfil.nivel_acesso, usuarioId: user.id } as const;
}

export function acessoNegado(status: 401 | 403 | 503) {
  const mensagem = status === 503 ? "Não foi possível verificar o acesso no banco. Tente novamente."
    : status === 401 ? "Entre no AquaERP para continuar." : "Acesso exclusivo de administradores.";
  return Response.json({ erro: mensagem },
    { status, headers: { "Cache-Control": "no-store" } });
}

export function cabecalhosDownload(nome: string, tipo: string) {
  return {
    "Content-Type": tipo,
    "Content-Disposition": `attachment; filename="${nome}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
}
