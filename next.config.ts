import type { NextConfig } from "next";

if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao") {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://ahhzlqpihwxacmlgughe.supabase.co" ||
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.AQUA_BACKUP_HOST) {
    throw new Error("Ambiente de homologação inválido. Confira o projeto e remova credenciais administrativas.");
  }
}

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
