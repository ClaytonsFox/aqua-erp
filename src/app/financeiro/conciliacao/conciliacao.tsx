"use client";

import { useEffect, useState, type FormEvent } from "react";
import { parseBankFile, type Instituicao, type TransacaoNormalizada } from "@/lib/bankParser";
import { createClient } from "@/lib/supabase/client";
import { Repasses } from "./repasses";

type Account = { id: string; nome: string; banco: string | null };
type Movement = {
  id: string;
  data_movimento: string;
  descricao: string;
  valor: number;
  conciliado: boolean;
  financeiro_id: string | null;
  financeiro: { descricao: string } | null;
  extratos_importados: { nome_arquivo: string } | null;
};
type Title = { id: string; descricao: string; status: string; data_referencia: string; valor_referencia: number };

const pageSize = 25;
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const input = "input mt-1 w-full";
const action = "btn btn-primary";
const secondary = "btn";
const card = "rounded-2xl bg-white p-5 shadow-sm";

function dateLabel(date: string) {
  return date.split("-").reverse().join("/");
}

function signedValue(line: TransacaoNormalizada) {
  return line.tipo === "SAIDA" ? -line.valor : line.valor;
}

export function Conciliacao({ initialAccounts, abrirRepasses }: { initialAccounts: Account[]; abrirRepasses:boolean }) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [account, setAccount] = useState(initialAccounts[0]?.id ?? "");
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [aba, setAba] = useState<"extrato"|"repasses">(abrirRepasses ? "repasses" : "extrato");

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nome = String(form.get("nome")).trim();
    if (!nome) {
      setError("Informe o nome da conta.");
      return;
    }
    const initialBalance = Number(form.get("saldo_inicial"));
    setError("");
    setSaving(true);
    try {
      const { data, error } = await createClient().from("contas_financeiras")
        .insert({
          nome,
          banco: String(form.get("banco")).trim() || null,
          tipo: form.get("tipo"),
          saldo_inicial: initialBalance,
          saldo_atual: initialBalance,
        })
        .select("id,nome,banco").single();
      if (error) throw error;
      setAccounts(current => [...current, data]);
      setAccount(data.id);
      setCreating(false);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <nav className="flex gap-2" aria-label="Conciliação bancária">
        <button className={secondary} aria-pressed={aba==="extrato"} onClick={()=>{setAba("extrato");if(!account)setAccount(accounts[0]?.id ?? "");}}>Extrato bancário</button>
        <button className={secondary} aria-pressed={aba==="repasses"} onClick={()=>setAba("repasses")}>Repasses de cartão</button>
      </nav>
      <section className={card}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-48 flex-1 text-sm font-semibold">
            Conta financeira
            <select className={input} value={account} disabled={saving} onChange={e => setAccount(e.target.value)}>
              {aba==="repasses" && <option value="">Todas as contas</option>}
              {!accounts.length && <option value="">Nenhuma conta cadastrada</option>}
              {accounts.map(item => <option key={item.id} value={item.id}>
                {item.nome}{item.banco ? ` — ${item.banco}` : ""}
              </option>)}
            </select>
          </label>
          <button className={secondary} disabled={saving} onClick={() => setCreating(value => !value)}>
            {creating ? "Cancelar" : "Nova conta"}
          </button>
        </div>
        {creating && <form className="mt-4 grid items-end gap-3 md:grid-cols-3" onSubmit={createAccount}>
          <label className="text-sm font-semibold">Nome<input className={input} name="nome" required /></label>
          <label className="text-sm font-semibold">Banco<input className={input} name="banco" /></label>
          <label className="text-sm font-semibold">Tipo<select className={input} name="tipo">
            <option value="conta_corrente">Conta corrente</option>
            <option value="poupanca">Poupança</option>
            <option value="caixa_fisico">Caixa físico</option>
          </select></label>
          <label className="text-sm font-semibold">Saldo inicial<input className={input}
            name="saldo_inicial" type="number" step="0.01" defaultValue="0" required /></label>
          <button className={action} disabled={saving}>Salvar conta</button>
        </form>}
        {error && <p className="mt-3 text-red-700" role="alert">{error}</p>}
      </section>
      {aba==="repasses" ? <Repasses key={account} conta={account} /> : account && <Statement key={account} account={account} />}
    </div>
  );
}

