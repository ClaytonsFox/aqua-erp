import { custosFicticios } from "./custos-ficticios.mjs";
import { integrarCustos } from "./fiscal-banco.mjs";
import { basesFicticias } from "./bases-ficticias.mjs";
import { integrarComercial } from "./fiscal-banco.mjs";
import { comercialFicticio } from "./comercial-ficticio.mjs";
import { motorFicticio } from "./motor-ficticio.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { bancoFiscal, concluirMigracoes, dadosFicticios, instanciaFiscal } from "./fiscal-banco.mjs";
import { piracemaFicticia } from "./piracema-ficticia.mjs";

test("4.1 · composição gerencial", async (t) => {
  const db =
    process.env.FISCAL_PG_LOCAL === "1"
      ? await (await import("./fiscal-postgres.mjs")).postgresFiscal()
      : instanciaFiscal();
  t.after(() => db.close());
  const q = async (sql, ...args) => (await db.query(sql, args)).rows;
  const one = async (...args) => (await q(...args))[0];
  await bancoFiscal(db, true);
  await concluirMigracoes(db, true);
  assert.equal((await q("select id from produtos")).length, 0);
  await dadosFicticios(db);
  const { cenarios, dia } = await piracemaFicticia(db, true);
  const controles = async () => {
    await db.exec("reset role");
    return one(`select (select jsonb_agg(to_jsonb(p) order by id) from produtos p) produtos,
  (select jsonb_agg(to_jsonb(m) order by id) from movimentacoes_estoque m) movimentos,
  (select jsonb_agg(to_jsonb(i) order by id) from itens_venda i) itens,
  (select jsonb_agg(to_jsonb(v) order by id) from vendas v) vendas,
  (select jsonb_agg(to_jsonb(f) order by id) from financeiro f) financeiro,
  dados_relatorios_vendas('mix',current_date,current_date,null,null,null,null,null)-'emitido_em' mix,
  (select jsonb_agg(to_jsonb(l) order by id) from perdas_operacionais l) perdas,dados_dre_gerencial(current_date,current_date) dre`);
  };

  const { ids } = await motorFicticio(db, cenarios);
  const [admin, op] = await q("select id from usuarios order by email");
  const login = async (u) => {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claim.sub',$1,false)", u.id);
  };

  const b = await basesFicticias(db, cenarios, dia, ids);
  const { compra, pedido } = await comercialFicticio(db, cenarios, dia, b);

  await integrarComercial(db);
  const { prod, cfg } = await custosFicticios(db, cenarios, compra, pedido);
  const antes = await controles();
  await integrarCustos(db);
  const painel = async (id) => (await one("select painel_custos_gerenciais($1) r", id)).r;
  const salvar = async (c = cfg, ant = null, id = prod) =>
    (
      await one(
        "select registrar_custo_gerencial($1,$2,'Cenário fictício de custos',$3) r",
        id,
        JSON.stringify(c),
        ant,
      )
    ).r;
  await login(op);
  await assert.rejects(painel(prod), /restrito/);
  await assert.rejects(salvar(), /restrito/);
  await login(admin);
  const a = await salvar();
  await t.test("origens, desperdício, mortalidade e conciliação dos lotes", async () => {
    assert.deepEqual(a.memoria.pendencias, []);
    const [p, r, x] = a.memoria.lotes;
    assert.equal(p.perdida, "1.000");
    assert.equal(x.perdida, "0.500");
    assert.equal(p.total, "49.26");
    assert.equal(x.total, "30.75");
    assert.equal(p.producao.racao, "20.01");
    assert.equal(x.producao.racao, "12.00");
    assert.equal(p.medidas.unidade, "12.31500000");
    assert.equal(p.medidas.kg, "98.52000000");
    assert.equal(p.medidas.embalagem, "1231.50000000");
    assert.equal(r.total, "50.00");
    assert.equal(a.memoria.resumo.length, 3);
  });
  await t.test("classificação explícita sem alterar categoria", async () => {
    for (const [n, classe] of [
      [0, "alevino"],
      [2, "adulto"],
    ]) {
      const h = await salvar({ ...cfg, classe }, null, cenarios[n].produto);
      assert.equal(h.memoria.config.classe, classe);
      assert.equal(h.memoria.categoria, n === 0 ? "alevinos" : "peixe_vivo_engorda");
    }
  });
  await t.test("versão, segregação e duplicidade", async () => {
    await assert.rejects(salvar(), /alterada/);
    const dup = structuredClone(cfg);
    dup.producao.indiretas.fonte = cfg.producao.energia.fonte;
    await assert.rejects(salvar(dup, a.id), /duplicada/);
    const b = await salvar({ ...cfg, perdas: "segregar" }, a.id);
    assert.equal(b.memoria.lotes[0].segregado, "9.85");
    assert.deepEqual((await painel(prod)).historico[1], a);
    const c = await salvar({ ...cfg, producao: {} }, b.id);
    assert.equal(c.memoria.resumo, null);
    assert.equal((await painel(null)).produtos.find((p) => p.id === prod).classe, "juvenil");
  });
  await t.test("aquisição com custo incorporado sem compensar créditos", async () => {
    const r = await salvar(
      { ...cfg, classe: "nao_aplicavel", producao: {}, fatores: {} },
      null,
      cenarios[8].produto,
    );
    const l = r.memoria.lotes.find((l) => l.compra === pedido);
    assert.equal(l.total, "21.25");
    assert.equal(l.aquisicao.tributos.length, 2);
    assert.equal(l.aquisicao.tributos[0].credito, "0.22");
    assert.equal(l.medidas.kg, null);
  });
  await t.test("procedência sem comprovação bloqueia resumo", async () => {
    const r = await salvar({ ...cfg, producao: {} }, null, cenarios[9].produto);
    assert.equal(r.memoria.resumo, null);
  });
  await db.exec("reset role");
  await t.test("perda não alocada e lote sem rendimento bloqueiam comparação", async () => {
    await db.exec("begin");
    try {
      const { id } = await one(
        "select registrar_perda_operacional(gen_random_uuid(),$1,null,'Teste 41','mortalidade','Exercício sem rendimento',now(),4,null,null) id",
        prod,
      );
      const { movimento_id } = await one("select movimento_id from perdas_operacionais where id=$1", id);
      const anterior = (await painel(prod)).historico[0];
      const h = await salvar(cfg, anterior.id);
      assert.equal(h.memoria.resumo, null);
      assert.match(JSON.stringify(h.memoria.pendencias), /Perda sem alocação/);
      await q(
        "select alocar_procedencia($1,$2)",
        movimento_id,
        JSON.stringify([{ lote: a.memoria.lotes[1].id, quantidade: 4 }]),
      );
      const { id: outro } = await one(
        "select registrar_perda_operacional(gen_random_uuid(),$1,null,'Teste 41','outros','Sem rendimento',now(),2.5,null,null) id",
        prod,
      );
      const x = await one("select movimento_id from perdas_operacionais where id=$1", outro);
      await q(
        "select alocar_procedencia($1,$2)",
        x.movimento_id,
        JSON.stringify([{ lote: a.memoria.lotes[2].id, quantidade: 2.5 }]),
      );
      const fim = await salvar(cfg, h.id);
      assert.equal(fim.memoria.resumo, null);
      assert.equal(fim.memoria.lotes[2].medidas, null);
      assert.match(JSON.stringify(fim.memoria.pendencias), /Sem quantidade aproveitável/);
    } finally {
      await db.exec("rollback");
    }
  });
  await t.test("desempate estável em meio centavo e reconciliação", async () => {
    for (const pesos of [
      { b: "3", a: "5" },
      { a: "5", b: "3" },
    ]) {
      const { r } = await one(
        "select private.ratear_base($1,$2) r",
        JSON.stringify({ alimento: "5.00", energia: "3.00" }),
        JSON.stringify(pesos),
      );
      assert.deepEqual(r, {
        a: { alimento: "3.13", energia: "1.88" },
        b: { alimento: "1.87", energia: "1.12" },
      });
    }
  });
  await t.test("precisão e fatores explícitos por unidade", async () => {
    const med = async (u, f = {}) =>
      (await one("select private.medidas_custo(1,3,$1,$2) r", u, JSON.stringify(f))).r;
    assert.equal((await med("milheiro")).unidade, "0.00033333");
    assert.equal((await med("unidade")).centena, "33.33333333");
    assert.equal((await med("kg")).unidade, null);
    assert.equal((await med("saco")).embalagem, "0.33333333");
    await assert.rejects(med("kg", { kg: "2" }));
    await assert.rejects(med("unidade", { kg: "0" }));
    await assert.rejects(q("delete from private.custos_gerenciais"), /imutável/);
  });
  await t.test(
    "integridade de operações, perdas, custos, estoque, preços, margens, financeiro e DRE",
    async () => assert.deepEqual(await controles(), antes),
  );
});
