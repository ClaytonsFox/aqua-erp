"use client";

import { useState } from "react";

export function PainelBackup() {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");

  async function gerar() {
    if (ocupado) return;
    setOcupado(true);
    setErro("");
    setMensagem("");
    try {
      const resposta = await fetch("/api/seguranca/backup", { method:"POST" });
      if (!resposta.ok) {
        const dados = await resposta.json().catch(() => null);
        throw new Error(dados?.erro ?? "Não foi possível gerar o backup.");
      }
      const nome = resposta.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "aqua-erp.dump";
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = nome;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setMensagem("Backup validado. Download iniciado.");
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível gerar o backup.");
    } finally {
      setOcupado(false);
    }
  }

  return <>
    <button className="btn btn-primary" type="button" onClick={gerar} disabled={ocupado}>
      {ocupado ? "Gerando e verificando backup…" : "Gerar Backup Agora"}
    </button>
    {ocupado && <p role="status" className="text-sm">A operação pode levar alguns minutos.</p>}
    {mensagem && <p role="status" className="text-sm text-emerald-800">{mensagem}</p>}
    {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
  </>;
}
