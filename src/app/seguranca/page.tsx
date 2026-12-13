import { redirect } from "next/navigation";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { sessaoAdministrativa } from "@/lib/seguranca-admin";
import { Continuidade } from "./continuidade";
import { PainelBackup } from "./painel-backup";

export const instant = false;

type Auditoria = {
  id: number; ocorrido_em: string; tabela: string; operacao: "INSERT" | "UPDATE" | "DELETE";
  registro_id: string; usuario_id: string | null; usuario_nome: string | null; origem: string;
  anterior: Record<string,unknown> | null; posterior: Record<string,unknown> | null;
};

const dataHora = new Intl.DateTimeFormat("pt-BR", { dateStyle:"short", timeStyle:"medium", timeZone:"America/Sao_Paulo" });
const tabelas = { financeiro:"Título financeiro", financeiro_baixas:"Baixa financeira", transferencias_financeiras:"Transferência" };
const operacoes = { INSERT:"Criação", UPDATE:"Alteração", DELETE:"Exclusão" };
const arquivos = { pagar:"Contas a pagar", receber:"Contas a receber", estoque:"Estoque de alevinos e ração", clientes:"Cadastro de clientes" };
const porPagina = 30;

export default async function SegurancaPage({ searchParams }: { searchParams: Promise<{ antes?:string }> }) {
  const sessao = await sessaoAdministrativa();
  if (!sessao.autorizado) redirect(sessao.status === 401 ? "/login" : "/dashboard");
  const multi = process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao";
  const painel = multi ? await sessao.supabase.rpc("continuidade_empresa") : null;
  const { antes } = await searchParams;
  const cursor = antes && /^\d+$/.test(antes) && Number.isSafeInteger(Number(antes)) ? Number(antes) : undefined;
  let consulta = sessao.supabase.from("auditoria_financeira").select("*").order("id",{ascending:false}).limit(porPagina + 1);
  if (cursor) consulta = consulta.lt("id",cursor);
  const { data, error } = await consulta.overrideTypes<Auditoria[],{merge:false}>();
  const registros = data?.slice(0,porPagina) ?? [];

  return <div className="flex min-h-screen"><Sidebar perfil={sessao.perfil} />
    <main className="min-w-0 flex-1 space-y-5 p-6 lg:p-10">
      <header className="flex items-center gap-3"><ShieldCheck aria-hidden="true" className="shrink-0 text-[#087f6a]" />
        <h1 className="text-3xl font-bold">Segurança e Backups</h1>
      </header>
      {multi && (painel?.data ? <Continuidade inicial={painel.data} /> : <p role="alert">Não foi possível carregar as cópias desta empresa.</p>)}
      <div className={multi ? "grid gap-4" : "grid gap-4 xl:grid-cols-2"}>
        {!multi &&
        <section className="space-y-3 rounded-2xl bg-white p-5">
          <h2 className="text-lg font-bold">Backup do banco</h2>
          <p className="text-sm text-slate-600">Gera um arquivo técnico do PostgreSQL, guarda uma cópia no servidor e baixa o arquivo neste computador.</p>
          <PainelBackup />
        </section>}
        <section className="space-y-3 rounded-2xl bg-white p-5">
          <h2 className="text-lg font-bold">Planilhas de emergência</h2>
          <p className="text-sm text-slate-600">Arquivos CSV compatíveis com Excel. O cadastro de clientes contém dados pessoais.</p>
          <div className="flex flex-wrap gap-2">{Object.entries(arquivos).map(([tipo, titulo]) =>
            <a key={tipo} className="btn" href={`/api/seguranca/exportar/${tipo}`} download>{titulo}</a>)}</div>
        </section>
      </div>
      <section className="space-y-3 rounded-2xl bg-white p-5">
        <h2 className="text-lg font-bold">Auditoria financeira</h2>
        <p className="text-sm text-slate-600">Títulos, baixas, estornos e transferências registrados após a ativação da auditoria.</p>
        {error && <p role="alert" className="text-sm text-red-700">Não foi possível carregar a auditoria.</p>}
        {!error && !registros.length && <p className="text-sm text-slate-600">Nenhum evento nesta página.</p>}
        {registros.map(evento => <details className="rounded-xl border border-slate-200 p-3" key={evento.id}>
          <summary className="cursor-pointer text-sm">
            <strong>{operacoes[evento.operacao]} · {tabelas[evento.tabela as keyof typeof tabelas] ?? evento.tabela}</strong>
            <span className="ml-2 text-slate-600">{dataHora.format(new Date(evento.ocorrido_em))} · {evento.usuario_nome ?? evento.usuario_id ?? evento.origem}</span>
          </summary>
          <p className="mt-3 break-all text-sm">Registro {evento.registro_id}</p>
          <div className="mt-2 grid gap-2 lg:grid-cols-2">
            {([["Antes",evento.anterior],["Depois",evento.posterior]] as const).map(([rotulo, valores]) =>
              <div className="min-w-0 rounded-lg bg-slate-50 p-3 text-sm" key={rotulo}>
                <h3 className="font-semibold">{rotulo}</h3>
                {valores ? <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(valores,null,2)}</pre> : <p>—</p>}
              </div>)}
          </div>
        </details>)}
        <nav className="flex gap-2" aria-label="Páginas da auditoria">
          {cursor && <Link className="btn" href="/seguranca">Mais recentes</Link>}
          {data && data.length > porPagina && <Link className="btn" href={`/seguranca?antes=${registros.at(-1)?.id}`}>Eventos anteriores</Link>}
        </nav>
      </section>
    </main>
  </div>;
}
