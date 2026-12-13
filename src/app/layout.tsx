import { SessaoEmpresa } from "./sessao-empresa";
import type { Metadata } from "next";
import "./globals.css";
import "./cupom-venda.css";

export const metadata: Metadata = { title: "AquaERP | Gestão aquícola", description: "ERP para produção de alevinos e engorda de tilápias" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="pt-BR"><body>{process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" && <div role="status" className="sticky top-0 z-50 bg-amber-300 px-4 py-2 text-center text-sm font-bold text-amber-950 print:block">HOMOLOGAÇÃO · Use apenas dados fictícios e uma senha exclusiva de teste<SessaoEmpresa /></div>}{children}</body></html>;
}
