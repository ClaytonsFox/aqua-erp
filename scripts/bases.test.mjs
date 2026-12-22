import { basesFicticias } from "./bases-ficticias.mjs";
import { motorFicticio } from "./motor-ficticio.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { bancoFiscal, concluirMigracoes, dadosFicticios, instanciaFiscal } from "./fiscal-banco.mjs";
import { piracemaFicticia } from "./piracema-ficticia.mjs";

test("3.2 · composição e conciliação", async (t) => {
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
  const { cenarios, dia } = await piracemaFicticia(db);
  const controles = async () => {
    await db.exec("reset role");
    return one(`select (select jsonb_agg(to_jsonb(p) order by id) from produtos p) produtos,
  (select jsonb_agg(to_jsonb(m) order by id) from movimentacoes_estoque m) movimentos,
  (select jsonb_agg(to_jsonb(i) order by id) from itens_venda i) itens,
  (select jsonb_agg(to_jsonb(v) order by id) from vendas v) vendas,
  (select jsonb_agg(to_jsonb(f) order by id) from financeiro f) financeiro,
  dados_relatorios_vendas('mix',current_date,current_date,null,null,null,null,null)-'emitido_em' mix,
  dados_dre_gerencial(current_date,current_date) dre`);
  };
  const antes = await controles();
  const { ids } = await motorFicticio(db, cenarios);
  const [admin, op] = await q("select id from usuarios order by email");
  const login = async (u) => {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claim.sub',$1,false)", u.id);
  };

  const { cfg, criar, revisar, capturar, snaps, venda, compra, fora } = await basesFicticias(
    db,
    cenarios,
    dia,
    ids,
  );
  const valores = {
    mercadoria: "200",
    desconto: "10",
    frete: "10.01",
    seguro: "3",
    despesas: "0",
    embalagem: "0",
  };
  const itens = { [snaps[1]]: "1" };
  const sim = async (m = venda, i = itens, v = valores) =>
    (await one("select simular_bases($1,$2,$3) r", m, JSON.stringify(i), JSON.stringify(v))).r.memoria;
  await t.test("acesso e parecer obrigatório", async () => {
    await login(op);
    for (const f of [
      () => q("select painel_bases()"),
      () => sim(),
      () => revisar(venda),
      () => criar(snaps[0]),
    ])
      await assert.rejects(f(), /restrito/);
    await login(admin);
    assert.equal((await sim()).soma_simulada, null);
    await revisar(venda);
    await revisar(compra);
    await revisar(fora);
    await assert.rejects(revisar(venda), /superado/);
  });
  await t.test("venda mista, componentes por tributo, reduções e créditos separados", async () => {
    const r = await sim();
    assert.equal(r.soma_simulada, "9.90", JSON.stringify(r.bloqueios));
    assert.equal(r.creditos_simulados, "2.00");
    assert.equal(r.atendidos, 2);
    assert.deepEqual(
      r.linhas
        .slice(0, 2)
        .map((l) => l.original)
        .sort(),
      ["100.00", "100.01"],
    );
    const l = r.linhas.find((x) => x.original === "100.00");
    assert.equal(Number(l.ajustada), 80);
    assert.equal(Number(l.reducao_valor), 20);
    assert.equal(Number(l.bruto), 8);
    assert.equal(Number(l.diferido), 4);
    assert.equal(r.linhas[2].credito, null);
    assert.equal((await sim(venda, { [snaps[0]]: "1" })).soma_simulada, "9.90");
    assert.equal((await sim(fora, { [snaps[6]]: "1" })).soma_simulada, "9.90");
  });
  await t.test("compra hipotética de ração e revenda, ordem e reconciliação", async () => {
    const a = await sim(compra, { [snaps[8]]: "1", [snaps[5]]: "1" });
    const b = await sim(compra, { [snaps[5]]: "1", [snaps[8]]: "1" });
    assert.equal(a.soma_simulada, "9.90", JSON.stringify(a.bloqueios));
    assert.deepEqual(a.rateio, b.rateio);
    assert.deepEqual(
      Object.values(a.rateio)
        .map((x) => x.frete)
        .sort(),
      ["5.00", "5.01"],
    );
    assert.equal(a.atendidos, 4);
  });
  await t.test("entradas inválidas, contextos distintos e saldo sem comprovação", async () => {
    await assert.rejects(sim(venda, itens, { ...valores, seguro: null }));
    await assert.rejects(sim(venda, itens, { ...valores, frete: "0.001" }));
    await assert.rejects(sim(venda, { [snaps[6]]: "1" }), /contexto/);
    assert.equal((await sim(venda, { [snaps[9]]: "1" })).soma_simulada, null);
    assert.equal((await sim(venda, itens, { ...valores, desconto: "300" })).soma_simulada, null);
    await assert.rejects(criar(snaps[1], [cfg[0], cfg[0]], venda));
  });
  await t.test("versão, vigência, conflito, histórico e captura antiga", async () => {
    await capturar(cenarios[1]);
    assert.equal((await sim()).soma_simulada, null);
    const nova = await criar(
      snaps[0],
      [{ ...cfg[0], recuperacao: "PENDENTE", credito: null }, cfg[1]],
      venda,
    );
    await revisar(nova);
    await assert.rejects(revisar(venda), /superado/);
    const i = { [snaps[0]]: "1" };
    assert.match(JSON.stringify(await sim(venda, i)), /superado/);
    assert.match(JSON.stringify(await sim(nova, i)), /recuperacao_pendente/);
    const conflito = await criar(snaps[0], cfg, null, 3);
    await revisar(conflito);
    assert.match(JSON.stringify(await sim(conflito, i)), /modelos_conflitantes/);
    const painel = (await one("select painel_bases() r")).r;
    assert.ok(painel.historico.some((h) => h.modelo === venda && h.memoria.soma_simulada === "9.90"));
    await db.exec("reset role");
    await assert.rejects(q("delete from private.memorias_base"), /imutável/);
  });
  await t.test("modelo vencido, percentuais e rateio com pesos distintos", async () => {
    const vencido = await criar(snaps[6], cfg, null, -1);
    await revisar(vencido);
    assert.match(JSON.stringify(await sim(vencido, { [snaps[6]]: "1" })), /fora_da_vigencia/);
    await assert.rejects(criar(snaps[6], [{ ...cfg[0], credito: "100.01" }], fora));
    const r = await sim(compra, { [snaps[5]]: "1", [snaps[8]]: "2" });
    assert.deepEqual(
      Object.values(r.rateio)
        .map((x) => x.frete)
        .sort(),
      ["3.34", "6.67"],
    );
    assert.deepEqual(
      Object.values(r.rateio)
        .map((x) => x.mercadoria)
        .sort(),
      ["133.33", "66.67"],
    );
  });
  if (db.sessao)
    await t.test("duas revisões disputando o mesmo parecer anterior", async () => {
      const modelo = await criar(snaps[6], cfg, fora);
      const a = await db.sessao(),
        b = await db.sessao();
      try {
        for (const c of [a, b]) {
          await c.query("begin");
          await c.query("set local role authenticated");
          await c.query("select set_config('request.jwt.claim.sub',$1,true)", [admin.id]);
        }
        const registrar = (c) =>
          c.query("select revisar_base($1,null,true,'Teste concorrente')", [modelo]);
        await registrar(a);
        const espera = registrar(b).catch((e) => e);
        let bloqueado = false;
        for (let i = 0; i < 100 && !bloqueado; i++) {
          bloqueado = (await one("select cardinality(pg_blocking_pids($1))>0 ok", b.processID)).ok;
          if (!bloqueado) await new Promise((r) => setTimeout(r, 10));
        }
        await a.query("commit");
        assert.ok(bloqueado);
        assert.match((await espera).message, /superado/);
      } finally {
        await a.end();
        await b.end();
      }
    });
  await t.test("integridade operacional e financeira", async () =>
    assert.deepEqual(await controles(), antes),
  );
});
