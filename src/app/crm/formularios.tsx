import type { FormEvent, ReactNode } from "react";

export type Dados = Record<string, FormDataEntryValue>;
export const texto = (dados: Dados, chave: string) => String(dados[chave] ?? "").trim();
export const opcional = (dados: Dados, chave: string) => texto(dados, chave) || null;
export const numero = (dados: Dados, chave: string) => {
  const valor = texto(dados, chave);
  return valor ? Number(valor) : null;
};

export const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const dia = (data: string) => data.split("-").reverse().join("/");
export const painel = "space-y-4 rounded-2xl border border-slate-200 bg-white p-5";

export function Campo({ nome, rotulo, tipo = "text", obrigatorio = false, valor, passo, minimo, maximo }: {
  nome: string; rotulo: string; tipo?: string; obrigatorio?: boolean; valor?: string | number | null;
  passo?: string; minimo?: string; maximo?: string;
}) {
  return <label className="block text-sm font-medium">{rotulo}
    <input name={nome} type={tipo} required={obrigatorio} defaultValue={valor ?? ""}
      step={passo} min={minimo} max={maximo} className="input mt-1" />
  </label>;
}

export function Selecao({ nome, rotulo, children, valor, obrigatorio = true }: {
  nome: string; rotulo: string; children: ReactNode; valor?: string; obrigatorio?: boolean;
}) {
  return <label className="block text-sm font-medium">{rotulo}
    <select name={nome} defaultValue={valor ?? ""} required={obrigatorio} className="input mt-1">
      <option value="">Selecione</option>{children}
    </select>
  </label>;
}

export function Formulario({ titulo, onSubmit, ocupado, children, acao = "Salvar" }: {
  titulo: string; onSubmit: (dados: Dados) => Promise<boolean>; ocupado: boolean; children: ReactNode; acao?: string;
}) {
  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await onSubmit(Object.fromEntries(new FormData(form)))) form.reset();
  }
  return <form className={painel} onSubmit={enviar}>
    <h3 className="font-bold">{titulo}</h3>
    <fieldset className="grid gap-3 sm:grid-cols-2" disabled={ocupado}>{children}</fieldset>
    <button className="btn btn-primary" disabled={ocupado}>{acao}</button>
  </form>;
}

export const opcoes = (valores: Record<string,string>) => Object.entries(valores)
  .map(([valor, nome]) => <option value={valor} key={valor}>{nome}</option>);
