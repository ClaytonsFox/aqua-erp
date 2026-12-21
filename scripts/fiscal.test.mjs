import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const migration = "20270213_fiscal_fase1.sql";
const sql = (file) =>
  readFileSync(new URL("../supabase/" + file, import.meta.url), "utf8").replaceAll("\r\n", "\n");

test("Fiscal 1.0 em PostgreSQL descartável", async (t) => {
  const db = new PGlite({ extensions: { btree_gist } });
  t.after(() => db.close());
  const query = async (statement, ...args) => (await db.query(statement, args)).rows;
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
  await db.exec(sql("schema.sql").replace("create extension if not exists pgcrypto;", ""));
  const files = readdirSync(new URL("../supabase/migrations/", import.meta.url)).sort();
  for (const file of files.filter((f) => /^\d+.*\.sql$/.test(f) && f < migration)) {
    // 20270110 procura este SELECT legado em uma linha, literalmente.
    const ddl = sql("migrations/" + file).replace(
      /select a\.\* into adquirente\s+from public\.adquirentes_cartoes a/g,
      "select a.* into adquirente from public.adquirentes_cartoes a",
    );
    try {
      await db.exec(ddl);
    } catch (e) {
      throw new Error(file + " " + e.message + " " + e.where);
    }
  }

  await db.exec(`
    set timezone='America/Sao_Paulo';
    grant usage on schema private to authenticated;
    insert into empresa(razao_social) values ('Empresa fictícia');
    insert into auth.users(id,email) select gen_random_uuid(),n||'@example.invalid' from generate_series(1,3) n;
    update usuarios set nivel_acesso='administrador' where email<>'2@example.invalid';
    update usuarios set status='ativo' where email<>'3@example.invalid';
    grant select,insert,update,delete on produtos,clientes_fornecedores,vendas,itens_venda,financeiro,movimentacoes_estoque to authenticated;
  `);
  const [admin, operator, inactive] = await query("select id from usuarios order by email");
  const login = async (user) => {
    await db.exec("set role authenticated");
    await query("select set_config('request.jwt.claim.sub',$1,false)", user.id);
  };
  const [product] = await query(
    "insert into produtos(nome,categoria,unidade_medida,preco_venda) values ('Teste','racao','unidade',20) returning id",
  );
  const [partner] = await query(
    "insert into clientes_fornecedores(tipo,nome_razao_social) values ('ambos','Teste') returning id",
  );
  const [{ day }] = await query("select current_date::text as day");
  await login(admin);
  const purchase = async () =>
    query(
      "select registrar_compra_boletos(gen_random_uuid(),$1)",
      JSON.stringify({
        fornecedor: partner.id,
        entrada: day,
        emissao: day,
        frete: 12,
        despesas: 3,
        seguro: 1,
        desconto: 6,
        total: 110,
        itens: [{ produto_id: product.id, quantidade: 10, custo: 10 }],
        boletos: [{ vencimento: day, valor: 110 }],
      }),
    );
  const sale = async () =>
    (
      await query(
        `select id,total from registrar_venda_erp($1,current_date,'a_vista',
    1,null,false,true,false,null,$2,null,0)`,
        partner.id,
        JSON.stringify([{ produto_id: product.id, quantidade: 2, preco_unitario: 20, desconto: 0 }]),
      )
    )[0];
  const snapshot = async () => {
    await db.exec("reset role");
    const result = (
      await query(
        `select estoque_atual::int estoque,valor_estoque::float8 valor,
      (select sum(valor_original)::int from financeiro where tipo='pagar' and status<>'cancelado') pagar,
      (select sum(valor_original)::int from financeiro where tipo='receber' and status<>'cancelado') receber,
      (select jsonb_agg(to_jsonb(i) order by i.id) from itens_venda i) itens,
      dados_relatorios_vendas('mix',current_date,current_date,null,null,null,null,null)->'linhas' mix,
      dados_dre_gerencial(current_date,current_date) dre from produtos where id=$1`,
        product.id,
      )
    )[0];
    await login(admin);
    return result;
  };
  await purchase();
  const first = await sale();
  const before = await snapshot();
  assert.equal(Number(first.total), 40);
  assert.equal(before.mix[0].margem, 18);
  assert.deepEqual([before.estoque, before.valor, before.pagar, before.receber], [8, 88, 110, 40]);
  await db.exec("reset role");
  await db.exec(sql("migrations/" + migration));
  await login(admin);
  assert.deepEqual(await snapshot(), before);

  // A ausência de qualquer cadastro fiscal não pode impedir a operação.
  const probe = await sale();
  await query("select cancelar_venda_integral($1,40,'Sem cadastro fiscal',false,null)", probe.id);
  const baseline = await snapshot();
  assert.deepEqual(
    [baseline.estoque, baseline.valor, baseline.pagar, baseline.receber],
    [8, 88, 110, 40],
  );
  const [tax] = await query(
    "insert into fiscal_tributos(codigo,nome) values ('TESTE','Fictício') returning id",
  );
  const resolve = async (date, recipient = "TESTE") =>
    (
      await query(
        `
    select consultar_fiscal_fase1(1::smallint,'MATRIZ',$1,$2,$3,'VENDA',$4,'ZZ','CENARIO') as result`,
        product.id,
        tax.id,
        date,
        recipient,
      )
    )[0].result;

  await t.test("RLS para operador, administrador inativo e anônimo", async () => {
    for (const user of [operator, inactive]) {
      await login(user);
      assert.deepEqual(await query("select * from fiscal_tributos"), []);
      assert.deepEqual(await query("select * from fiscal_auditoria"), []);
      assert.equal(await resolve(day), null);
      await assert.rejects(query("insert into fiscal_tributos(codigo,nome) values ('B','Teste')"), {
        code: "42501",
      });
    }
    await db.exec("set role anon");
    await assert.rejects(query("select * from fiscal_perfis"), { code: "42501" });
    await login(admin);
  });

  const profile = async (from, to, regime) =>
    (
      await query(
        `
    insert into fiscal_perfis(empresa_id,estabelecimento,uf,regime,modalidade_ibs_cbs,inicio,fim,estado,fonte)
    values(1,'MATRIZ','ZZ',$1,'MODALIDADE FICTÍCIA',$2,$3,'validado','Teste') returning id`,
        regime,
        from,
        to,
      )
    )[0];
  const old = await profile("2026-01-01", "2026-12-31", "A");
  const current = await profile("2027-01-01", null, "B");
  await t.test("limites inclusivos, intervalo inválido e versão anterior preservada", async () => {
    assert.equal((await resolve("2026-12-31")).perfil, old.id);
    assert.equal((await resolve("2027-01-01")).perfil, current.id);
    assert.equal((await resolve("2025-12-31")).situacao, "perfil_pendente");
    await assert.rejects(profile("2026-12-31", null, "C"), { code: "23P01" });
    await assert.rejects(profile("2025-02-01", "2025-01-01", "C"), /range|check/);
    await assert.rejects(query("update fiscal_perfis set regime='Z' where id=$1", old.id), /protegida/);
    await assert.rejects(query("delete from fiscal_perfis"), { code: "42501" });
  });

  const [classification] = await query(
    `insert into fiscal_classificacoes(produto_id,inicio)
    values ($1,'2027-01-01') returning id`,
    product.id,
  );
  const rule = () =>
    query(
      `insert into fiscal_regras(perfil_id,classificacao_id,tributo_id,
    operacao,destinatario,uf_destino,condicao,inicio,fim)
    values ($1,$2,$3,'VENDA','TESTE','ZZ','CENARIO','2027-02-01','2027-02-28') returning id`,
      current.id,
      classification.id,
      tax.id,
    );
  const [draft] = await rule();
  const approve = (id) =>
    query(
      "update fiscal_regras set estado='aprovada',fonte='Teste',fundamento='Simulação' where id=$1",
      id,
    );
  await t.test("pendências, fonte obrigatória, contexto e histórico auditável", async () => {
    assert.equal((await resolve("2027-02-01")).situacao, "classificacao_pendente");
    await assert.rejects(approve(draft.id), /vigência/);
    await assert.rejects(query("update fiscal_classificacoes set estado='validado'"), { code: "23514" });
    await query(
      "update fiscal_classificacoes set ncm='00000000',origem='0',fonte='Teste',estado='validado'",
    );
    assert.equal((await resolve("2027-02-01")).situacao, "regra_pendente");
    await assert.rejects(query("update fiscal_regras set estado='aprovada'"), { code: "23514" });
    await approve(draft.id);
    await assert.rejects(approve((await rule())[0].id), { code: "23P01" });
    for (const date of ["2027-02-01", "2027-02-28"]) {
      const result = await resolve(date);
      assert.equal(result.regra, draft.id);
      assert.equal(result.aliquota, null);
      assert.equal(result.calculo_habilitado, false);
    }
    assert.equal((await resolve("2027-02-01", "OUTRO")).regra, null);
    assert.equal((await resolve("2027-03-01")).regra, null);
    const [log] = await query(
      "select * from fiscal_auditoria where versao=$1 and anterior is not null",
      draft.id,
    );
    assert.equal(log.autor, admin.id);
    assert.equal(log.anterior.estado, "pendente");
    assert.equal(log.atual.estado, "aprovada");
    await assert.rejects(query("delete from fiscal_auditoria"), { code: "42501" });
    await query("update fiscal_perfis set fim='2099-12-31' where id=$1", current.id);
    assert.equal((await resolve("2100-01-01")).perfil, null);
  });
  await t.test("compra, custo histórico, estoque, títulos, DRE e cancelamento", async () => {
    assert.deepEqual(await snapshot(), baseline);
    const cancel = (id) =>
      query("select cancelar_venda_integral($1,40,'Teste de cancelamento',false,null)", id);
    await cancel(first.id);
    const cancelled = await snapshot();
    assert.deepEqual([cancelled.estoque, cancelled.valor, cancelled.receber], [10, 110, null]);
    await purchase();
    const second = await sale();
    const after = await snapshot();
    assert.deepEqual([after.estoque, after.valor, after.pagar, after.receber], [18, 198, 220, 40]);
    await cancel(second.id);
    assert.equal((await snapshot()).estoque, 20);
  });
});
