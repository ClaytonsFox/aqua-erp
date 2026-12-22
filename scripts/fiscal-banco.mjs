import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const migration = "20270213_fiscal_fase1.sql";
const sql = (file) => readFileSync(new URL("../supabase/" + file, import.meta.url), "utf8");

export async function bancoFiscal(db, semDados = false) {
  if (!db.nativo)
    await db.exec(`
    create schema auth;
    create schema extensions;
    create role anon;
    create role authenticated;
    create role service_role;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
    create function extensions.gen_random_uuid() returns uuid language sql as 'select pg_catalog.gen_random_uuid()';
  `);
  await aplicarBase(db);
  if (!semDados) await dadosFicticios(db);
}

export async function aplicarBase(db) {
  await db.exec(sql("schema.sql"));
  // Ordenar pelos identificadores, inclusive quando há hora após a data.
  const files = readdirSync(new URL("../supabase/migrations/", import.meta.url)).sort(
    (a, b) => a.split("_")[0].localeCompare(b.split("_")[0]) || a.localeCompare(b),
  );
  for (const file of files.filter((f) => /^\d+.*\.sql$/.test(f) && f < migration)) {
    if (process.env.FISCAL_SEQUENCIA_ORIGINAL === "1" && file === "20270109120000_compat_repasses.sql")
      continue;
    const ddl = sql("migrations/" + file);
    try {
      await db.exec(ddl);
    } catch (e) {
      throw new Error(file + " " + e.message + " " + e.where);
    }
  }
}

export async function dadosFicticios(db) {
  await db.exec(`
    set timezone='America/Sao_Paulo';
    grant usage on schema private to authenticated;
    insert into empresa(razao_social) values ('Empresa fictícia');
    insert into auth.users(id,email) select gen_random_uuid(),n||'@example.invalid' from generate_series(1,3) n;
    update usuarios set nivel_acesso='administrador' where email<>'2@example.invalid';
    update usuarios set nivel_acesso='operador' where email='2@example.invalid';
    update usuarios set status='ativo' where email<>'3@example.invalid';
    grant select,insert,update,delete on produtos,clientes_fornecedores,vendas,itens_venda,financeiro,movimentacoes_estoque to authenticated;
  `);
}
export async function verificarCompatibilidade(db) {
  const definicao = async () =>
    (await db.query("select pg_get_functiondef('public.processar_status_venda()'::regprocedure) as ddl"))
      .rows[0].ddl;
  const antes = await definicao();
  await db.exec(sql("migrations/20270109120000_compat_repasses.sql"));
  return antes === (await definicao());
}
export function instanciaFiscal() {
  return new PGlite({ extensions: { btree_gist, pgcrypto } });
}
export async function concluirMigracoes(db, integrar = true) {
  await db.exec(sql("migrations/" + migration));
  await db.exec(sql("migrations/20270214_procedencia_comercial.sql"));
  await db.exec(sql("migrations/20270215_revisoes_procedencia.sql"));
  await db.exec(sql("migrations/20270216_concorrencia_procedencia.sql"));
  await db.exec(sql("migrations/20270217_grupos_fiscais.sql"));
  await db.exec(sql("migrations/20270218_matriz_documental.sql"));
  await db.exec(sql("migrations/create_dashboard_preferences.sql"));
  if (integrar) await integrarFiscal(db);
}

export async function integrarFiscal(db) {
  await db.exec(sql("migrations/20270219_homologacao_integrada.sql"));
  await db.exec(sql("migrations/20270220_motor_simulado.sql"));
  await db.exec(sql("migrations/20270221_composicao.sql"));
}

export async function integrarComercial(db) {
  await db.exec(sql("migrations/20270222_operacoes_simuladas.sql"));
}

export async function integrarCustos(db) {
  await db.exec(sql("migrations/20270223_custos_gerenciais.sql"));
}
