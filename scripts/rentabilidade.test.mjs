import {
  calcular,
  valor,
  ratear,
  ranking,
  soma,
  percentual,
} from "../src/app/empresa/fiscal/margens.ts";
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

test("4.3 · rentabilidade", async (t) => {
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
  const { compra, pedido, venda, fora, dupla } = await comercialFicticio(db, cenarios, dia, b);

  await integrarComercial(db);
  const { cfg } = await custosFicticios(db, cenarios, compra, pedido);

  await integrarCustos(db);

  const custos = await referenciasFicticias(db, cenarios, cfg);

  await db.exec(
    readFileSync(
      new URL("../supabase/migrations/20270224_precificacao_simulada.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(new URL("../supabase/migrations/20270225_rentabilidade.sql", import.meta.url), "utf8"),
  );
  await db.exec(
    readFileSync(new URL("../supabase/migrations/20270226_indicadores.sql", import.meta.url), "utf8"),
  );
  await login(admin);
  for (const n of [0, 1, 2, 6, 7])
    await one(
      "select simular_comercial($1,$2,'VALOR','REVENDA',null)",
      n === 6 ? fora : venda,
      cenarios[n].venda,
    );
  const faixa = { min: "1", max: "2", volume: "2", alvo: "20", desconto: "0" };
  const modeloBase = {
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
  const modelo = (n) => ({ ...modeloBase, lotes: custos[n].memoria.lotes.map((x) => x.id) });
  const plano = (await one("select simular_preco($1,$2,null) r", custos[1].id, modelo(1))).r;
  await db.exec("reset role");
  await db.exec(
    readFileSync(new URL("../supabase/migrations/20270227_intelligence.sql", import.meta.url), "utf8"),
  );
  if (db.nativo) {
    for (const arquivo of [
      "20270228_xml_compras",
      "20270301_conciliacao52",
      "20270302_indicadores521",
      "20270303_conciliacao521",
    ]) {
      await db.exec(
        readFileSync(new URL("../supabase/migrations/" + arquivo + ".sql", import.meta.url), "utf8"),
      );
    }
  }
  const painel = async (grupo = "produto", busca = "", pg = 0, lista = "Vendas") =>
    (await one("select intelligence($1,$1,$2,$3,$4,$5) r", dia, grupo, busca, pg, lista)).r;
  const antes = await controles();
  await login(admin);
  const ler = async () => (await one("select ler_margens($1,$1) r", dia)).r;
  const base = await ler();

  const dados = {};
  const completas = base.vendas.filter((v) => v.tributos);
  assert.equal(completas.length, 5);
  for (const v of completas) {
    const d = (dados[v.id] = {
      validado: "sim",
      fonte: "Boletim fictício",
      canal: "varejo",
      atividade: "Piscicultura",
      vendedor: "Equipe A",
      comissao: "1.01",
      entrega: v.numero === 8 ? "25" : "1",
      comercial: "0.50",
      fixas: "1",
    });
    for (const i of v.itens) {
      d["fase" + i.item] = ["alevino", "juvenil", "adulto"][v.numero - 1] ?? "processado";
      d["especie" + i.item] = i.nome.split(" ")[0];
      d["fixo" + i.item] = i.lotes.some((l) => l.origem === "propria") ? "1.00" : "0";
    }
  }
  const linhas = completas.flatMap((v) => calcular(v, dados[v.id]));
  await t.test("conciliação, produção fixa, revenda, lotes mistos, entrega e prejuízo", () => {
    assert.equal(soma(linhas.map((l) => l.valores.comissao)), 505n);
    assert.ok(linhas.some((l) => l.valores.resultado < 0n));
    assert.ok(linhas.some((l) => l.valores.producaoFixa > 0n));
    assert.equal(ranking(linhas, "procedencia", true).length, 2);
    assert.equal(ranking(linhas, "produto", false).length, 5);
    for (const { valores: a } of linhas)
      assert.equal(
        a.resultado,
        a.receita - a.cmv - a.comercial - a.entrega - a.comissao - a.taxa - a.tributos - a.fixas,
      );
    assert.deepEqual(ratear(101n, [1n, 1n]), [51n, 50n]);
    assert.equal(percentual(-1n, 32n), "−3,13%");
    assert.throws(() => valor(null));
    const v = completas[0],
      d = dados[v.id];
    for (const extra of [
      { retorno: true },
      { status: "cancelada" },
      { tributos: null },
      { comissao_id: "pendente", comissao: null },
    ])
      assert.throws(() => calcular({ ...v, ...extra }, d));
    assert.throws(() => calcular(v, { ...d, entrega: "" }));
  });
  const salvar = "select gravar_margens($1,$1,$2,$3) r";
  const alvo = dados[cenarios[1].venda];
  alvo.plano = plano.id;
  await assert.rejects(one(salvar, dia, base, dados), /incompatível/);
  alvo.vinculo = "Solicitação fictícia nº 1";
  const id = (await one(salvar, dia, base, dados)).r;
  const lerId = async () => (await one("select ler_margens($1,$1,$2) r", dia, id)).r;
  const original = await lerId();
  const ind = original.memoria.indicadores;
  assert.equal(ind.cobertura.Conciliadas.quantidade, 5);
  assert.deepEqual(ind.dre, antes.dre);
  assert.equal(ind.conciliacao["DRE vendas líquidas do período"], ind.cobertura["Elegíveis"].valor);
  assert.equal(ind.conciliacao["Receita conciliada"], ind.cobertura.Conciliadas.valor);
  assert.equal(
    valor(ind.cobertura["Elegíveis"].valor),
    valor(ind.cobertura.Conciliadas.valor) + valor(ind.cobertura.Pendentes.valor),
  );
  assert.equal(
    ind.conciliacao["Resultado estimado"],
    (Number(soma(linhas.map((l) => l.valores.resultado))) / 100).toFixed(2),
  );
  for (const v of completas) {
    const esperado = calcular(v, dados[v.id]);
    const real = ind.vendas[v.id].linhas.map(({ grupo, valores }) => ({
      grupo,
      valores: Object.fromEntries(Object.entries(valores).map(([k, x]) => [k, BigInt(x)])),
    }));
    assert.deepEqual(real, esperado);
  }
  assert.equal(Object.values(ind.vendas[cenarios[1].venda].comparacoes)[0].tipo, "Retrospectiva");
  assert.deepEqual(original.memoria.dados, dados);
  assert.equal(original.memoria.planos[cenarios[1].venda].id, plano.id);
  await assert.rejects(one(salvar, dia, base, dados), /Base alterada/);
  await t.test("4.4 · cobertura, ranking, comparação, filtros e precisão", async () => {
    const x = await painel();
    assert.equal(x.atual, true);
    assert.deepEqual(x.cobertura, ind.cobertura);
    assert.equal(x.mc, ind.conciliacao["Contribuição simulada"]);
    assert.equal(x.resultado, ind.conciliacao["Resultado estimado"]);
    assert.equal(x.ranking.length, 5);
    assert.equal((await painel("procedencia")).ranking.length, 2);
    assert.equal((await painel("atividade", "Piscicultura")).mc, x.mc);
    assert.equal((await painel("produto", "inexistente")).mc, null);
    assert.equal((await painel("produto", "", 0, "Pendentes")).total, 7);
    assert.equal((await painel("produto", "", 1)).pagina, null);
    assert.ok(
      (await painel("produto", "", 0, "Contribuição")).pagina.some((x) =>
        x.detalhe.includes("Retrospectiva"),
      ),
    );
    await assert.rejects(painel("invalido"), /Filtros/);
    await assert.rejects(painel("produto", "", -1), /Filtros/);
  });
  if (db.nativo)
    await t.test(
      "5.2.1 · prova privada, leitura idêntica e invalidação sem alterar o histórico",
      async () => {
        const referencia = await painel();
        const { exemplo } = await import("./xml-ficticio.mjs");
        const nota = await one(
          "select importar_xml51('integrada.xml',$1) r",
          Buffer.from(exemplo(581)).toString("base64"),
        );
        const leitura = await one("select conciliar52($1) r", nota.r.hash);
        assert.equal(leitura.r.apto_real, false);
        assert.equal(leitura.r.definitivo, false);
        assert.deepEqual(await painel(), referencia);
        await assert.rejects(q("select private.assinatura521()"), /permission/);
        await assert.rejects(q("select * from private.provas521"), /permission/);
        await db.exec("reset role");
        assert.equal(
          (
            await one(
              "select assinatura=private.assinatura521() atual from private.provas521 where captura=$1",
              id,
            )
          ).atual,
          true,
        );
        await assert.rejects(db.exec("delete from private.provas521"));
        await db.exec("begin");
        try {
          await q("update produtos set nome=nome||' revisão fictícia' where id=$1", cenarios[1].produto);
          assert.equal(
            (
              await one(
                "select assinatura=private.assinatura521() atual from private.provas521 where captura=$1",
                id,
              )
            ).atual,
            false,
          );
          await login(admin);
          const x = await painel();
          assert.equal(x.atual, false);
          assert.equal(x.mc, null);
          const revisada = await ler();
          const renovada = (await one(salvar, dia, revisada, dados)).r;
          assert.notEqual(renovada, id);
          assert.equal((await painel()).atual, true);
          assert.deepEqual(await lerId(), original);
        } finally {
          await db.exec("rollback");
        }
        await login(admin);
        assert.deepEqual(await painel(), referencia);
      },
    );
  const inicial = await ler();
  if (db.sessao)
    await t.test("dois administradores disputando a mesma versão", async () => {
      const a = await db.sessao(),
        b = await db.sessao();
      try {
        for (const c of [a, b]) {
          await c.query("begin");
          await c.query("set local role authenticated");
          await c.query("select set_config('request.jwt.claim.sub',$1,true)", [admin.id]);
        }
        const registrar = (c) => c.query(salvar, [dia, inicial, dados]);
        const outra = (await registrar(a)).rows[0].r;
        const espera = registrar(b).catch((e) => e);
        let bloqueado = false;
        for (let i = 0; i < 100 && !bloqueado; i++) {
          bloqueado = (await one("select cardinality(pg_blocking_pids($1))>0 ok", b.processID)).ok;
          if (!bloqueado) await new Promise((r) => setTimeout(r, 10));
        }
        await a.query("commit");
        assert.ok(bloqueado);
        assert.match((await espera).message, /Base alterada/);
        assert.ok(outra);
        assert.deepEqual(await lerId(), original);
      } finally {
        await a.end();
        await b.end();
      }
    });

  await t.test("comparação documental por item e restrição temporal", async () => {
    await one("select simular_comercial($1,$2,'VALOR','REVENDA',null)", venda, dupla);
    const obsoleta = await painel();
    assert.equal(obsoleta.atual, false);
    assert.equal(obsoleta.mc, null);
    const nova = await ler(),
      v = nova.vendas.find((x) => x.id === dupla);
    const d = { ...alvo, plano: "", vinculo: "" };
    for (const i of v.itens) {
      const n = i.produto === cenarios[0].produto ? 0 : 7;
      const c = modelo(n);
      c.faixas = [{ ...faixa, volume: n === 0 ? "1" : "2" }];
      const p = (await one("select simular_preco($1,$2,null) r", custos[n].id, c)).r;
      d["plano" + i.item] = p.id;
      d["vinculo" + i.item] = "Prova fictícia " + i.item;
      d["fixo" + i.item] = "0";
      d["especie" + i.item] = i.nome;
      d["fase" + i.item] = "laboratório";
    }
    const id2 = (await one(salvar, dia, nova, { [dupla]: d })).r;
    const m = (await one("select ler_margens($1,$1,$2) r", dia, id2)).r.memoria;
    assert.equal(Object.keys(m.indicadores.vendas[dupla].comparacoes).length, 2);
    assert.deepEqual(await lerId(), original);
  });
  await db.exec("reset role");
  await t.test("volume, cancelamento, devolução e bloqueio de campos ausentes", async () => {
    const v = completas[0],
      d = dados[v.id];
    for (const [mudanca, classe] of [
      [{ status: "cancelada" }, "Canceladas"],
      [{ devolucao: v.total }, "Devolvidas"],
      [{ retorno: true }, "Pendentes"],
    ])
      assert.equal(
        (await one("select private.margem43($1,$2)->>'classe' c", { ...v, ...mudanca }, d)).c,
        classe,
      );
    const inicio = performance.now();
    const r = await one(
      "select count(*)::int n from generate_series(1,1000) g where private.margem43($1::jsonb||jsonb_build_object('numero',g),$2)->>'classe'='Conciliadas'",
      v,
      d,
    );
    assert.equal(r.n, 1000);
    t.diagnostic("1000 cálculos de venda em " + Math.round(performance.now() - inicio) + " ms");
  });
  await login(op);
  await assert.rejects(painel(), /Acesso restrito/);
  await assert.rejects(ler(), /Acesso restrito/);
  await assert.rejects(one(salvar, dia, base, dados), /Acesso restrito/);
  await assert.rejects(one("select * from private.margens"));
  await db.exec("reset role");
  await assert.rejects(db.exec("delete from private.margens"));
  await login(admin);
  assert.deepEqual(await controles(), antes);
});
