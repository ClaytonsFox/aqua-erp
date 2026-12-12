import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ erro: "Origem não autorizada." }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ erro: "Entre para continuar." }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.venda_id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.venda_id)
    || !["pedido.faturado", "entrega.concluida"].includes(body.evento)
    || typeof body.data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.data)) {
    return Response.json({ erro: "Informe venda, evento e data válidos." }, { status: 400 });
  }
  const { error } = await supabase.rpc("crm_registrar_evento", { p_venda: body.venda_id, p_evento: body.evento, p_data: body.data });
  return error ? Response.json({ erro: error.message }, { status: 409 }) : new Response(null, { status: 204 });
}
