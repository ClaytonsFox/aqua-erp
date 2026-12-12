import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AquaERP Vendas",
    short_name: "Aqua Vendas",
    start_url: "/venda-mobile",
    display: "standalone",
    background_color: "#f5f8f7",
    theme_color: "#073b34",
    lang: "pt-BR",
  };
}
