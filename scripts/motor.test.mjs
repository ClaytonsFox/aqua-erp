import { motorFicticio } from "./motor-ficticio.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { bancoFiscal, concluirMigracoes, dadosFicticios, instanciaFiscal } from "./fiscal-banco.mjs";
import { piracemaFicticia } from "./piracema-ficticia.mjs";

test("3.1 · motor isolado", async (t) => {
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
  const { cenarios } = await piracemaFicticia(db);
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
  const { modelo, cfg, regras, capturar } = await motorFicticio(db, cenarios);
  const [admin, op] = await q("select id from usuarios order by email");
  const login = async (u) => {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claim.sub',$1,false)", u.id);
  };
  await login(admin);

  const [simples, misto] = cenarios;
  const entradas = (c) =>
    Object.fromEntries(c.alocacoes.map((a) => [a.lote, { valor: "100", unitario: "100" }]));
  const sim = async (id, c = simples, lote = null, e = entradas(c)) =>
    (await one("select simular_motor($1,$2,$3,$4) r", id, modelo, JSON.stringify(e), lote)).r.memoria;
  if (db.sessao)
    for (const isolamento of ["read committed", "repeatable read"])
      await t.test("duas capturas simultâneas · " + isolamento, async () => {
        const a = await db.sessao(),
          b = await db.sessao();
        try {
          for (const c of [a, b]) {
            await c.query("begin isolation level " + isolamento);
            await c.query("set local role authenticated");
            await c.query("select set_config('request.jwt.claim.sub',$1,true)", [admin.id]);
          }
          const gravar = async (c) =>
            (
              await c.query("select registrar_consulta_fiscal($1,'venda') r", [
                JSON.stringify(cenarios[4].p),
              ])
            ).rows[0].r.registro;
          const inicial = await gravar(a);
          const espera = gravar(b).catch((e) => e);
          let bloqueado = false;
          for (let i = 0; i < 100 && !bloqueado; i++) {
            bloqueado = (await one("select cardinality(pg_blocking_pids($1))>0 ok", b.processID)).ok;
            if (!bloqueado) await new Promise((r) => setTimeout(r, 10));
          }
          await a.query("commit");
          const fim = await espera;
          assert.ok(bloqueado);
          if (isolamento === "read committed") {
            assert.equal(fim.anterior, inicial.id);
            assert.equal(fim.versao, inicial.versao + 1);
            await b.query("commit");
          } else assert.equal(fim.code, "40001");
        } finally {
          await a.end();
          await b.end();
        }
      });
  const id = await capturar(simples);
  await t.test("permissões e bloqueio sem cobertura", async () => {
    await login(op);
    await assert.rejects(sim(id), /restrito/);
    await assert.rejects(q("select painel_motor()"), /restrito/);
    await assert.rejects(
      q("select configurar_motor('VENDA',$1,'Modelo inválido',null)", JSON.stringify(cfg)),
      /restrito/,
    );
    await login(admin);
    await assert.rejects(q("select * from private.motor_simulacoes"));
    const m = await sim(id);
    assert.equal(m.total_simulado, null);
    assert.equal(m.tributos[1].motivo, "snapshot_ausente");
  });
  await capturar(simples, 1);
  await t.test("venda simples, zero confirmado e base ausente", async () => {
    const m = await sim(id);
    assert.equal(m.total_simulado, "1.01", JSON.stringify(m.tributos));
    assert.ok(m.tributos[1].linhas[0].zero_confirmado);
    assert.equal((await sim(id, simples, null, {})).total_simulado, null);
  });
  await t.test("venda mista, fração e arredondamento por tributo", async () => {
    const a = await capturar(misto);
    await capturar(misto, 1);
    const m = await sim(a, misto);
    assert.equal(m.total_simulado, "4.57");
    assert.equal(m.atendidos, 2);
    const l = misto.alocacoes[0].lote;
    const parcial = await sim(a, misto, l, { [l]: entradas(misto)[l] });
    assert.equal(parcial.total_simulado, null);
    assert.equal(parcial.tributos[0].linhas.length, 1);
    await assert.rejects(sim(a, simples));
  });
  await t.test("documentação, conflitos, nulo, parecer, ausência e obsolescência", async () => {
    for (const [cond, esperado] of [
      ["NULA", "aliquota_nao_informada"],
      ["DUPLA", "regras_conflitantes"],
      ["AUSENTE", "regra_ausente"],
    ]) {
      const m = await sim(await capturar(simples, 0, cond));
      assert.equal(m.total_simulado, null);
      assert.ok(m.tributos[0].linhas[0].motivos.includes(esperado));
      if (cond === "NULA") assert.ok(m.tributos[0].linhas[0].motivos.includes("parecer_pendente"));
    }
    assert.equal((await sim(id)).tributos[0].motivo, "evidencia_desatualizada");
    const saldo = cenarios[9];
    assert.match(JSON.stringify(await sim(await capturar(saldo), saldo)), /pendencia_documental/);
  });
  await t.test("versões imutáveis e revisão exata", async () => {
    const m = (await one("select prontidao_fiscal() r")).r.regras.find((x) => x.id === regras[0]);
    const rev = (anterior) =>
      q("select registrar_parecer_fiscal($1,'Parecer fictício',true,$2,$3)", m.id, m.revisao, anterior);
    await assert.rejects(rev(null), /alterado/);
    await q("update fiscal_matriz set fim=current_date+1 where id=$1", m.id);
    await assert.rejects(rev(m.parecer_id), /alterado/);
    await q(
      "select configurar_motor('VENDA',$1,'Nova versão fictícia',$2)",
      JSON.stringify(cfg),
      modelo,
    );
    await assert.rejects(sim(id), /substituído/);
    await db.exec("reset role");
    await assert.rejects(q("delete from private.motor_simulacoes"));
    assert.equal((await one("select painel_motor() r")).r.modelos.length, 2);
  });
  await db.exec("reset role");
  await t.test("precisão decimal, redução e diferimento", async () => {
    for (const [metodo, v] of [
      ["MEIO_PAR", "1.00"],
      ["TRUNCAR", "1.00"],
      ["MEIO_ACIMA", "1.01"],
    ])
      assert.equal(
        (await one("select private.motor_decimal(100,1.005,null,null,'DIRETO',$1)->>'valor' v", metodo))
          .v,
        v,
      );
    assert.equal(
      (await one("select private.motor_decimal(100,10,20,50,'AMBOS','MEIO_PAR')->>'valor' v")).v,
      "4.00",
    );
  });
  await t.test(
    "produtos, custos, preços, estoque, vendas, títulos, margens e DRE preservados",
    async () => assert.deepEqual(await controles(), antes),
  );
});
