import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { PGlite } from "@electric-sql/pglite";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const schema = (await readFile(".homologacao/base.sql", "utf8"))
  .replace(/^\\(?:un)?restrict .*$/gm, "");
assert.doesNotMatch(schema, /^(COPY |INSERT INTO |SELECT pg_catalog.setval)/im);
const empresas = ["Piscicultura Aurora • Teste A", "Viveiros Horizonte • Teste B"];
const resultados = [];
for (const nome of empresas) {
  const db = new PGlite({extensions:{btree_gist}});
  try {
    await db.exec(`
      create schema extensions;
      create extension btree_gist schema extensions;
      create role authenticated;
      create role anon;
      create role service_role;
      create schema private;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as 'select null::uuid';
      create function extensions.gen_random_uuid() returns uuid language sql as 'select pg_catalog.gen_random_uuid()';
    `);
    await db.exec(schema);
    await db.exec('set search_path=public; set row_security=on');
    const {rows:[resumo]} = await db.query(`
      select (select count(*)::int from pg_tables where schemaname in ('public','private')) tabelas,
      (select count(*)::int from pg_policies where schemaname in ('public','private')) politicas,
      (select count(*)::int from pg_trigger where not tgisinternal) gatilhos,
      (select count(*)::int from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace)) funcoes
    `);
    assert.deepEqual(resumo,{tabelas:55,politicas:123,gatilhos:36,funcoes:113});
    await db.query('insert into public.empresa(razao_social) values ($1)',[nome]);
    const {rows} = await db.query('select razao_social from public.empresa');
    assert.deepEqual(rows,[{razao_social:nome}]);
    const saldos=await db.query('select (select count(*) from vendas)+(select count(*) from produtos)+(select count(*) from financeiro)+(select count(*) from usuarios) as total');
    assert.equal(Number(saldos.rows[0].total),0);
    resultados.push({nome,...resumo});
    console.log(nome,resumo);
  } catch(e) {
    console.error(e.message,e.position);
    process.exitCode=1;
    break;
  } finally { await db.close(); }
}
if (resultados.length===2) await writeFile(".homologacao/resultado.json", JSON.stringify(resultados));
