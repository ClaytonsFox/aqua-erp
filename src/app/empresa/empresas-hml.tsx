"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Empresa = {
  id: string;
  codigo: string;
  nome: string;
  configuracoes_empresa: {
    validade_orcamento_dias: number;
    alerta_vencimento_dias: number;
  } | null;
};

export function EmpresasHml({ empresas }: { empresas: Empresa[] }) {
  const [lista, atualizar] = useState(empresas);
  const [id, selecionar] = useState(empresas[0]?.id);
  const [salvando, aguardar] = useState(false);
  const [mensagem, avisar] = useState("");
  const empresa = lista.find(item => item.id === id);
  const config = empresa?.configuracoes_empresa;
  const campo = "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2";

  async function salvar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dados = new FormData(event.currentTarget);
    aguardar(true);
    avisar("");
    try {
      const { data, error } = await createClient().from("configuracoes_empresa").update({
        validade_orcamento_dias: Number(dados.get("validade")),
        alerta_vencimento_dias: Number(dados.get("alerta")),
      }).eq("empresa_id", id).select("validade_orcamento_dias,alerta_vencimento_dias").single();
      if (error) throw error;
      atualizar(lista.map(item => item.id === id ? { ...item, configuracoes_empresa: data } : item));
      avisar("Parâmetros salvos para " + empresa?.codigo + ".");
    } catch {
      avisar("Não foi possível confirmar a gravação. Recarregue a página e confira o vínculo.");
    } finally {
      aguardar(false);
    }
  }

  return <section className="my-6 rounded-xl border border-teal-200 bg-teal-50 p-5 text-sm">
    <h2 className="text-lg font-bold">Parâmetros por empresa · Homologação</h2>
    <p className="mb-4">A seleção vale apenas para este teste. Os módulos operacionais continuam usando o cadastro original.</p>
    <label>Empresa selecionada para testes
      <select disabled={salvando} className={campo} value={id} onChange={event => {
        selecionar(event.target.value);
        avisar("");
      }}>
        {lista.map(item => <option key={item.id} value={item.id}>{item.codigo} · {item.nome}</option>)}
      </select>
    </label>
    {config ? <form key={id} onSubmit={salvar} onChange={() => avisar("")}>
      <fieldset disabled={salvando} className="mt-4 flex flex-wrap items-end gap-4">
        <label>Validade do orçamento (dias)
          <input name="validade" className={campo} type="number" required min={1} max={365} defaultValue={config.validade_orcamento_dias} />
        </label>
        <label>Alerta antes do vencimento (dias)
          <input name="alerta" className={campo} type="number" required min={0} max={90} defaultValue={config.alerta_vencimento_dias} />
        </label>
        <button className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white">{salvando ? "Salvando…" : "Salvar parâmetros de " + empresa?.codigo}</button>
      </fieldset>
      <p role="status">{mensagem}</p>
    </form> : <p role="alert">Parâmetros indisponíveis para este vínculo.</p>}
  </section>;
}
