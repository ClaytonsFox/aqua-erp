import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChartPoint, DashboardData, DashboardRole, DashboardRow, Period } from "@/types/dashboard";

export const periods: Period[] = ["hoje", "semana", "mes", "ano"];
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const displayDate = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const dateAt = (d: string, days: number) => {
  const date = new Date(d + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const sum = <T>(rows: T[], field: (row: T) => number) => rows.reduce((total, row) => total + field(row), 0);

type Page<T> = { data: T[] | null; error: unknown };
async function all<T>(read: (start: number, end: number) => PromiseLike<Page<T>>) {
  const rows: T[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await read(start, start + 499);
    if (error || !data) throw new Error("Consulta do dashboard indisponível");
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

type Sale = { id: string; numero: number; data_venda: string; total: number; cliente_id: string | null };
type Partner = { id: string; criado_em: string; nome_razao_social: string };
type Product = { id: string; nome: string; estoque_atual: number; estoque_minimo: number; unidade_medida: string };
type Loss = { id: string; produto: string; quantidade: number; unidade: string; competencia: string };
type Title = { id: string; tipo: "receber" | "pagar"; descricao: string; categoria: string | null; vencimento: string; valor_original: number; valor_pago: number; status: string };
type Payment = { id: string; data_baixa: string; data_estorno: string | null; valor_efetivo: number; financeiro: Pick<Title, "tipo" | "descricao" | "categoria"> | null };
type Account = { id: string; tipo: string; saldo_atual: number };
type Item = { id: string; venda_id: string; total_item: number; produtos: { categoria: string } | null };
type Proposal = { id: string; cliente_id: string; oportunidade_id: string; validade: string | null };
type ProposalItem = { proposta_id: string; quantidade: number; preco_unitario: number };

const saleLink = "/vendas";
const finance = "/financeiro";
const lossesLink = "/estoque/perdas-mortalidades";
const expenseGroup = (category: string | null) => {
  const value = category?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() ?? "";
  if (/racao|insumo/.test(value)) return "Ração e insumos";
  if (/energia/.test(value)) return "Energia elétrica";
  if (/folha|salario/.test(value)) return "Folha de pagamento";
  if (/manutencao/.test(value)) return "Manutenção";
  return "Outros";
};

export async function dashboardMetrics(db: SupabaseClient, roles: DashboardRole[], period: Period, now: Date) {
  const today = dateFormat.format(now);
  const month = today.slice(0, 7) + "-01";
  const previousEnd = dateAt(month, -1);
  const previousMonth = previousEnd.slice(0, 7) + "-01";
  const from = { hoje: today, semana: dateAt(today, -6), mes: month, ano: today.slice(0, 4) + "-01-01" }[period];
  const range = (d: string) => d >= from && d <= today;
  const label = (d: string) => period === "ano" ? d.slice(0, 7) : displayDate(d).slice(0, 5);
  const manager = roles.includes("gerencia");
  const financial = manager || roles.includes("financeiro");
  const commercial = manager || roles.includes("vendas");
  const salesView = roles.includes("vendas");
  const data: DashboardData = {};
  const errors: string[] = [];
  const kpi = (id: string, value: string, detail?: string, href?: string) => { data[id] = { kind: "kpi", value, detail, href }; };
  const list = (id: string, rows: DashboardRow[], dark = false) => { data[id] = { kind: "list", rows, dark }; };
  const chart = (id: string, mode: "cash" | "group" | "donut" | "stack" | "horizontal", points: ChartPoint[], series: string[]) => {
    data[id] = { kind: "chart", mode, points, series };
  };
  const config = process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao"
    ? await db.from("configuracoes_empresa").select("alerta_vencimento_dias,alertar_estoque").single()
    : null;
  if (config?.error) errors.push("Configurações da empresa");
  const prazo = config?.data?.alerta_vencimento_dias ?? 5;
  const fimAlertas = dateAt(today, prazo);
  let financeAlerts: DashboardRow[] = [];
  let inventoryAlerts: DashboardRow[] = [];

  await Promise.all([
    financial && (async () => {
      const [accounts, titles, payments] = await Promise.all([
        all<Account>((a,b) => db.from("contas_financeiras").select("id,tipo,saldo_atual").eq("ativo",true).order("id").range(a,b)),
        all<Title>((a,b) => db.from("financeiro").select("id,tipo,descricao,categoria,vencimento,valor_original,valor_pago,status")
          .neq("status","cancelado").lte("vencimento",dateAt(today,Math.max(prazo,5))).order("id").range(a,b)),
        all<Payment>((a,b) => db.from("financeiro_baixas").select("id,data_baixa,data_estorno,valor_efetivo,financeiro(tipo,descricao,categoria)")
          .or(`and(data_baixa.gte.${from},data_baixa.lte.${today}),and(data_estorno.gte.${from},data_estorno.lte.${today})`)
          .order("id").range(a,b).overrideTypes<Payment[], { merge: false }>()),
      ]);
      const balance = (t: Title) => Math.max(0, Math.round(t.valor_original * 100) - Math.round(t.valor_pago * 100)) / 100;
      const open = titles.filter(t => balance(t) > 0);
      const todays = open.filter(t => t.vencimento === today);
      const row = (t: Title): DashboardRow => ({
        label: t.descricao, detail: displayDate(t.vencimento) + " · " + (t.tipo === "pagar" ? "A pagar" : "A receber"),
        status: t.vencimento === today ? "Hoje" : t.status === "parcial" ? "Parcial" : "Em aberto",
        value: money.format(balance(t)), href: finance + "?baixa=" + t.id, action: "Dar baixa",
      });
      const proximos = open.filter(t => t.vencimento >= today && t.vencimento <= fimAlertas)
        .sort((a,b) => a.vencimento.localeCompare(b.vencimento));
      financeAlerts = (config?.data ? proximos : todays).slice(0, 4).map(row);
      kpi("cash", money.format(sum(accounts,a => a.saldo_atual)), "Contas ativas", finance);
      kpi("bank", money.format(sum(accounts.filter(a => a.tipo === "conta_corrente" || a.tipo === "poupanca"),a => a.saldo_atual)), "Contas bancárias ativas", finance);
      for (const [id, type] of [["receivable","receber"],["payable","pagar"]]) {
        const matching = todays.filter(t => t.tipo === type);
        kpi(id, money.format(sum(matching,balance)), matching.length + " título(s)", finance);
      }
      kpi("overdue", money.format(sum(open.filter(t => t.tipo === "receber" && t.vencimento < today),balance)), "Recebíveis vencidos", finance);
      list("due", proximos.slice(0,10).map(row));
      const cash = new Map<string, ChartPoint>();
      const compared = new Map<string, ChartPoint>();
      for (let day = from; day <= today; day = dateAt(day,1)) {
        const key = day.slice(0,period === "ano" ? 7 : 10);
        cash.set(key,{ label: label(day), Entradas: 0, Saídas: 0, Saldo: 0 });
        compared.set(key,{ label: label(day), "Receitas previstas": 0, "Receitas realizadas": 0, "Despesas previstas": 0, "Despesas realizadas": 0 });
      }
      for (const t of titles.filter(t => range(t.vencimento))) {
        const point = compared.get(t.vencimento.slice(0,period === "ano" ? 7 : 10))!;
        const key = t.tipo === "pagar" ? "Despesas previstas" : "Receitas previstas";
        point[key] = Number(point[key]) + t.valor_original;
      }
      const categories = new Map<string, number>();
      const movements = payments.flatMap(payment => {
        if (!payment.financeiro) return [];
        const { tipo, descricao, categoria } = payment.financeiro;
        const base = { tipo, descricao, categoria, day: payment.data_baixa, value: payment.valor_efetivo };
        return [
          ...(range(base.day) ? [base] : []),
          ...(payment.data_estorno && range(payment.data_estorno)
            ? [{ ...base, day: payment.data_estorno, value: -base.value, descricao: "Estorno · " + descricao }]
            : []),
        ];
      });
      for (const movement of movements) {
        const key = movement.day.slice(0,period === "ano" ? 7 : 10);
        const output = movement.tipo === "pagar";
        const point = cash.get(key)!;
        const side = output === (movement.value >= 0) ? "Saídas" : "Entradas";
        point[side] = Number(point[side]) + Math.abs(movement.value);
        point.Saldo = Number(point.Entradas) - Number(point.Saídas);
        const planned = compared.get(key)!;
        const actual = output ? "Despesas realizadas" : "Receitas realizadas";
        planned[actual] = Number(planned[actual]) + movement.value;
        if (output) {
          const category = expenseGroup(movement.categoria);
          categories.set(category, (categories.get(category) ?? 0) + movement.value);
        }
      }
      chart("flow","cash",[...cash.values()],["Entradas","Saídas","Saldo"]);
      chart("forecast","group",[...compared.values()],["Receitas previstas","Receitas realizadas","Despesas previstas","Despesas realizadas"]);
      chart("expenses","donut",[...categories].filter(([,value]) => value > 0).map(([label,Valor]) => ({label,Valor})),["Valor"]);
      list("movements",movements.sort((a,b) => b.day.localeCompare(a.day)).slice(0,5).map(p => ({
        label: p.descricao, detail: displayDate(p.day), value: money.format(p.value * (p.tipo === "pagar" ? -1 : 1)), href: finance,
      })));
    })().catch(() => { errors.push("Financeiro"); }),
    manager && (async () => {
      const [products, losses] = await Promise.all([
        all<Product>((a,b) => db.from("produtos").select("id,nome,estoque_atual,estoque_minimo,unidade_medida").eq("ativo",true).eq("categoria","racao").order("id").range(a,b)),
        all<Loss>((a,b) => db.from("perdas_operacionais").select("id,produto,quantidade,unidade,competencia").eq("tipo","mortalidade").gte("competencia",from).lte("competencia",today).order("id").range(a,b)),
      ]);
      const units = new Map<string, number>();
      for (const p of products) units.set(p.unidade_medida,(units.get(p.unidade_medida) ?? 0) + p.estoque_atual);
      const low = products.filter(p => p.estoque_atual < p.estoque_minimo);
      kpi("feed",[...units].map(([unit,value]) => number.format(value) + " " + unit).join(" · ") || "—", low.length + " item(ns) abaixo do mínimo","/estoque");
      kpi("mortality","—",losses.length + " ocorrência(s) de mortalidade no período. Taxa consolidada sem população de referência.",lossesLink);
      inventoryAlerts = [
        ...(config?.data?.alertar_estoque === false ? [] : low).slice(0,4).map(p => ({label:p.nome,detail:"Estoque abaixo do mínimo",value:number.format(p.estoque_atual) + " " + p.unidade_medida,href:"/estoque"})),
        ...losses.sort((a,b) => b.competencia.localeCompare(a.competencia)).slice(0,4).map(l => ({label:l.produto,detail:"Mortalidade · " + displayDate(l.competencia),value:number.format(l.quantidade) + " " + l.unidade,href:lossesLink})),
      ];
    })().catch(() => { errors.push("Estoque e mortalidade"); }),
    commercial && (async () => {
      const minDate = salesView && from > dateAt(today,-365) ? dateAt(today,-365) : from < previousMonth ? from : previousMonth;
      const sales = await all<Sale>((a,b) => db.from("vendas").select("id,numero,data_venda,total,cliente_id").in("status",["pedido_confirmado","confirmada"])
        .gte("data_venda", minDate < previousMonth ? minDate : previousMonth).lte("data_venda",today).order("id").range(a,b));
      const monthSales = sales.filter(s => s.data_venda >= month);
      const monthly = sum(monthSales,s => s.total);
      const prior = sum(sales.filter(s => s.data_venda >= previousMonth && s.data_venda <= previousEnd),s => s.total);
      kpi("revenue",money.format(monthly),prior ? new Intl.NumberFormat("pt-BR",{style:"percent",maximumFractionDigits:1,signDisplay:"exceptZero"}).format((monthly-prior)/prior) + " vs. mês anterior" : "Sem faturamento no mês anterior",saleLink);
      kpi("sales",money.format(monthly),"Meta comercial ainda sem cadastro",saleLink);
      const filtered = sales.filter(s => range(s.data_venda));
      kpi("ticket",money.format(filtered.length ? sum(filtered,s => s.total)/filtered.length : 0),"Vendas confirmadas no período",saleLink);
      list("orders",[...filtered].sort((a,b) => b.total-a.total).slice(0,5).map(s => ({label:"Venda #" + s.numero,detail:displayDate(s.data_venda),value:money.format(s.total),href:saleLink})));
      if (!salesView) return;
      const [partners, items, proposals, proposalItems] = await Promise.all([
        all<Partner>((a,b) => db.from("clientes_fornecedores").select("id,criado_em,nome_razao_social").in("tipo",["cliente","ambos"]).order("id").range(a,b)),
        all<Item>((a,b) => db.from("itens_venda").select("id,venda_id,total_item,produtos(categoria),vendas!inner(data_venda,status)")
          .in("vendas.status",["pedido_confirmado","confirmada"]).gte("vendas.data_venda",from).lte("vendas.data_venda",today).order("id").range(a,b).returns<Item[]>()),
        all<Proposal>((a,b) => db.from("crm_propostas").select("id,cliente_id,oportunidade_id,validade").eq("status","aprovada").order("id").range(a,b)),
        all<ProposalItem>((a,b) => db.from("crm_proposta_itens").select("proposta_id,quantidade,preco_unitario,crm_propostas!inner(status)")
          .eq("crm_propostas.status","aprovada").order("proposta_id").order("produto_id").range(a,b)),
      ]);
      const names = new Map(partners.map(p => [p.id,p.nome_razao_social]));
      kpi("clients",number.format(partners.filter(p => dateFormat.format(new Date(p.criado_em)) >= month).length),"Clientes cadastrados neste mês","/cadastros");
      const quoteTotals = new Map<string,number>();
      for (const i of proposalItems) quoteTotals.set(i.proposta_id,(quoteTotals.get(i.proposta_id) ?? 0) + i.quantidade*i.preco_unitario);
      kpi("proposals",money.format(sum(proposals,p => quoteTotals.get(p.id) ?? 0)),proposals.length + " proposta(s) aprovada(s) sem pedido","/crm");
      const byDate = new Map(filtered.map(s => [s.id,s.data_venda]));
      const productLines: Record<string,string> = {alevinos:"Alevinos",racao:"Rações",peixe_vivo_engorda:"Peixes vivos",insumos:"Insumos"};
      const lines = new Map<string,ChartPoint>();
      for (const item of items) {
        const day = byDate.get(item.venda_id);
        if (!day) continue;
        const key = day.slice(0,period === "ano" ? 7 : 10);
        const line = productLines[item.produtos?.categoria ?? ""] ?? "Outros";
        const point = lines.get(key) ?? {label:label(day)};
        point[line] = Number(point[line] ?? 0) + item.total_item;
        lines.set(key,point);
      }
      chart("lines","stack",[...lines].sort(([a],[b]) => a.localeCompare(b)).map(([,p]) => p),[...Object.values(productLines),"Outros"]);
      kpi("species","—","As espécies ainda não estão vinculadas aos produtos vendidos.");
      const recurrence = new Map<string,{count:number; last:string}>();
      for (const s of sales) {
        if (!s.cliente_id) continue;
        const item = recurrence.get(s.cliente_id) ?? {count:0,last:""};
        recurrence.set(s.cliente_id,{count:item.count+1,last:s.data_venda > item.last ? s.data_venda : item.last});
      }
      list("followup",[
        ...proposals.slice(0,5).map(p => ({label:names.get(p.cliente_id) ?? "Proposta",detail:p.validade ? "Validade " + displayDate(p.validade) : "Aguardando conversão",status:"Proposta aberta",value:money.format(quoteTotals.get(p.id) ?? 0),href:"/crm"})),
        ...[...recurrence].filter(([,r]) => r.count >= 2 && r.last < dateAt(today,-30)).sort(([,a],[,b]) => a.last.localeCompare(b.last)).slice(0,5)
          .map(([id,r]) => ({label:names.get(id) ?? "Cliente recorrente",detail:"Última compra em " + displayDate(r.last),status:"Mais de 30 dias",href:"/crm"})),
      ]);
    })().catch(() => { errors.push("Vendas e CRM"); }),
  ]);
  if (manager) list("alerts",[...inventoryAlerts,...financeAlerts],true);
  return { data, errors };
}
