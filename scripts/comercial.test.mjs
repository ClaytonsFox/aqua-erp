import { basesFicticias } from "./bases-ficticias.mjs";
import { integrarComercial } from "./fiscal-banco.mjs";
import { comercialFicticio } from "./comercial-ficticio.mjs";
import { motorFicticio } from "./motor-ficticio.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { bancoFiscal, concluirMigracoes, dadosFicticios, instanciaFiscal } from "./fiscal-banco.mjs";
import { piracemaFicticia } from "./piracema-ficticia.mjs";

test("3.3 · operações comerciais", async (t) => {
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
  dados_dre_gerencial(current_date,current_date) dre`);
  };

  const { ids } = await motorFicticio(db, cenarios);
  const [admin, op] = await q("select id from usuarios order by email");
  const login = async (u) => {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claim.sub',$1,false)", u.id);
  };

  const b = await basesFicticias(db, cenarios, dia, ids);
  const { venda, fora, compra, pedido, dupla, cfg } = await comercialFicticio(db, cenarios, dia, b);
  const antes = await controles();
  await integrarComercial(db);
  await login(admin);
  const sim = async (m, id, criterio = "VALOR", ant = null) =>
    (await one("select simular_comercial($1,$2,$3,'REVENDA',$4) r", m, id, criterio, ant)).r;
  const ler = async (id) => (await one("select consultar_simulacao($1) r", id)).r;
  const painel = async () => (await one("select painel_comercial() r")).r;
  await t.test("permissões e fechamento das rotas manuais", async () => {
    await login(op);
    await assert.rejects(painel(), /restrito/);
    await assert.rejects(sim(venda, dupla), /restrito/);
    await login(admin);
    await assert.rejects(q("select simular_motor(null,null,'{}',null)"), /permission denied/);
    await assert.rejects(q("select simular_bases(null,'{}','{}')"), /permission denied/);
    assert.ok((await painel()).operacoes.length > 0);
  });
  let inicial;
  await t.test("venda de dois itens mantém preço e desconto, rateia apenas frete", async () => {
    inicial = await sim(venda, dupla);
    const m = inicial.memoria;
    assert.deepEqual(m.bloqueios, []);
    assert.equal(m.mercadorias, "60.00");
    assert.deepEqual(
      Object.values(m.rateio)
        .map((x) => [x.mercadoria, x.desconto, x.frete])
        .sort(),
      [
        ["20.00", "1.00", "1.67"],
        ["40.00", "3.00", "3.34"],
      ],
    );
    assert.equal(m.atendidos, 4);
    assert.ok((await ler(inicial.id)).atual);
  });
  await t.test(
    "compra registrada de ração e revenda com frete, desconto, seguro e despesas",
    async () => {
      const m = (await sim(compra, pedido, "QUANTIDADE")).memoria;
      assert.deepEqual(m.bloqueios, []);
      assert.equal(m.mercadorias, "80.00");
      assert.deepEqual(
        Object.values(m.rateio)
          .map((x) => x.frete)
          .sort(),
        ["2.00", "3.01"],
      );
      assert.equal(m.atendidos, 4);
    },
  );
  await t.test("alevino, juvenil, adulto, misto, filé interestadual, congelado, pendência", async () => {
    for (const n of [0, 1, 2, 6, 7, 9]) {
      const r = await sim(n === 6 ? fora : venda, cenarios[n].venda);
      if (n === 9) assert.equal(r.memoria.soma_simulada, null);
      else {
        assert.deepEqual(r.memoria.bloqueios, []);
        assert.ok(r.memoria.soma_simulada);
      }
      if (n === 1) assert.equal(r.memoria.linhas.length, 4);
    }
  });
  await t.test("tempo de dez revalidações de uma venda de dois itens", async (x) => {
    const inicio = performance.now();
    for (let i = 0; i < 10; i++) assert.ok((await ler(inicial.id)).atual);
    x.diagnostic("10 leituras com revalidação em " + Math.round(performance.now() - inicio) + " ms");
  });
  if (db.sessao)
    await t.test("dois administradores simulando a mesma operação", async () => {
      const a = await db.sessao(),
        b = await db.sessao();
      try {
        for (const c of [a, b]) {
          await c.query("begin");
          await c.query("set local role authenticated");
          await c.query("select set_config('request.jwt.claim.sub',$1,true)", [admin.id]);
        }
        const registrar = (c) =>
          c.query("select simular_comercial($1,$2,'IGUAL',null,$3) r", [venda, dupla, inicial.id]);
        const outra = (await registrar(a)).rows[0].r;
        const espera = registrar(b).catch((e) => e);
        let bloqueado = false;
        for (let i = 0; i < 100 && !bloqueado; i++) {
          bloqueado = (await one("select cardinality(pg_blocking_pids($1))>0 ok", b.processID)).ok;
          if (!bloqueado) await new Promise((r) => setTimeout(r, 10));
        }
        await a.query("commit");
        assert.ok(bloqueado);
        assert.match((await espera).message, /Outra simulação/);
        assert.equal(outra.versao, 2);
        assert.equal((await ler(inicial.id)).atual, false);
        assert.deepEqual((await ler(inicial.id)).memoria, inicial.memoria);
      } finally {
        await a.end();
        await b.end();
      }
    });
  await t.test("regressão comercial e financeira", async () =>
    assert.deepEqual(await controles(), antes),
  );
  await login(admin);
  await t.test("cancelamento e devolução integral invalidam o histórico sem sobrescrever", async () => {
    for (const n of [3, 4]) {
      const id = cenarios[n].venda,
        original = await sim(venda, id);
      assert.ok(original.memoria.soma_simulada);
      await q("select cancelar_venda_integral($1,40,'Teste fictício de retorno',$2,null)", id, n === 3);
      const h = await ler(original.id);
      assert.equal(h.atual, false);
      assert.deepEqual(h.memoria, original.memoria);
      assert.equal((await sim(venda, id, "IGUAL", original.id)).memoria.soma_simulada, null);
    }
  });
  await t.test("divergência monetária em transação descartada e histórico protegido", async () => {
    const hist = (await painel()).historico.find((x) => x.operacao === pedido);
    await db.exec("reset role;begin");
    try {
      await q("update private.compras_revenda set total=total+1 where id=$1", pedido);
      assert.equal((await ler(hist.id)).atual, false);
      assert.equal((await sim(compra, pedido, "VALOR", hist.id)).memoria.soma_simulada, null);
    } finally {
      await db.exec("rollback");
    }
    await db.exec("reset role");
    await assert.rejects(q("delete from private.simulacoes_comerciais"), /imutável/);
    await login(admin);
  });
  await t.test("regra ausente, componente desconhecido, aprovação e conflito", async () => {
    const id = cenarios[5].venda;
    const novo = await b.criar(b.snaps[0], [{ ...cfg[0], condicao: "AUSENTE" }, cfg[1]], venda);
    let r = await sim(novo, id);
    assert.match(JSON.stringify(r.memoria.bloqueios), /Parecer/);
    await b.revisar(novo);
    r = await sim(novo, id, "VALOR", r.id);
    assert.match(JSON.stringify(r.memoria.linhas), /regra_ausente/);
    assert.equal(r.memoria.soma_simulada, null);
    const despesas = await b.criar(b.snaps[0], b.cfg, novo);
    await b.revisar(despesas);
    r = await sim(despesas, id, "VALOR", r.id);
    assert.match(JSON.stringify(r.memoria.bloqueios), /Componente/);
    const conflito = await b.criar(b.snaps[0], cfg, null, 4);
    await b.revisar(conflito);
    r = await sim(conflito, id, "VALOR", r.id);
    assert.match(JSON.stringify(r.memoria.bloqueios), /conflitantes/);
  });
});
