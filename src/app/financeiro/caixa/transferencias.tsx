"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { dataBr, hojeFinanceiro, reais } from "@/lib/financeiro";

type Account = { id: string; nome: string; ativo: boolean };
type Transfer = {
  id: string; conta_origem_id: string; conta_destino_id: string; data_movimento: string;
  valor: number; descricao: string; data_estorno: string | null; motivo_estorno: string | null;
};

const pageSize = 25;
const quiet = "btn";
const action = "btn btn-primary";
function details(failure: unknown) {
  return failure && typeof failure === "object" && "message" in failure ? String(failure.message) : "Não foi possível concluir a operação.";
}

export function Transferencias({ accounts }: { accounts: Account[] }) {
  const [today] = useState(hojeFinanceiro);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [operation, setOperation] = useState<string>();
  const [reverse, setReverse] = useState<Transfer>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loaded, setLoaded] = useState<{ key: string; rows: Transfer[]; next: boolean; error?: string }>();
  const key = `${page}/${revision}`;
  const current = loaded?.key === key ? loaded : undefined;
  const activeAccounts = accounts.filter(account => account.ativo);
  const accountName = (id: string) => accounts.find(account => account.id === id)?.nome ?? "Conta indisponível";

  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const { data, error } = await createClient().from("transferencias_financeiras")
          .select("id,conta_origem_id,conta_destino_id,data_movimento,valor,descricao,data_estorno,motivo_estorno")
          .order("data_movimento", { ascending: false }).order("id").range(page * pageSize, (page + 1) * pageSize)
          .overrideTypes<Transfer[], { merge: false }>();
        if (error) throw error;
        if (live) setLoaded({ key, rows: data.slice(0, pageSize), next: data.length > pageSize });
      } catch (failure) {
        if (live) setLoaded({ key, rows: [], next: false, error: details(failure) });
      }
    }
    void load();
    return () => { live = false; };
  }, [key, page]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const sb = createClient();
      let message: string;
      if (reverse) {
        const { error } = await sb.rpc("estornar_transferencia_financeira", {
          p_id: reverse.id, p_data: form.get("data"), p_motivo: form.get("motivo"),
        });
        if (error) throw error;
        setReverse(undefined);
        message = "Transferência estornada no caixa.";
      } else {
        if (!operation) throw new Error("Abra um novo registro de transferência.");
        const { error } = await sb.rpc("registrar_transferencia_financeira", {
          p_id: operation, p_origem: form.get("origem"), p_destino: form.get("destino"),
          p_data: form.get("data"), p_valor: Number(form.get("valor")), p_descricao: form.get("descricao"),
        });
        if (error) throw error;
        setOperation(undefined);
        message = "Transferência registrada no caixa.";
      }
      setNotice(message);
      setPage(0);
      setRevision(value => value + 1);
    } catch (failure) {
      setError(details(failure));
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-4">
    <p className="text-sm text-slate-600">Registre transferências já realizadas pelo banco ou entre caixas da empresa. Elas aparecem no fluxo por conta e não alteram o saldo consolidado.</p>
    <div className="flex flex-wrap gap-2">
      <button className={action} disabled={busy || activeAccounts.length < 2} onClick={() => {
        setReverse(undefined); setOperation(crypto.randomUUID()); setError(""); setNotice("");
      }}>Registrar transferência</button>
      <Link href="/financeiro/relatorios" className={quiet}>Fluxo de caixa</Link>
    </div>
    {activeAccounts.length < 2 && <p className="text-sm">Cadastre duas contas ativas na <Link href="/financeiro/conciliacao" className="font-semibold underline">Conciliação Bancária</Link>.</p>}

    {(operation || reverse) && <form key={reverse?.id ?? operation} onSubmit={submit} className="rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="mb-3 font-bold">{reverse ? "Estornar transferência" : "Registrar transferência realizada"}</h2>
      {reverse && <p className="mb-3 text-sm">{accountName(reverse.conta_origem_id)} → {accountName(reverse.conta_destino_id)} · {reais(reverse.valor)}</p>}
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        {!reverse && <>
          <label className="text-sm font-semibold">Conta de origem
            <select className="input mt-1" name="origem" required defaultValue="">
              <option value="">Selecione</option>{activeAccounts.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Conta de destino
            <select className="input mt-1" name="destino" required defaultValue="">
              <option value="">Selecione</option>{activeAccounts.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Valor
            <input className="input mt-1" type="number" name="valor" step="0.01" min="0.01" required />
          </label>
        </>}
        <label className="text-sm font-semibold">{reverse ? "Data do estorno" : "Data da transferência"}
          <input className="input mt-1" type="date" name="data" defaultValue={today} min={reverse?.data_movimento} max={today} required />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">{reverse ? "Motivo do estorno" : "Descrição"}
          <textarea className="input mt-1" name={reverse ? "motivo" : "descricao"} maxLength={500} required />
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <button className={action}>{busy ? "Salvando…" : reverse ? "Confirmar estorno" : "Confirmar registro"}</button>
          <button type="button" className={quiet} onClick={() => { setReverse(undefined); setOperation(undefined); setError(""); }}>Cancelar</button>
        </div>
      </fieldset>
    </form>}
    {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
    {notice && <p className="rounded-xl bg-emerald-50 p-3 text-sm" role="status">{notice}</p>}
    <section className="overflow-x-auto rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="mb-3 font-bold">Histórico de transferências</h2>
      {!current && <p role="status">Carregando…</p>}
      {current?.error && <p role="alert" className="text-red-700">{current.error}</p>}
      {current && !current.error && !current.rows.length && <p className="text-sm text-slate-600">Nenhuma transferência registrada.</p>}
      {!!current?.rows.length && <table className="w-full min-w-[650px] text-left text-sm">
        <thead className="bg-slate-50"><tr>{["Data", "Descrição", "Origem", "Destino", "Valor", "Situação"].map(label => <th key={label} className="p-3" scope="col">{label}</th>)}</tr></thead>
        <tbody>{current.rows.map(item => <tr key={item.id} className="border-t">
          <td className="p-3">{dataBr(item.data_movimento)}</td><td className="p-3">{item.descricao}</td>
          <td className="p-3">{accountName(item.conta_origem_id)}</td><td className="p-3">{accountName(item.conta_destino_id)}</td>
          <td className="whitespace-nowrap p-3">{reais(item.valor)}</td>
          <td className="p-3">{item.data_estorno ? <span className="text-red-800">
            Estornada em {dataBr(item.data_estorno)} · {item.motivo_estorno}
          </span> : <button className={quiet} disabled={busy} onClick={() => {
            setOperation(undefined); setReverse(item); setNotice(""); setError("");
          }}>Estornar</button>}</td>
        </tr>)}</tbody>
      </table>}
      {(page > 0 || current?.next) && <div className="mt-4 flex gap-2">
        <button className={quiet} disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <button className={quiet} disabled={!current?.next} onClick={() => setPage(page + 1)}>Próxima</button>
      </div>}
    </section>
  </div>;
}
