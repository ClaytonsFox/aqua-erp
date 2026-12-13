"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function SessaoEmpresa() {
  const path = usePathname();
  const [nome, mostrar] = useState("");
  const ocultar = path === "/login" || path === "/selecionar-empresa";
  useEffect(() => {
    if (ocultar) return;
    const db = createClient();
    let atual = true;
    const { data } = db.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") window.location.reload();
    });
    void db.rpc("empresas_da_sessao").then(({ data }) => {
      const e = data?.[0];
      if (atual) mostrar(e?.selecionada ? e.codigo + " · " + e.nome : "");
    });
    const voltar = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener("pageshow", voltar);
    return () => { atual = false; data.subscription.unsubscribe(); window.removeEventListener("pageshow", voltar); };
  }, [ocultar]);
  if (ocultar || path === "/saas") return null;
  return <a className="mx-3 inline-block rounded-md bg-amber-100 px-2 py-1 underline print:hidden" href={path === "/venda-mobile" ? "/selecionar-empresa?destino=venda-mobile" : "/selecionar-empresa"}>
    {nome || "Empresa"} · Trocar ou sair
  </a>;
}
