import test from "node:test";
import assert from "node:assert/strict";
import {
  bancoFiscal,
  concluirMigracoes,
  integrarFiscal,
  dadosFicticios,
  instanciaFiscal,
} from "./fiscal-banco.mjs";
import { piracemaFicticia } from "./piracema-ficticia.mjs";

for (const legado of [false, true])
  test("2.4 · " + (legado ? "atualização com operações anteriores" : "instalação vazia"), async (t) => {
    const db =
      process.env.FISCAL_PG_LOCAL === "1"
        ? await (await import("./fiscal-postgres.mjs")).postgresFiscal()
        : instanciaFiscal();
    t.after(() => db.close());
    const q = async (sql, ...args) => (await db.query(sql, args)).rows;
    const one = async (...args) => (await q(...args))[0];
    await bancoFiscal(db, true);
    await concluirMigracoes(db, !legado);
    assert.equal((await q("select id from produtos")).length, 0);
    await dadosFicticios(db);
    const { cenarios, propria, regra, dia } = await piracemaFicticia(db);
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
    if (legado) await integrarFiscal(db);
    const [admin, op, inativo] = await q("select id from usuarios order by email");
    const login = async (u) => {
      await db.exec("set role authenticated");
      await q("select set_config('request.jwt.claim.sub',$1,false)", u.id);
    };
    await login(admin);
    const capturar = async (p, m = "venda") =>
      (await one("select registrar_consulta_fiscal($1,$2) r", JSON.stringify(p), m)).r;
    const painel = async () => (await one("select prontidao_fiscal() r")).r;
    const parecer = async (confirmado) => {
      const m = (await painel()).regras.find((m) => m.id === propria);
      return q(
        "select registrar_parecer_fiscal($1,'Teste fictício de parecer',$2,$3,$4)",
        propria,
        confirmado,
        m.revisao,
        m.parecer_id,
      );
    };
    const [tilapia, lambari, pacu, tambacu, carpa] = cenarios;
    await t.test("segurança da captura, parecer e relatório", async () => {
      for (const u of [op, inativo]) {
        await login(u);
        await assert.rejects(capturar(tilapia.p), /restrito/);
        await assert.rejects(painel(), /restrito/);
        await assert.rejects(parecer(true), /restrito/);
      }
      await db.exec("set role anon");
      await assert.rejects(painel(), /permission denied/);
      await login(admin);
      await assert.rejects(q("select * from private.fiscal_snapshots"), /permission denied/);
      await assert.rejects(q("delete from private.fiscal_snapshots"), /permission denied/);
      await assert.rejects(capturar({ ...tilapia.p, data: "2001-01-01" }), /divergente/);
      await assert.rejects(capturar({ ...tilapia.p, operacao: "COMPRA" }), /compatível|registrada/);
      assert.equal((await painel()).consultas.length, 0);
    });
    for (const c of cenarios)
      await t.test(c.nome, async () => {
        const r = await capturar(c.p);
        assert.equal(r.registro.data_operacao, dia);
        assert.equal(r.registro.data_referencia, dia);
        assert.equal(r.registro.versao, 1);
        assert.equal(r.calculo_habilitado, false);
        if (c.origens === "?") {
          assert.equal(r.situacao, "pendente");
          return;
        }
        assert.equal(r.situacao, "aplicavel");
        assert.deepEqual(
          r.fracoes.map((f) => f.procedencia),
          Array.from(c.origens, (x) => (x === "P" ? "propria" : "terceiros")),
        );
        for (const f of r.fracoes)
          for (const k of ["aliquota", "reducao", "diferimento", "cfop", "cbenef"])
            assert.equal(f.regras[0][k], null);
      });
    await t.test("data de hipótese, operação efetiva e horário de captura distintos", async () => {
      const r = await capturar({ ...lambari.p, data: "2001-01-01" }, "hipotese");
      assert.equal(r.registro.data_operacao, dia);
      assert.equal(r.registro.data_referencia, "2001-01-01");
      assert.equal(r.registro.modo, "hipotese");
      assert.ok(r.registro.simulado_em);
      const z = await capturar(
        { ...lambari.p, saida: null, lote: lambari.alocacoes[0].lote, finalidade: "REVENDA", data: dia },
        "hipotese",
      );
      assert.equal(z.registro.data_operacao, null);
      assert.equal((await painel()).sem_consulta.length, 0);
    });
    await t.test("versões de evidências e detecção de alteração posterior", async () => {
      const first = (await painel()).consultas.find((x) => x.parametros.saida === tilapia.p.saida);
      assert.equal(first.alterada, false);
      const a = tilapia.alocacoes[0];
      await q(
        "select finalidade_fiscal($1,$2,'RETORNO','Nova evidência de teste',$3,0)",
        tilapia.p.saida,
        a.lote,
        a.instante,
      );
      assert.equal((await painel()).consultas.find((x) => x.id === first.id).alterada, true);
      const nova = await capturar(tilapia.p);
      assert.equal(nova.registro.anterior, first.id);
      assert.equal(nova.registro.versao, 2);
      assert.equal(nova.situacao, "ausente");
      const h = await painel();
      const anterior = h.consultas.find((x) => x.id === first.id);
      assert.deepEqual(anterior.evidencia, first.evidencia);
      assert.notEqual(
        anterior.evidencia.lotes[0].finalidade.versao,
        h.consultas[0].evidencia.lotes[0].finalidade.versao,
      );
      await db.exec("reset role");
      await assert.rejects(q("update private.fiscal_snapshots set evidencia='{}'"), /imutável/);
      await login(admin);
    });
    await t.test("risco contábil, conflitos, pendências e regressão integral", async () => {
      const r = await painel();
      assert.equal(r.produtos.filter((p) => !p.classificado).length, 1);
      assert.equal(r.lotes_pendentes.length, 2);
      assert.equal(r.perfis.filter((p) => !p.completo).length, 1);
      assert.equal(r.regras.filter((x) => x.confirmada).length, 0);
      await parecer(true);
      assert.equal((await painel()).regras.filter((x) => x.confirmada).length, 1);
      await parecer(false);
      assert.equal((await painel()).regras.filter((x) => x.confirmada).length, 0);
      await regra("terceiros");
      assert.equal((await capturar(pacu.p)).situacao, "conflitante");
      assert.deepEqual(await controles(), antes);
      await login(admin);
    });
    await t.test("devolução e cancelamento preservam a evidência anterior", async () => {
      for (const c of [tambacu, carpa]) {
        const snapshot = (await painel()).consultas.find((x) => x.parametros.saida === c.p.saida);
        await q(
          "select cancelar_venda_integral($1,40,'Exemplo fictício',$2,null)",
          c.venda,
          c === tambacu,
        );
        const r = await capturar(c.p);
        assert.equal(r.motivo, "saida_estornada");
        assert.equal(r.registro.anterior, snapshot.id);
        assert.deepEqual(
          (await painel()).consultas.find((x) => x.id === snapshot.id).evidencia,
          snapshot.evidencia,
        );
      }
    });
  });
