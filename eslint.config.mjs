import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // O serviço do Windows é CommonJS. Limitar require às dependências do serviço.
  {
    files: ["scripts/expedicao-servico-local.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": ["error", {
        allow: ["^node:(child_process|crypto|path|timers/promises)$", "^@supabase/supabase-js$"],
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
