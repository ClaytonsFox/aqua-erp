import type { FaixaPreco } from "@/lib/precos-progressivos";

const percentual = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export function EditorFaixasPreco({ faixas, custo, unidade, onChange }: {
  faixas: FaixaPreco[];
  custo: number;
  unidade: string;
  onChange: (faixas: FaixaPreco[]) => void;
}) {
  function editar(id: string, campos: Partial<FaixaPreco>) {
    onChange(faixas.map(faixa => faixa.id === id ? { ...faixa, ...campos } : faixa));
  }

  return (
    <fieldset className="mt-6 space-y-3 border-t border-slate-200 pt-4">
      <legend className="text-base font-bold">Tabela de Preços Progressivos / Atacado</legend>
      <p className="text-sm text-slate-600">
        Quantidades em {unidade}. Os limites são inclusivos e o máximo em branco deixa a faixa sem limite.
        Fora das faixas ativas, aplica-se o preço padrão.
      </p>
      {faixas.map((faixa, indice) => {
        const margem = faixa.preco_unitario > 0 ? (faixa.preco_unitario - custo) / faixa.preco_unitario : null;
        return (
          <fieldset key={faixa.id} className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-sm font-semibold">Faixa {indice + 1}</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm">Quantidade mínima
                <input className="input mt-1" required type="number" step="0.001" min="0.001"
                  max="99999999999.999" value={faixa.qtd_minima || ""}
                  onChange={e => editar(faixa.id, { qtd_minima: Number(e.target.value) })} />
              </label>
              <label className="text-sm">Quantidade máxima
                <input className="input mt-1" type="number" step="0.001" min={faixa.qtd_minima || 0.001}
                  max="99999999999.999" value={faixa.qtd_maxima ?? ""}
                  onChange={e => editar(faixa.id, { qtd_maxima: e.target.value === "" ? null : Number(e.target.value) })} />
              </label>
              <label className="text-sm">Preço unitário (R$)
                <input className="input mt-1" required type="number" step="0.01" min="0.01"
                  max="999999999999.99" value={faixa.preco_unitario || ""}
                  onChange={e => editar(faixa.id, { preco_unitario: Number(e.target.value) })} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={faixa.ativo}
                  onChange={e => editar(faixa.id, { ativo: e.target.checked })} /> Ativa
              </label>
              {margem !== null && (
                <p className={margem < 0 ? "font-semibold text-red-700" : "text-slate-600"}>
                  Margem estimada {percentual.format(margem)}{margem < 0 ? " · abaixo do custo" : ""}
                </p>
              )}
              <button className="btn btn-compact ml-auto" type="button"
                onClick={() => onChange(faixas.filter(item => item.id !== faixa.id))}>Remover faixa</button>
            </div>
          </fieldset>
        );
      })}
      <button className="btn btn-compact" type="button" onClick={() => onChange([
        ...faixas, { id: crypto.randomUUID(), qtd_minima: 0, qtd_maxima: null, preco_unitario: 0, ativo: true },
      ])}>Adicionar faixa</button>
    </fieldset>
  );
}
