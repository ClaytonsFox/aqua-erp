"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type Account = { id: string; nome: string; ativo: boolean };
type Acquirer = {
  id: string;
  nome: string;
  taxa_debito: number;
  taxa_credito_avista: number;
  taxa_credito_parcelado: number;
  prazo_recebimento_dias: number | null;
  taxa_credito_7_a_12?: number | null;
  conta_financeira_id: string | null;
  ativo: boolean;
};

const fields = [
  ["taxa_debito", "Taxa de débito (%)"],
  ["taxa_credito_avista", "Taxa de crédito à vista (%)"],
  ["taxa_credito_parcelado", "Taxa de crédito parcelado (%)"],
] as const;
const percentage = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const button = "btn btn-primary";

export function Adquirentes({ accounts, initialAcquirers, podeEditar = true }: {
  accounts: Account[]; initialAcquirers: Acquirer[]; podeEditar?: boolean;
}) {
  const router = useRouter();
  const [acquirers, setAcquirers] = useState(initialAcquirers);
  const [editing, setEditing] = useState<Acquirer | "new">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const activeAccounts = accounts.filter(account => account.ativo);
  const current = editing !== "new" ? editing : undefined;

  function openForm(acquirer?: Acquirer) {
    setError("");
    setEditing(acquirer ?? "new");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nome = String(form.get("nome")).trim();
    const ativo = form.has("ativo");
    const accountId = String(form.get("conta") ?? "") || null;
    if (!nome || (ativo && !activeAccounts.some(account => account.id === accountId))) {
      setError("Informe o nome e vincule uma conta financeira ativa para habilitar a adquirente.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const values = {
        nome, ativo, conta_financeira_id: accountId,
        taxa_debito: Number(form.get("taxa_debito")),
        taxa_credito_avista: Number(form.get("taxa_credito_avista")),
        taxa_credito_parcelado: Number(form.get("taxa_credito_parcelado")),
        taxa_credito_7_a_12: form.get("taxa_credito_7_a_12") ? Number(form.get("taxa_credito_7_a_12")) : null,
        prazo_recebimento_dias: Number(form.get("prazo_recebimento_dias")),
      };
      const table = createClient().from("adquirentes_cartoes");
      const query = current ? table.update(values).eq("id", current.id) : table.insert(values);
      const { data, error } = await query.select("*").single();
      if (error) {
        setError(error.message);
        return;
      }
      setAcquirers(list => [...list.filter(item => item.id !== data.id), data]
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
      setEditing(undefined);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível salvar a adquirente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
      {podeEditar && <button className={button} disabled={busy} onClick={() => openForm()}>Nova adquirente</button>}
      {podeEditar && editing && <form key={current?.id ?? "new"} className="grid items-end gap-4 rounded-xl border p-4 md:grid-cols-2" onSubmit={save}>
        <label className="text-sm font-semibold">Nome
          <input className="input mt-1 w-full" name="nome" defaultValue={current?.nome} required />
        </label>
        <label className="text-sm font-semibold">Conta financeira
          <select className="input mt-1 w-full" name="conta" defaultValue={current?.conta_financeira_id ?? ""}>
            <option value="">Selecione a conta</option>
            {accounts.filter(account => account.ativo || account.id === current?.conta_financeira_id).map(account => (
              <option key={account.id} value={account.id}>{account.nome}{account.ativo ? "" : " (inativa)"}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">Taxa de crédito de 7 a 12 parcelas (%)
          <input className="input mt-1 w-full" name="taxa_credito_7_a_12" type="number" min="0" max="100"
            step="0.0001" defaultValue={current?.taxa_credito_7_a_12 ?? ""} />
        </label>
        {fields.map(([name, label]) => <label className="text-sm font-semibold" key={name}>{label}
          <input className="input mt-1 w-full" name={name} type="number" min="0" max="99.9999"
            step="0.0001" defaultValue={current?.[name] ?? 0} required />
        </label>)}
        <label className="text-sm font-semibold">Prazo de recebimento à vista ou antecipado (dias corridos)
          <input className="input mt-1 w-full" name="prazo_recebimento_dias" type="number" min="0" max="3650"
            step="1" defaultValue={current ? current.prazo_recebimento_dias ?? "" : 1} required />
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input name="ativo" type="checkbox" defaultChecked={current?.ativo ?? !!activeAccounts.length} /> Ativa
        </label>
        {!activeAccounts.length && <p className="text-sm">Cadastre uma conta em{" "}
          <Link href="/financeiro/conciliacao" className="font-semibold text-[#087f6a]">Conciliação Bancária</Link>.
        </p>}
        <div className="flex gap-2 md:col-span-2">
          <button className="btn btn-primary" disabled={busy}>
            Salvar
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => setEditing(undefined)}>Cancelar</button>
        </div>
      </form>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {acquirers.length ? <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50"><tr>
            <th className="p-3">Adquirente</th><th className="p-3">Conta</th>
            <th className="p-3">Débito</th><th className="p-3">Crédito à vista</th>
            <th className="p-3">Parcelado</th><th className="p-3">Prazo</th>{podeEditar && <th className="p-3">Ação</th>}
          </tr></thead>
          <tbody>{acquirers.map(acquirer => <tr key={acquirer.id} className="border-t">
            <td className="p-3">{acquirer.nome}<span className="block text-xs text-slate-500">{acquirer.ativo ? "Ativa" : "Inativa"}</span></td>
            <td className="p-3">{accounts.find(account => account.id === acquirer.conta_financeira_id)?.nome ?? "Sem conta"}</td>
            {fields.map(([name]) => <td className="p-3 whitespace-nowrap" key={name}>{percentage.format(acquirer[name])}%</td>)}
            <td className="p-3 whitespace-nowrap">{acquirer.prazo_recebimento_dias === null ? "Prazo pendente" : `D+${acquirer.prazo_recebimento_dias}`}</td>
            {podeEditar && <td className="p-3"><button className="btn btn-compact" disabled={busy} onClick={() => openForm(acquirer)}>Editar</button></td>}
          </tr>)}</tbody>
        </table>
      </div> : <p className="text-sm text-slate-500">Nenhuma adquirente cadastrada.</p>}
    </section>
  );
}
