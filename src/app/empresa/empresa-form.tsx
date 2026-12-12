"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { camposEmpresa, type CadastroEmpresa } from "@/lib/empresa";
import { createClient } from "@/lib/supabase/client";

export function EmpresaForm({ company }: { company: CadastroEmpresa | null }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(camposEmpresa.map(([key]) => {
      const value = String(form.get(key) ?? "").trim();
      return [key, (key === "uf" ? value.toUpperCase() : value) || null];
    }));
    setMessage("");
    setError("");
    if (!fields.razao_social) {
      setError("Informe a razão social ou o nome do produtor.");
      return;
    }

    setSaving(true);
    try {
      const { error } = await createClient().from("empresa").upsert({ id: 1, ...fields });
      if (error) setError(error.message);
      else {
        setMessage("Cadastro da empresa salvo.");
        router.refresh();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível salvar o cadastro.");
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={save} className="max-w-4xl rounded-2xl bg-white p-5 shadow-sm">
    <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {camposEmpresa.map(([key, label]) => <label key={key} className="block text-sm font-semibold">
        {label}
        <input name={key} className="input mt-1" defaultValue={company?.[key] ?? ""}
          type={key === "email" ? "email" : key === "telefone" ? "tel" : "text"}
          pattern={key === "uf" ? "[A-Za-z]{2}" : undefined} maxLength={key === "uf" ? 2 : 180}
          required={key === "razao_social"} />
      </label>)}
      <div className="sm:col-span-2 lg:col-span-3">
        <button className="btn btn-primary">
          {saving ? "Salvando…" : "Salvar empresa"}
        </button>
      </div>
    </fieldset>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="mt-3 text-sm text-emerald-800">{message}</p>}
  </form>;
}
