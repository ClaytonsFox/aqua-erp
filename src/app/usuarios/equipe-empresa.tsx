"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { perfis, type Perfil } from "@/lib/acesso";

type Membro = { id: string; nome: string; nivel_acesso: Perfil; status: string };

export function EquipeEmpresa({ membros, usuario }: { membros: Membro[]; usuario: string }) {
  return <ul className="max-w-3xl divide-y rounded-xl border bg-white px-5">
    {membros.map(m => <li className="py-4" key={m.id}>
      <strong>{m.nome}{m.id === usuario && " (você)"}</strong>
      <p className="text-sm text-slate-600">{m.status} · {perfis[m.nivel_acesso]?.nome}</p>
      {m.id !== usuario && m.nivel_acesso !== "administrador" && m.status === "ativo" && <PerfilEmpresa membro={m} />}
    </li>)}
  </ul>;
}

function PerfilEmpresa({ membro }: { membro: Membro }) {
  const [perfil, mudar] = useState<Perfil>(membro.nivel_acesso);
  const [salvando, aguardar] = useState(false);
  const [erro, avisar] = useState("");
  async function salvar() {
    aguardar(true);
    try {
      const { error } = await createClient().rpc("ajustar_perfil_empresa", {
        p_membro: membro.id, p_anterior: membro.nivel_acesso, p_novo: perfil,
      });
      if (error) throw error;
      window.location.reload();
    } catch {
      avisar("Não foi possível salvar. Confira as áreas permitidas e atualize a página.");
      aguardar(false);
    }
  }
  return <div className="mt-3 flex flex-wrap gap-3">
    <select aria-label={"Perfil de " + membro.nome} className="rounded-lg border p-2" disabled={salvando}
      value={perfil} onChange={e => { mudar(e.target.value as Perfil); avisar(""); }}>
      {Object.entries(perfis).filter(([id]) => id !== "administrador").map(([id, p]) =>
        <option key={id} value={id}>{p.nome}</option>)}
    </select>
    <button className="rounded-lg bg-teal-800 px-4 py-2 text-white disabled:opacity-50" disabled={salvando || perfil === membro.nivel_acesso}
      onClick={salvar}>Salvar nesta empresa</button>
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
  </div>;
}
