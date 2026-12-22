"use client";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type Linha = Record<string, string | null> & { id: string };
const campo = "input min-w-0 w-full";
function diagnostico(v: Linha[], dia: string) {
  const atuais = v.filter((x) => x.inicio && x.inicio <= dia && (!x.fim || x.fim >= dia));
  const r = atuais.find((x) => x.estado === "pendente") ?? atuais[0];
  if (!r) return { estado: v.length ? "Fora da vigência" : "Sem cadastro", r };
  if (atuais.length > 1) return { estado: "Períodos sobrepostos", r };
  const faltas = ["grupo_id", "ncm", "origem", "fonte", "justificativa"]
    .filter((k) => !r[k]?.trim())
    .map((k) => (k === "grupo_id" ? "grupo" : k));
  if (faltas.length) return { estado: "Incompleto", r, detalhe: faltas.join(", ") };
  return { estado: r.estado === "validado" ? "Validado" : "A revisar", r };
}

export function Grupos({
  produtos,
  grupos,
  versoes,
  dia,
  atualizar,
  revisar,
}: {
  produtos: Linha[];
  grupos: Linha[];
  versoes: Linha[];
  dia: string;
  atualizar: () => void;
  revisar: (id: string, v?: Linha) => void;
}) {
  const [erro, avisar] = useState("");
  const [ocupado, bloquear] = useState(false);
  const [filtro, filtrar] = useState("");
  const [busca, buscar] = useState("");
  const [selecao, selecionar] = useState<string[]>([]);
  const [edicao, editar] = useState("");
  const [g, grupo] = useState("");
  const porProduto = new Map<string, Linha[]>();
  for (const v of versoes)
    if (v.produto_id) {
      const lista = porProduto.get(v.produto_id) ?? [];
      lista.push(v);
      porProduto.set(v.produto_id, lista);
    }
  const nome = (id: string | null) => grupos.find((x) => x.id === id)?.nome ?? "";
  const caminho = (x: Linha) => (x.pai_id ? nome(x.pai_id) + " / " : "") + x.nome;
  const linhas = produtos.map((p) => ({ p, ...diagnostico(porProduto.get(p.id) ?? [], dia) }));
  const visiveis = linhas.filter(
    ({ p, estado, r }) =>
      (!filtro || estado === filtro) &&
      (!g || r?.grupo_id === g || grupos.some((x) => x.id === r?.grupo_id && x.pai_id === g)) &&
      [p.codigo, p.nome].join(" ").toLowerCase().includes(busca.toLowerCase()),
  );
  const removidos = versoes.filter((v) => !produtos.some((p) => p.id === v.produto_id));
  async function salvar(e: FormEvent<HTMLFormElement>, lote: boolean) {
    e.preventDefault();
    if (ocupado) return;
    const f = new FormData(e.currentTarget);
    const valor = (k: string) => String(f.get(k) ?? "").trim() || null;
    if (lote && !window.confirm("Criar " + selecao.length + " rascunhos para revisão individual?"))
      return;
    bloquear(true);
    avisar("");
    try {
      const db = createClient();
      const result = lote
        ? await db.rpc("rascunhos_fiscais", {
            p_produtos: selecao,
            p_grupo: valor("grupo"),
            p_inicio: valor("inicio"),
            p_fim: valor("fim"),
            p_ncm: valor("ncm"),
            p_origem: valor("origem"),
            p_cest: valor("cest"),
            p_fonte: valor("fonte"),
            p_justificativa: valor("motivo"),
          })
        : edicao
          ? await db
              .from("fiscal_grupos")
              .update({ nome: valor("nome") })
              .eq("id", edicao)
              .select("id")
              .single()
          : await db.from("fiscal_grupos").insert({ nome: valor("nome"), pai_id: valor("pai") });
      if (result.error)
        return avisar(
          result.error.code === "23505"
            ? "Nome já usado neste grupo."
            : result.error.code === "23514"
              ? "Confira os formatos e a justificativa."
              : result.error.message,
        );
      atualizar();
    } catch {
      avisar("Falha de conexão. Confira os registros antes de repetir.");
    } finally {
      bloquear(false);
    }
  }
  const opcoes = grupos.map((x) => (
    <option key={x.id} value={x.id}>
      {caminho(x)}
    </option>
  ));
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <h3 className="font-bold">Classificação e grupos fiscais</h3>
      <p className="mt-1 text-slate-600">
        Situação em {dia || "data não informada"}. Use a data de referência abaixo. Clique em um
        indicador para filtrar.
      </p>
      <div className="my-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[
          "",
          "Sem cadastro",
          "Incompleto",
          "A revisar",
          "Períodos sobrepostos",
          "Fora da vigência",
          "Validado",
        ].map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={filtro === s}
            className={
              "rounded-lg border p-3 text-left " +
              (filtro === s ? "border-blue-600 bg-blue-50 text-blue-900" : "border-slate-200")
            }
            onClick={() => filtrar(s)}
          >
            {s || "Todos os produtos"}
            <strong className="block text-xl">
              {linhas.filter((x) => !s || x.estado === s).length}
            </strong>
          </button>
        ))}
      </div>
      {removidos.length > 0 && (
        <p>Versões históricas sem produto ativo no cadastro · {removidos.length}</p>
      )}
      <fieldset disabled={ocupado} className="min-w-0 space-y-3">
        <details className="rounded-lg bg-slate-50 p-3">
          <summary className="cursor-pointer font-semibold text-blue-800">
            Configurar grupos e subgrupos
          </summary>
          <form className="mt-3 grid gap-2 md:grid-cols-2" onSubmit={(e) => salvar(e, false)}>
            <select
              className={campo}
              aria-label="Grupo para editar"
              value={edicao}
              onChange={(e) => editar(e.target.value)}
            >
              <option value="">Criar grupo ou subgrupo</option>
              {opcoes}
            </select>
            {!edicao && (
              <select className={campo} aria-label="Grupo principal" name="pai">
                <option value="">Sem pai · grupo principal</option>
                {grupos
                  .filter((x) => !x.pai_id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.nome}
                    </option>
                  ))}
              </select>
            )}
            <input
              className={campo}
              key={edicao}
              name="nome"
              defaultValue={nome(edicao)}
              maxLength={100}
              placeholder="Nome do grupo"
              aria-label="Nome do grupo"
              required
            />
            <button className="btn">Salvar grupo</button>
          </form>
        </details>
        <div className="grid gap-2 md:grid-cols-2">
          <input
            className={campo}
            aria-label="Filtrar produtos do painel"
            placeholder="Código ou produto"
            value={busca}
            onChange={(e) => buscar(e.target.value)}
          />
          <select
            className={campo}
            aria-label="Filtrar grupo fiscal"
            value={g}
            onChange={(e) => grupo(e.target.value)}
          >
            <option value="">Todos os grupos</option>
            {opcoes}
          </select>
        </div>
        <div className="max-h-72 overflow-auto">
          {visiveis.map(({ p, r, estado, detalhe }) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-2">
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  checked={selecao.includes(p.id)}
                  onChange={(e) =>
                    selecionar(
                      e.target.checked ? [...selecao, p.id] : selecao.filter((id) => id !== p.id),
                    )
                  }
                />
                <span>
                  {p.codigo} · {p.nome}
                  <small className="block">
                    {r?.grupo_id && nome(r.grupo_id)} {estado} {detalhe}
                  </small>
                </span>
              </label>
              <button type="button" className="btn" onClick={() => revisar(p.id, r)}>
                {r ? "Conferir versão" : "Preparar cadastro"}
              </button>
            </div>
          ))}
          {!visiveis.length && <p>Nenhum produto neste filtro.</p>}
        </div>
        <details>
          <summary className="cursor-pointer font-semibold text-blue-800">
            Preparar rascunhos em lote · {selecao.length} selecionados
          </summary>
          <p className="my-2">
            A seleção inclui linhas ocultas pelo filtro. Confira os nomes. Preencha o GTIN
            individualmente, quando aplicável.
          </p>
          <p>
            {produtos
              .filter((p) => selecao.includes(p.id))
              .map((p) => p.nome)
              .join(", ")}
          </p>
          <button type="button" className="btn" onClick={() => selecionar([])}>
            Limpar seleção
          </button>
          <form className="mt-2 grid gap-3 md:grid-cols-2" onSubmit={(e) => salvar(e, true)}>
            <label>
              Grupo de destino
              <select className={campo} name="grupo" required>
                <option value="">Selecione</option>
                {opcoes}
              </select>
            </label>
            <label>
              Início do lote
              <input className={campo} type="date" name="inicio" required defaultValue={dia} />
            </label>
            <label>
              Fim do lote
              <input className={campo} type="date" name="fim" />
            </label>
            {["ncm", "origem", "cest", "fonte", "motivo"].map((k) => (
              <label key={k}>
                {k === "motivo" ? "Justificativa" : k.toUpperCase()} do lote
                <input className={campo} name={k} />
              </label>
            ))}
            <button disabled={!selecao.length} className="btn">
              Criar rascunhos
            </button>
          </form>
        </details>
      </fieldset>
      {erro && (
        <p role="alert" className="mt-2 text-red-800">
          {erro}
        </p>
      )}
    </section>
  );
}
