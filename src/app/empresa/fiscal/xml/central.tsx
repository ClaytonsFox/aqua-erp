"use client";
import { Conciliacao } from "./conciliacao";
import { useEffect, useState } from "react";
import { FileText, UploadCloud, Search, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Evento = {
  evento: string;
  nome: string;
  detalhe?: string;
  autor: string;
  instante: string;
  hash: string;
};
type Registro = {
  id: string;
  nome: string;
  chave: string;
  emitente: string;
  total: string;
  numero: string;
  estado: string;
  hash: string;
};
type Item = {
  item: string;
  nome: string;
  codigo: string;
  unidade: string;
  quantidade: string;
  unitario: string;
  valor: string;
  desconto: string;
  frete: string;
  tributos: { grupo: string; campo: string; valor: string }[] | null;
};
type Detalhe = {
  nome: string;
  autor: string;
  instante: string;
  hash: string;
  integro: boolean;
  conflito: boolean;
  historico: Evento[];
  dados: {
    emitente: string;
    origem: string;
    destinatario: string;
    destino: string;
    numero: string;
    serie: string;
    chave: string;
    emissao: string;
    saida: string;
    total: string;
    desconto: string;
    frete: string;
    estrutura: string;
    consistencia: string;
    autenticidade: string;
    problemas: string[];
    itens: Item[];
  };
};
const botao = "rounded-lg bg-teal-900 px-4 py-2 font-semibold text-white disabled:opacity-40";
const campo = "rounded-lg border border-slate-300 bg-white px-3 py-2 min-w-0";
const caixa = "rounded-2xl border border-slate-200 bg-white p-4";
function dinheiro(x: string) {
  return x == null ? "Não informado" : "R$ " + x.replace(".", ",");
}
function Eventos({ lista }: { lista: Evento[] }) {
  return (
    <details className={caixa}>
      <summary className="cursor-pointer font-bold">Histórico recente · {lista.length}</summary>
      {lista.map((x, i) => (
        <p key={i} className="mt-2 break-all border-t pt-2">
          {x.evento} · {x.nome} · {x.instante} · {x.autor} {x.detalhe}
          <br />
          {x.hash}
        </p>
      ))}
    </details>
  );
}
export function Central() {
  const [lista, L] = useState<Registro[]>([]),
    [total, T] = useState(0),
    [eventos, H] = useState<Evento[]>([]),
    [det, V] = useState<Detalhe>(),
    [erro, E] = useState(""),
    [ocupado, B] = useState(false),
    [log, M] = useState<string[]>([]);
  const [f, F] = useState({ busca: "", estado: "", pg: 0 });
  useEffect(() => {
    let ativo = true;
    async function listar() {
      const { data, error } = await createClient().rpc("central_xml51", {
        p_busca: f.busca,
        p_estado: f.estado,
        p_pagina: f.pg,
      });
      if (!ativo) return;
      if (error) {
        E(error.message);
        L([]);
        T(0);
        H([]);
        return;
      }
      L(data.arquivos);
      T(data.total);
      H(data.eventos);
    }
    listar().catch(() => {
      if (ativo) E("Falha na consulta");
    });
    return () => {
      ativo = false;
    };
  }, [f]);
  async function abrir(id: string) {
    B(true);
    E("");
    V(undefined);
    try {
      const { data, error } = await createClient().rpc("central_xml51", { p_id: id });
      if (error) throw Error(error.message);
      V(data);
    } catch (e) {
      E(e instanceof Error ? e.message : "Consulta indisponível");
    } finally {
      B(false);
    }
  }
  async function importar(arquivos: File[]) {
    M([]);
    E("");
    V(undefined);
    if (!arquivos.length || arquivos.length > 20) {
      E("Escolha de 1 a 20 arquivos.");
      return;
    }
    B(true);
    try {
      for (const arq of arquivos) {
        let mensagem = "";
        try {
          if (!/\.xml$/i.test(arq.name) || !arq.size || arq.size > 1048576)
            throw Error("Use XML de até 1 MiB, não vazio.");
          const bytes = new Uint8Array(await arq.arrayBuffer());
          let texto = "";
          for (let n = 0; n < bytes.length; n += 8192)
            texto += String.fromCharCode(...bytes.subarray(n, n + 8192));
          const { data, error } = await createClient().rpc("importar_xml51", {
            p_nome: arq.name,
            p_base64: btoa(texto),
          });
          if (error) throw Error(error.message);
          mensagem = data.evento + (data.detalhe ? " · " + data.detalhe : "");
        } catch (e) {
          mensagem = e instanceof Error ? e.message : "Falha no envio";
        }
        M((anterior) => [...anterior, arq.name + " · " + mensagem]);
      }
    } finally {
      B(false);
      F({ ...f, pg: 0 });
    }
  }
  const a = det?.dados;
  return (
    <div id="xml-compras" className="my-4 space-y-4 text-sm text-slate-800">
      <header className="rounded-2xl bg-[#063d37] p-6 text-white">
        <p className="mb-2 flex items-center gap-2 text-xs font-bold tracking-widest text-teal-200">
          <FileText size={17} /> XICOTTI / FISCAL
        </p>
        <h1 className="text-2xl font-bold">XML de compras</h1>
        <p className="mt-2">Homologação · NF-e 4.00 · modelo 55 · apenas arquivos fictícios</p>
      </header>
      <p className="rounded-xl bg-amber-50 p-3 text-amber-950">
        A leitura não comprova assinatura ou autorização. Sem lançamentos em estoque ou financeiro.
        Campos não informados permanecem em aberto.
      </p>
      <form
        className={caixa + " flex flex-wrap items-center gap-3"}
        onSubmit={(e) => {
          e.preventDefault();
          const el = e.currentTarget;
          const input = el.elements.namedItem("arquivo") as HTMLInputElement;
          void importar(Array.from(input.files ?? []));
          el.reset();
        }}
      >
        <UploadCloud className="text-teal-800" />
        <label className="min-w-0 flex-1 basis-64 font-semibold">
          Até 20 arquivos de 1 MiB cada
          <input
            className="mt-2 block w-full cursor-pointer font-normal file:mr-2 file:rounded-lg file:bg-teal-50 file:p-2"
            name="arquivo"
            required
            multiple
            type="file"
            accept=".xml"
            disabled={ocupado}
          />
        </label>
        <button className={botao} disabled={ocupado}>
          Importar XML
        </button>
      </form>
      {erro && <p role="alert">{erro}</p>}
      <div role="status">
        {ocupado && "Processando…"}
        {log.map((x, i) => (
          <p key={i} className="break-all">
            {x}
          </p>
        ))}
      </div>
      {det && a ? (
        <section className={caixa + " space-y-3 break-words"}>
          <button className="font-bold text-teal-800" onClick={() => V(undefined)}>
            ← Voltar à central
          </button>
          <h2 className="text-xl font-semibold">
            NF-e {a.numero ?? "sem número"} · série {a.serie ?? "—"}
          </h2>
          {det.conflito && (
            <p className="rounded-lg bg-rose-50 p-3 font-bold text-rose-900">
              Bloqueada para revisão · mesma chave com arquivos diferentes
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <p>
              Emitente
              <br />
              <b>{a.emitente ?? "—"}</b> · {a.origem}
            </p>
            <p>
              Destinatário
              <br />
              <b>{a.destinatario ?? "—"}</b> · {a.destino}
            </p>
          </div>
          <p className="break-all">
            Chave · {a.chave ?? "Não informada"}
            <br />
            Emissão · {a.emissao ?? "—"} · Saída ou entrada · {a.saida ?? "—"}
          </p>
          <p>
            Total · {dinheiro(a.total)} / Frete · {dinheiro(a.frete)} / Desconto · {dinheiro(a.desconto)}
          </p>
          <div className="rounded-lg bg-slate-50 p-3">
            {a.estrutura} · {a.consistencia}
            <br />
            Autenticidade fiscal · {a.autenticidade}
            {a.problemas.map((x, i) => (
              <p className="text-red-800" key={i}>
                {x}
              </p>
            ))}
          </div>
          <Conciliacao key={det.hash} hash={det.hash} />
          <h3 className="font-bold">Itens · {a.itens.length}</h3>
          {a.itens.map((x, i) => (
            <div key={i} className="border-t border-slate-200 py-2">
              <b>
                {x.codigo} · {x.nome}
              </b>
              <p>
                {x.quantidade ?? "—"} {x.unidade} × {dinheiro(x.unitario)} · Valor {dinheiro(x.valor)} ·
                Frete {dinheiro(x.frete)} · Desconto {dinheiro(x.desconto)}
              </p>
              <p>
                {x.tributos
                  ?.map((t) => t.grupo + " / " + t.campo + " " + (t.valor ?? "—"))
                  .join(" · ") || "Sem campos tributários informados"}
              </p>
            </div>
          ))}
          <div className="rounded-lg bg-teal-50 p-3">
            <ShieldCheck size={18} />
            Integridade dos bytes · {det.integro ? "Conferida" : "Divergente"}
            <p className="break-all">SHA-256 · {det.hash}</p>
            {det.nome} · {det.instante} · {det.autor}
          </div>
          <details>
            <summary>Todos os campos extraídos</summary>
            <pre className="overflow-auto">{JSON.stringify(a, null, 2)}</pre>
          </details>
          <Eventos lista={det.historico} />
        </section>
      ) : (
        <>
          <section className={caixa}>
            <h2 className="text-lg font-bold">Central de documentos · {total}</h2>
            <form
              className="my-4 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const x = new FormData(e.currentTarget);
                F({ busca: String(x.get("busca")), estado: String(x.get("estado")), pg: 0 });
              }}
            >
              <input
                defaultValue={f.busca}
                name="busca"
                className={campo + " flex-1"}
                maxLength={100}
                placeholder="Emitente, número, chave, arquivo ou hash"
                aria-label="Pesquisar"
              />
              <select className={campo} defaultValue={f.estado} name="estado" aria-label="Situação">
                <option value="">Todas as situações</option>
                {["Lido", "Pendente", "Conflito"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button className={botao + " flex items-center gap-2"}>
                <Search size={16} />
                Pesquisar
              </button>
            </form>
            {lista.map((x) => (
              <button
                disabled={ocupado}
                key={x.id}
                className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-3 text-left hover:bg-slate-50"
                onClick={() => abrir(x.id)}
              >
                <div className="min-w-0 break-all">
                  <b>
                    NF-e {x.numero ?? "—"} · {x.emitente ?? "Emitente ausente"}
                  </b>
                  <p>
                    {x.nome} · {x.chave ?? "Sem chave"}
                  </p>
                </div>
                <span>{dinheiro(x.total)}</span>
                <span
                  className={
                    "rounded-lg px-3 py-1 font-semibold " +
                    (x.estado === "Conflito"
                      ? "bg-rose-100"
                      : x.estado === "Pendente"
                        ? "bg-amber-100"
                        : "bg-teal-50")
                  }
                >
                  {x.estado} ↗
                </span>
              </button>
            ))}
            <div className="mt-3 flex items-center gap-3">
              <button className={botao} disabled={!f.pg} onClick={() => F({ ...f, pg: f.pg - 1 })}>
                Anterior
              </button>
              {f.pg + 1}
              <button
                className={botao}
                disabled={(f.pg + 1) * 15 >= total}
                onClick={() => F({ ...f, pg: f.pg + 1 })}
              >
                Próxima
              </button>
            </div>
          </section>
          <Eventos lista={eventos} />
        </>
      )}
    </div>
  );
}
