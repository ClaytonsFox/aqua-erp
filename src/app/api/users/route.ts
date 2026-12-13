import { areasAcesso, camposUsuario } from "@/lib/acesso";
import { sessaoAdministrativa } from "@/lib/seguranca-admin";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao") {
    return Response.json({ error: "O cadastro global está indisponível durante a migração multiempresa." }, { status: 403 });
  }
  let etapa = "verificar_sessao";
  try {
    return await cadastrarUsuario(request, valor => { etapa = valor; });
  } catch (falha) {
    const tipo = falha instanceof Error ? falha.name : typeof falha;
    console.error(`[usuarios] Falha inesperada na etapa ${etapa} (${tipo}).`);
    if (falha instanceof Error && falha.stack) {
      // Registra apenas os frames, pois a mensagem pode conter dados da requisição.
      const frames = falha.stack.split("\n").filter(linha => linha.trimStart().startsWith("at "));
      console.error(frames.join("\n"));
    }
    return Response.json({ error: "O servidor interrompeu o cadastro. Confira a lista de usuários antes de tentar novamente." },
      { status: 500 });
  }
}

async function cadastrarUsuario(request: Request, registrarEtapa: (etapa: string) => void) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "Origem não autorizada." }, { status: 403 });
  }
  const sessao = await sessaoAdministrativa();
  if (!sessao.autorizado) {
    const error = sessao.status === 503 ? "Não foi possível verificar seu acesso no banco. Tente novamente."
      : sessao.status === 401 ? "Sua sessão expirou. Entre no AquaERP novamente."
      : "Apenas administradores ativos podem cadastrar usuários.";
    return Response.json({ error }, { status: sessao.status });
  }
  const { supabase } = sessao;

  registrarEtapa("validar_formulario");
  let fields: Record<string, unknown>;
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    fields = value as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Dados de cadastro inválidos." }, { status: 400 });
  }

  const nome = String(fields.nome ?? "").trim();
  const email = String(fields.email ?? "").trim().toLowerCase();
  const cargo = String(fields.cargo ?? "").trim();
  const senha = typeof fields.senha === "string" ? fields.senha : "";
  const { areas_acesso, administrador, status } = fields;
  if (!nome || !email || !cargo || senha.length < 8 || typeof administrador !== "boolean" || !Array.isArray(areas_acesso)
    || !areas_acesso.every(area => areasAcesso.some(areaPermitida => areaPermitida === area))
    || (status !== "ativo" && status !== "inativo")) {
    return Response.json({ error: "Preencha todos os campos e confirme o perfil e o status. A senha deve ter ao menos 8 caracteres." }, { status: 400 });
  }

  registrarEtapa("inicializar_cliente_admin");
  const admin = createAdminClient();
  registrarEtapa("criar_conta_auth");
  const { data, error } = await admin.auth.admin.createUser({
    email, password: senha, email_confirm: true, user_metadata: { nome },
  });
  if (error || !data.user) {
    return Response.json({ error: error?.message ?? "Falha ao criar o acesso." }, { status: 400 });
  }

  // A alteração de acesso usa a sessão do administrador, para aplicar RLS e registrar a autoria.
  registrarEtapa("configurar_perfil");
  try {
    const { data: created, error: profileError } = await supabase.from("usuarios")
      .update({ nome, cargo, nivel_acesso: administrador ? "administrador" : "basico", areas_acesso, status }).eq("id", data.user.id)
      .select(camposUsuario).single();
    if (!profileError && created) return Response.json({ user: created }, { status: 201 });
    console.error("[usuarios] Falha ao configurar o perfil", { codigo: profileError?.code });
  } catch (falha) {
    console.error("[usuarios] Exceção ao configurar o perfil", { tipo: falha instanceof Error ? falha.name : typeof falha });
  }

  registrarEtapa("reverter_conta_incompleta");
  const { error: cleanupError } = await admin.auth.admin.deleteUser(data.user.id);
  return Response.json({
    error: cleanupError ? "O perfil não foi configurado. O acesso recém-criado precisa ser revisado no Supabase."
      : "O perfil não pôde ser configurado. O acesso recém-criado foi revertido.",
  }, { status: 500 });
}
