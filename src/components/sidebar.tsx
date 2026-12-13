import Link from "next/link";
import { ArrowLeftRight, Boxes, Building2, ChartColumnIncreasing, Fish, History, LayoutDashboard, Package, ReceiptText, ShoppingCart, Settings2, ShieldCheck, Users, Wallet } from "lucide-react";
import { podeAcessar, type Modulo } from "@/lib/acesso";

const links: { href: string; label: string; icon: typeof Fish; module?: Modulo | Modulo[] }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/cadastros", label: "Cadastros", icon: Users, module: ["cadastros","estoque"] },
  { href: "/estoque", label: "Produtos & Estoque", icon: Package, module: "estoque" },
  { href: "/compras", label: "Compras", icon: ShoppingCart, module: "estoque" },
  { href: "/estoque/perdas-mortalidades", label: "Perdas & Mortalidades", icon: Fish, module: "estoque" },
  { href: "/crm", label: "CRM e Pós-Venda", icon: Users, module: "vendas" },
  { href: "/vendas", label: "Vendas", icon: ReceiptText, module: "vendas" },
  { href: "/financeiro", label: "Financeiro", icon: Wallet, module: "financeiro" },
  { href: "/financeiro/conciliacao", label: "Conciliação Bancária", icon: ArrowLeftRight, module: "financeiro" },
  { href: "/relatorios", label: "Relatórios", icon: ChartColumnIncreasing, module: ["vendas","estoque","financeiro"] },
  ...(process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao"
    ? [{ href: "/auditoria", label: "Auditoria", icon: History, module: "administracao" as const },
       { href: "/configuracoes", label: "Configurações", icon: Settings2, module: "administracao" as const }] : []),
  { href: "/empresa", label: "Minha empresa", icon: Building2, module: "administracao" },
  { href: "/seguranca", label: "Segurança e Backups", icon: ShieldCheck, module: "administracao" },
  { href: "/contabilidade", label: "Contabilidade", icon: Building2, module: "administracao" },
  { href: "/usuarios", label: "Usuários", icon: Settings2, module: "administracao" },
];

export function Sidebar({ perfil, compact = false }: { perfil: unknown; compact?: boolean }) {
  return (
    <aside className={`flex shrink-0 flex-col bg-[#073b34] p-4 text-white ${compact ? "w-full" : "min-h-screen w-72"}`}>
      <div className="mb-10 flex items-center gap-3 px-3 pt-2">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#27b899]"><Fish size={24} /></span>
        <div><b className="text-lg">AquaERP</b><p className="text-xs text-teal-200">Gestão aquícola</p></div>
      </div>
      <nav className="space-y-1">
        {(process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" || process.env.AQUA_PRE_VENDAS_PILOTO === "1") && podeAcessar(perfil, "vendas") &&
          <Link href="/venda-mobile" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-teal-50 hover:bg-white/10">
            <ReceiptText size={19} /> App de vendas
          </Link>}
        {podeAcessar(perfil, "estoque") &&
          <Link href="/estoque/expedicao" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-teal-50 hover:bg-white/10">
            <Boxes size={19} /> Expedição de pré-vendas
          </Link>}
        {links.filter(link => !link.module || (Array.isArray(link.module) ? link.module.some(m=>podeAcessar(perfil,m)) : podeAcessar(perfil, link.module))).map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-teal-50 hover:bg-white/10">
            <Icon size={19} />{label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="flex gap-2 text-sm font-semibold"><Boxes size={17} /> Próxima etapa</div>
        <p className="mt-2 text-xs leading-5 text-teal-100">Tanques, biometria e mortalidade pelo app móvel.</p>
      </div>
    </aside>
  );
}
