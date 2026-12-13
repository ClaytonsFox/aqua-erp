import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  if (process.env.AQUA_VENDAS_SOMENTE_APP === "1") {
    const rota = request.nextUrl.pathname;
    if (rota === "/") return NextResponse.redirect(new URL("/venda-mobile", request.url));
    if (!["/venda-mobile", "/login", "/selecionar-empresa", "/manifest.webmanifest"].includes(rota)) {
      return new NextResponse("Rota indisponível no app de vendas.", { status: 404 });
    }
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items) { items.forEach(({ name, value }) => request.cookies.set(name, value)); response = NextResponse.next({ request }); items.forEach(({ name, value, options }) => response.cookies.set(name, value, options)); },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" && path !== "/selecionar-empresa" && path !== "/saas"
    && path !== "/manifest.webmanifest" && !path.startsWith("/_next/")) {
    const mobile = path === "/venda-mobile" || process.env.AQUA_VENDAS_SOMENTE_APP === "1" ||
      (path === "/login" && request.nextUrl.searchParams.get("destino") === "venda-mobile");
    const logado = !!data?.claims?.sub;
    if (!logado && path === "/login") return response;
    const empresa = logado && path !== "/login" ? await supabase.rpc("empresas_da_sessao") : null;
    if (!empresa?.data?.[0]?.selecionada) {
      const destino = new URL(logado ? "/selecionar-empresa" : "/login", request.url);
      if (mobile) destino.searchParams.set("destino", "venda-mobile");
      const bloqueio = path.startsWith("/api/") || request.method !== "GET" && request.method !== "HEAD"
        ? NextResponse.json({ error: "Selecione a empresa da sessão." }, { status: logado ? 403 : 401 })
        : NextResponse.redirect(destino);
      for (const cookie of response.cookies.getAll()) bloqueio.cookies.set(cookie);
      bloqueio.headers.set("Cache-Control", "private, no-store");
      return bloqueio;
    }
  }
  return response;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"] };
