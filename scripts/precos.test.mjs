import { readFileSync } from "node:fs";
import { referenciasFicticias } from "./precos-ficticios.mjs";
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

test("4.2 · preços simulados", async (t) => {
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
  (select jsonb_agg(to_jsonb(l) order by id) from perdas_operacionais l) perdas,(select jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text) from comissoes_vendas_app c) comissoes,
(select jsonb_agg(to_jsonb(f) order by to_jsonb(f)::text) from produto_faixas_preco f) faixas,
dados_dre_gerencial(current_date,current_date) dre`);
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
  const { cfg } = await custosFicticios(db, cenarios, compra, pedido);

  await integrarCustos(db);

  const custos = await referenciasFicticias(db, cenarios, cfg);
  const antes = await controles();
  await db.exec(
    readFileSync(
      new URL("../supabase/migrations/20270224_precificacao_simulada.sql", import.meta.url),
      "utf8",
    ),
  );
  const painel = async (n) => (await one("select painel_precos($1) r", cenarios[n].produto)).r;
  const sim = async (n, c, prev) =>
    (
      await one(
        "select simular_preco($1,$2,$3) r",
        custos[n].id,
        JSON.stringify(c),
        prev === undefined ? ((await painel(n)).historico[0]?.id ?? null) : prev,
      )
    ).r;
  const conferir = async (id) => (await one("select conferir_preco($1) ok", id)).ok;
  const faixa = { min: "1", max: "2", volume: "2", alvo: "20", desconto: "0" };
  const base = {
    nome: "Varejo fictício",
    canal: "varejo",
    medida: "unidade",
    inicio: dia,
    fim: dia,
    referencia: "reposicao",
    informado: "10",
    fonte: "Cotação fictícia HML42",
    fonte_tributos: "Teste HML42",
    validado: true,
    tributos_validados: true,
    sem_duplicidade: true,
    logistica_tipo: "entrega",
    fixas_tipo: "comerciais",
    metodo: "margem",
    comissao_pct: "2",
    comercial_pct: "3",
    tributos_pct: "5",
    comissao: "1",
    logistica: "2",
    comercial: "1",
    fixas: "2",
    milheiro: "0",
    faixas: [faixa],
  };
  const modelo = (n) => ({ ...base, lotes: custos[n].memoria.lotes.map((x) => x.id) });
  await login(op);
  await assert.rejects(painel(1), /restrito/);
  await assert.rejects(sim(1, modelo(1), null), /restrito/);
  await login(admin);
  let inicial;
  await t.test("margem, markup e contribuição com custo de reposição documentado", async () => {
    inicial = await sim(1, modelo(1));
    const m = inicial.memoria;
    assert.deepEqual(m.pendencias, []);
    assert.equal(m.completo, true);
    const x = m.linhas[0];
    assert.equal(x.sugerido, "18.58");
    assert.equal(x.zero, "13.34");
    assert.equal(x.equilibrio, "14.45");
    assert.equal(x.limite, "28.20");
    for (const [metodo, valor] of [
      ["markup", "17.34"],
      ["contribuicao", "17.15"],
    ]) {
      const y = await sim(1, { ...modelo(1), metodo });
      assert.equal(y.memoria.linhas[0].sugerido, valor);
    }
    assert.ok(await conferir(inicial.id));
    await assert.rejects(sim(1, modelo(1), null), /alterado/);
  });
  await t.test("alevino, juvenil, adulto, filé, congelado e ração com seleção explícita", async () => {
    for (const n of [0, 1, 2, 6, 7, 8]) {
      const r = await sim(n, { ...modelo(n), referencia: "historico" });
      assert.deepEqual(r.memoria.pendencias, [], String(n) + JSON.stringify(r.memoria.pendencias));
      assert.ok(r.memoria.completo);
    }
    for (const referencia of ["medio", "projetado", "periodo", "producao"]) {
      const r = await sim(1, {
        ...modelo(1),
        de: dia,
        ate: dia,
        referencia,
        lotes: referencia === "producao" ? [modelo(1).lotes[0]] : modelo(1).lotes,
      });
      assert.ok(r.memoria.completo, JSON.stringify(r.memoria.pendencias));
    }
  });
  await t.test("parâmetros ausentes, duplicidade, faixas sobrepostas e descontos", async () => {
    for (const patch of [
      { lotes: [] },
      { lotes: [...modelo(1).lotes, modelo(1).lotes[0]] },
      { tributos_pct: null },
      { tributos_validados: false },
      { fonte: "" },
      { logistica_tipo: "compra" },
      { validado: false },
      { sem_duplicidade: false },
      { fim: "2001-01-01" },
      { comercial: "" },
      { informado: null },
    ]) {
      assert.equal((await sim(1, { ...modelo(1), ...patch })).memoria.completo, false);
    }
    assert.equal((await sim(8, { ...modelo(8), medida: "kg" })).memoria.completo, false);
    await assert.rejects(
      sim(1, { ...modelo(1), faixas: [faixa, { ...faixa, min: "2" }] }),
      /sobrepostas/,
    );
    const r = await sim(1, {
      ...modelo(1),
      canal: "atacado",
      milheiro: "10",
      faixas: [
        { ...faixa, desconto: "50" },
        { ...faixa, min: "3", max: "5", volume: "4" },
      ],
    });
    assert.ok(r.memoria.linhas[0].abaixo_zero);
    assert.equal(Number(r.memoria.linhas[1].comissao_milheiro), 0.04);
  });
  await db.exec("reset role");
  await t.test("conversões, precisão e segurança do histórico", async () => {
    const x = inicial.memoria.linhas[0].tabela;
    assert.equal(x.centena, "1858.00000000");
    assert.equal(x.milheiro, "18580.00000000");
    assert.equal(x.kg, "148.64000000");
    assert.equal(x.embalagem, "1858.00000000");
    await assert.rejects(q("delete from private.cenarios_preco"), /imutável/);
  });
  await t.test(
    "devolução integral libera só a saída original e invalida referência anterior",
    async () => {
      await db.exec("begin");
      try {
        const old = await sim(3, modelo(3));
        assert.equal(Number(old.memoria.saldo), 8);
        await q(
          "select cancelar_venda_integral($1,40,'Exercício de devolução',true,null)",
          cenarios[3].venda,
        );
        const apos = await painel(3);
        assert.equal(apos.lotes.length, 2);
        assert.equal(
          apos.lotes.reduce((s, x) => s + Number(x.disponivel), 0),
          10,
        );
        assert.equal(await conferir(old.id), false);
        assert.deepEqual(apos.historico[0].memoria, old.memoria);
      } finally {
        await db.exec("rollback");
      }
    },
  );
  await t.test("transferência com saída e entrada não duplica o saldo original", async () => {
    await db.exec("begin");
    try {
      const n = 4,
        id = cenarios[n].produto,
        lot = modelo(n).lotes[0];
      const mover = async (tipo) =>
        (
          await one(
            "insert into movimentacoes_estoque(produto_id,tipo,quantidade,custo_unitario,origem) values($1,$2,1,10,'Transferência fictícia') returning id",
            id,
            tipo,
          )
        ).id;
      const saida = await mover("saida");
      await q("select alocar_procedencia($1,$2)", saida, JSON.stringify([{ lote: lot, quantidade: 1 }]));
      await mover("entrada");
      const p = await painel(n);
      assert.equal(
        p.lotes.reduce((s, x) => s + Number(x.disponivel), 0),
        8,
      );
      assert.ok(p.lotes.at(-1).inseguro);
      assert.equal((await sim(n, modelo(n))).memoria.completo, false);
    } finally {
      await db.exec("rollback");
    }
  });
  await t.test("precisão em meio centavo e conversão sem fator de milheiro", async () => {
    const t = { ...faixa, volume: "1", alvo: "0" };
    const c = {
      ...base,
      comissao_pct: "0",
      tributos_pct: "0",
      comercial_pct: "0",
      fixas: "0",
      comissao: "0",
      comercial: "0",
      logistica: "0",
    };
    const linha = async (config) =>
      (
        await one(
          "select private.faixa_preco($1,$2,1.005,$3,10) r",
          JSON.stringify(config),
          JSON.stringify(t),
          JSON.stringify({ unidade: "1" }),
        )
      ).r;
    assert.equal((await linha(c)).sugerido, "1.01");
    assert.equal((await linha({ ...c, medida: "milheiro" })).sugerido, undefined);
  });
  await t.test("integridade de preços, custos, estoque, margens, perdas, financeiro e DRE", async () =>
    assert.deepEqual(await controles(), antes),
  );
});