function errorMessage(failure: unknown) {
  if (failure && typeof failure === "object" && "message" in failure) return String(failure.message);
  return "Não foi possível concluir a operação.";
}

function Statement({ account }: { account: string }) {
  const [preview, setPreview] = useState<{ name: string; lines: TransacaoNormalizada[] }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState(true);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; rows: Movement[]; more: boolean; balance?: number; error?: string }>();
  const [selection, setSelection] = useState<{ movement: Movement; titles: Title[] }>();
  const [undo, setUndo] = useState<Movement>();
  const key = `${page}/${pending}/${revision}`;
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        let query = createClient().from("extratos_linhas")
          .select("id,data_movimento,descricao,valor,conciliado,financeiro_id,financeiro(descricao),extratos_importados(nome_arquivo)")
          .eq("conta_financeira_id", account);
        if (pending) query = query.eq("conciliado", false);
        const [{ data, error }, financialAccount] = await Promise.all([
          query.order("data_movimento", { ascending: false }).order("id")
            .range(page * pageSize, (page + 1) * pageSize).overrideTypes<Movement[], { merge: false }>(),
          createClient().from("contas_financeiras").select("saldo_atual").eq("id", account).single(),
        ]);
        if (error) throw error;
        if (financialAccount.error) throw financialAccount.error;
        if (active) setResult({
          key, rows: data.slice(0, pageSize), more: data.length > pageSize,
          balance: financialAccount.data.saldo_atual,
        });
      } catch (failure) {
        if (active) setResult({ key, rows: [], more: false, error: errorMessage(failure) });
      }
    }
    void load();
    return () => { active = false; };
  }, [account, key, page, pending]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("extrato");
    const institution = form.get("instituicao") as Instituicao;
    setPreview(undefined);
    void run(async () => {
      if (!(file instanceof File) || !file.size) throw new Error("Selecione um arquivo OFX ou CSV.");
      const lines = await parseBankFile(file, institution);
      if (!lines.length) throw new Error("O arquivo não contém movimentos reconhecidos.");
      setPreview({ name: file.name, lines });
    });
  }

  function importStatement() {
    if (!preview) return;
    void run(async () => {
      const { data, error } = await createClient().rpc("importar_extrato", {
        p_conta: account,
        p_arquivo: preview.name,
        p_tipo: preview.lines[0].origem.toLowerCase(),
        p_linhas: preview.lines.map(line => ({
          identificador: line.idTransacaoBanco,
          data: line.data,
          descricao: line.descricao,
          valor: signedValue(line),
        })),
      });
      if (error) throw error;
      setNotice(`Movimentos importados: ${data}. Duplicados ignorados: ${preview.lines.length - Number(data)}.`);
      setPreview(undefined);
      setPage(0);
      setRevision(value => value + 1);
    });
  }

  function findTitles(movement: Movement) {
    setSelection(undefined);
    void run(async () => {
      const { data, error } = await createClient().rpc("titulos_para_conciliar", { p_linha: movement.id });
      if (error) throw error;
      setSelection({ movement, titles: data ?? [] });
    });
  }

  function reconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection) return;
    const title = new FormData(event.currentTarget).get("titulo");
    void run(async () => {
      const { error } = await createClient().rpc("conciliar_extrato", {
        p_linha: selection.movement.id,
        p_titulo: title,
      });
      if (error) throw error;
      finishReconciliation("Movimento conciliado.");
    });
  }

  function finishReconciliation(message: string) {
    setSelection(undefined);
    setNotice(message);
    setPage(0);
    setRevision(value => value + 1);
  }

  function reconcileAutomatically(movement: Movement) {
    void run(async () => {
      const { data, error } = await createClient().rpc("conciliar_extrato_automatico", { p_linha: movement.id });
      if (error) throw error;
      if (data) {
        finishReconciliation("Movimento conciliado automaticamente.");
        return;
      }
      setNotice("Sem correspondência exata e única. Confira os títulos ou crie um lançamento.");
    });
  }

  function createTitle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection) return;
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const { error } = await createClient().rpc("lancar_movimento_extrato", {
        p_linha: selection.movement.id,
        p_categoria: form.get("categoria"),
        p_descricao: form.get("descricao"),
      });
      if (error) throw error;
      finishReconciliation("Lançamento criado e conciliado.");
    });
  }

  function undoReconciliation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!undo?.financeiro_id) return;
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const { error } = await createClient().rpc("desfazer_conciliacao", {
        p_linha: undo.id, p_titulo: undo.financeiro_id, p_motivo: form.get("motivo"),
      });
      if (error) throw error;
      setUndo(undefined);
      finishReconciliation("Vínculo desfeito. A baixa continua no Financeiro.");
    });
  }

  return (
    <>
      <section className={card}>
        <h2 className="mb-3 text-lg font-bold">Importar extrato</h2>
        <form onSubmit={prepare} className="grid items-end gap-3 lg:grid-cols-[1fr_2fr_auto]"
          onChange={() => setPreview(undefined)}>
          <label className="text-sm font-semibold">Instituição<select name="instituicao" className={input} disabled={busy}>
            <option value="BB_PJ">Banco do Brasil PJ</option>
            <option value="BB_PF">Banco do Brasil PF</option>
            <option value="STONE">Stone</option>
          </select></label>
          <label className="text-sm font-semibold">Arquivo OFX ou CSV
            <input name="extrato" type="file" accept=".ofx,.csv" className={input} required disabled={busy} />
          </label>
          <button className={secondary} disabled={busy}>Pré-visualizar</button>
        </form>
        {preview && <div className="mt-4 rounded-xl bg-slate-50 p-4">
          <p className="font-semibold">{preview.name} · {preview.lines.length} movimentos</p>
          <ul className="my-3 space-y-1 text-sm">
            {preview.lines.slice(0, 5).map((line, index) => <li key={index}>
              {dateLabel(line.data)} · {line.descricao || "Sem descrição"} · {money.format(signedValue(line))}
            </li>)}
          </ul>
          {preview.lines.length > 5 && <p className="mb-3 text-sm">Prévia dos 5 primeiros movimentos.</p>}
          <button className={action} disabled={busy} onClick={importStatement}>Confirmar importação</button>
        </div>}
      </section>
      {error && <p className="rounded-xl bg-red-50 p-3 text-red-700" role="alert">{error}</p>}
      {notice && <p className="rounded-xl bg-emerald-50 p-3" role="status">{notice}</p>}
      {undo && <section className={card} key={undo.id}>
        <h2 className="text-lg font-bold">Desfazer conciliação</h2>
        <p className="my-2 text-sm">{undo.descricao} · {money.format(undo.valor)}</p>
        <p className="mb-3 text-sm text-slate-600">O movimento volta a ficar pendente e a baixa continua registrada no Financeiro.</p>
        <form className="space-y-3" onSubmit={undoReconciliation}>
          <label className="block text-sm font-semibold">Motivo
            <textarea name="motivo" className={input} maxLength={500} required disabled={busy} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className={action} disabled={busy}>Confirmar desvinculação</button>
            <button type="button" className={secondary} disabled={busy} onClick={() => setUndo(undefined)}>Cancelar</button>
          </div>
        </form>
      </section>}
      {selection && <section className={card} key={selection.movement.id}>
        <h2 className="text-lg font-bold">Vincular título</h2>
        <p className="my-2 text-sm">{selection.movement.descricao} · {money.format(selection.movement.valor)}</p>
        {selection.titles.length ? <form className="space-y-3" onSubmit={reconcile}>
          <label className="block text-sm font-semibold">Título financeiro
            <select className={input} name="titulo" required defaultValue="" disabled={busy}>
              <option value="" disabled>Selecione o título</option>
              {selection.titles.map(title => <option key={title.id} value={title.id}>
                {title.descricao} · {dateLabel(title.data_referencia)} · {money.format(title.valor_referencia)}
                {" "}({title.status === "quitado" ? "já pago" : "será baixado"})
              </option>)}
            </select>
          </label>
          <button className={action} disabled={busy}>Confirmar conciliação</button>
        </form> : <p className="my-3 text-sm">Nenhum título compatível na janela de 3 dias e com diferença de até R$ 0,01.</p>}
        <details className="mt-4 border-t pt-3">
          <summary className="cursor-pointer text-sm font-semibold">Criar lançamento</summary>
          <form className="mt-3 grid items-end gap-3 lg:grid-cols-[2fr_1fr_auto]" onSubmit={createTitle}>
            <label className="text-sm font-semibold">Descrição
              <input name="descricao" className={input} required disabled={busy} defaultValue={selection.movement.descricao} />
            </label>
            <label className="text-sm font-semibold">Categoria
              <select name="categoria" className={input} disabled={busy}>
                <option>Outros</option>
                {selection.movement.valor < 0 && <><option>Tarifa bancária</option><option>IOF</option></>}
              </select>
            </label>
            <button className={action} disabled={busy}>Criar e conciliar</button>
          </form>
        </details>
        <button className={`${secondary} mt-3`} disabled={busy} onClick={() => setSelection(undefined)}>Fechar</button>
      </section>}
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Movimentos importados</h2>
            {current?.balance !== undefined && <p className="text-sm text-slate-600">
              Saldo conciliado <strong>{money.format(current.balance)}</strong>
            </p>}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pending} onChange={event => {
              setPending(event.target.checked);
              setPage(0);
            }} />
            Somente pendentes
          </label>
        </div>
        {!current && <p role="status">Carregando movimentos…</p>}
        {current?.error && <p role="alert" className="text-red-700">{current.error}</p>}
        {current && !current.error && !current.rows.length && <p className="text-slate-500">Nenhum movimento encontrado.</p>}
        {!!current?.rows.length && <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50"><tr>
              <th className="p-3">Data</th><th className="p-3">Descrição</th>
              <th className="p-3 text-right">Valor</th><th className="p-3">Conciliação</th>
            </tr></thead>
            <tbody>{current.rows.map(row => <tr key={row.id} className="border-t">
              <td className="p-3">{dateLabel(row.data_movimento)}</td>
              <td className="p-3">{row.descricao || "Sem descrição"}
                <p className="text-xs text-slate-500">{row.extratos_importados?.nome_arquivo}</p>
              </td>
              <td className="whitespace-nowrap p-3 text-right">{money.format(row.valor)}</td>
              <td className="p-3">{row.conciliado
                ? <div className="flex flex-wrap items-center gap-2">
                    <span>Conciliado{row.financeiro ? ` · ${row.financeiro.descricao}` : ""}</span>
                    {row.financeiro_id && <button className={secondary} disabled={busy} onClick={() => {
                      setSelection(undefined);
                      setUndo(row);
                    }}>Desfazer conciliação</button>}
                  </div>
                : <div className="flex flex-wrap gap-2">
                    <button className={secondary} disabled={busy} onClick={() => reconcileAutomatically(row)}>Conciliar automaticamente</button>
                    <button className={secondary} disabled={busy} onClick={() => findTitles(row)}>Conferir ou lançar</button>
                  </div>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>}
        {(page > 0 || current?.more) && <div className="mt-4 flex gap-2">
          <button className={secondary} disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
          <button className={secondary} disabled={!current?.more} onClick={() => setPage(page + 1)}>Próxima</button>
        </div>}
      </section>
    </>
  );
}
