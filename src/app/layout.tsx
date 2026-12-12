import type { Metadata } from "next";
import "./globals.css";
import "./cupom-venda.css";

export const metadata: Metadata = { title: "AquaERP | Gestão aquícola", description: "ERP para produção de alevinos e engorda de tilápias" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
