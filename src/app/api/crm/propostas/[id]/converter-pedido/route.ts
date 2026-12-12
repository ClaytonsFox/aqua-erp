import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ erro: "Origem não autorizada." }, { status: 403 });
  }
  const { id } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return Response.json({ erro: "Identificador inválido." }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ erro: "Entre para continuar." }, { status: 401 });
  const { data, error } = await supabase.rpc("crm_converter_proposta", { p_id: id });
  return error
    ? Response.json({ erro: error.message }, { status: 409 })
    : Response.json({ venda_id: data });
}
