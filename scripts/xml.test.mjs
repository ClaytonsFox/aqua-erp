import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { bancoFiscal, concluirMigracoes, dadosFicticios } from "./fiscal-banco.mjs";
import { postgresFiscal } from "./fiscal-postgres.mjs";
import { exemplo } from "./xml-ficticio.mjs";

// XMLTABLE depende do libxml nativo, sem emulação no PGlite.
test(
  "5.1 · NF-e de compras em PostgreSQL descartável",
  { skip: process.env.FISCAL_PG_LOCAL !== "1" },
  async (t) => {
    const db = await postgresFiscal();
    t.after(() => db.close());
    await bancoFiscal(db, true);
    await concluirMigracoes(db, true);
    await dadosFicticios(db);
    await db.exec(
      readFileSync(new URL("../supabase/migrations/20270228_xml_compras.sql", import.meta.url), "utf8"),
    );
    const q = async (sql, ...args) => (await db.query(sql, args)).rows;
    const one = async (...args) => (await q(...args))[0].r;
    const users = await q("select id from usuarios order by email");
    const login = async (i, c = db) => {
      await c.query("set role authenticated");
      await c.query("select set_config('request.jwt.claim.sub',$1,false)", [users[i].id]);
    };
    const enviar = async (x, c = db, nome = "teste.xml") =>
      (await c.query("select importar_xml51($1,$2) r", [nome, Buffer.from(x).toString("base64")]))
        .rows[0].r;
    const ler = (id) => one("select central_xml51(p_id=>$1,p_original=>true) r", id);
    const controles = () =>
      one(
        "select jsonb_build_array((select jsonb_agg(to_jsonb(p)) from produtos p),(select jsonb_agg(to_jsonb(m)) from movimentacoes_estoque m),(select jsonb_agg(to_jsonb(f)) from financeiro f),(select jsonb_agg(to_jsonb(v)) from vendas v),dados_dre_gerencial(current_date,current_date)) r",
      );
    await login(0);
    const antes = await controles();
    const original = "\uFEFF" + exemplo();
    const doc = await enviar(original);
    await t.test(
      "bytes, BOM, hash, identidade, nfeProc, versão, nulos, extensões e valores exatos",
      async () => {
        assert.equal(doc.evento, "Lido");
        const h = await ler(doc.id);
        assert.equal(h.autor, users[0].id);
        assert.ok(h.integro);
        assert.equal(h.hash, createHash("sha256").update(original).digest("hex"));
        assert.deepEqual(Buffer.from(h.original, "base64"), Buffer.from(original));
        const a = h.dados;
        assert.equal(a.autenticidade, "Não verificada");
        assert.equal(a.versao, "4.00");
        assert.ok(a.campos_totais.some((x) => x.campo === "vNF" && x.valor === "26.00"));
        assert.equal(a.emitente, "Alimentos Fictícios & Cia");
        assert.equal(a.itens[0].quantidade, "2.5000");
        assert.equal(a.itens[0].desconto, null);
        assert.equal(a.itens[0].tributos[1].valor, "0.00");
        assert.equal((await enviar(exemplo(2, "Outro", false))).evento, "Lido");
      },
    );
    await t.test("duplicidade por bytes e chave divergente em quarentena", async () => {
      assert.equal((await enviar(original)).evento, "Duplicado");
      const conflito = await enviar(exemplo(1, "Retificação"));
      assert.equal(conflito.evento, "Conflito");
      assert.equal((await ler(doc.id)).conflito, true);
      assert.equal((await ler(conflito.id)).historico.length, 3);
      assert.equal((await one("select central_xml51('Alimentos','Conflito') r")).total, 2);
    });
    await t.test("ausência de campos, chave e totais incoerentes", async () => {
      for (const x of [
        exemplo(3).replace(/<dest>.*<\/dest>/, ""),
        exemplo(4).replace('Id="NFe', 'Id="Foo'),
        exemplo(5).replace("25.00", "21.00"),
        exemplo(6).replace(">6</nNF>", ">9</nNF>"),
      ]) {
        assert.equal((await enviar(x)).evento, "Pendente");
      }
    });
    await t.test(
      "XML malformado, entidades, instruções, profundidade, lote incompatível e limites",
      async () => {
        for (const x of [
          "<NFe>",
          Buffer.from([0xff, 0xfe]),
          '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///nao-ler">]><x>&a;</x>',
          exemplo(7).replace("UTF-8", "UTF-16"),
          exemplo(8).replace("<mod>55", "<mod>65"),
          exemplo(9).replace("<tpAmb>2", "<tpAmb>1"),
          exemplo(10).replace("4.00", "3.10"),
          exemplo(11).replace("<ide>", "<ide><?alvo teste?>"),
          exemplo(12).replace("<ide>", "<ide><ide/>"),
          exemplo(13).replace("SEM VALOR", "<a>".repeat(40) + "</a>".repeat(40)),
          exemplo(14).replace("<serie>1</serie>", "<serie>1</serie><serie>2</serie>"),
        ]) {
          const r = await enviar(x);
          assert.equal(r.evento, "Rejeitado", String(x).slice(0, 190));
          assert.equal(r.id, null);
        }
        await assert.rejects(enviar(Buffer.alloc(1048577)), /Limite/);
        await assert.rejects(enviar(original, db, "nota.zip"), /extensão/);
      },
    );
    await t.test("duas sessões com bytes idênticos e chaves conflitantes", async () => {
      const a = await db.sessao(),
        b = await db.sessao();
      try {
        await Promise.all([login(0, a), login(0, b)]);
        for (const n of [21, 22]) {
          const saidas = await Promise.all([
            enviar(exemplo(n), a),
            enviar(n === 21 ? exemplo(n) : exemplo(n, "Outro"), b),
          ]);
          assert.deepEqual(saidas.map((x) => x.evento).sort(), [
            n === 21 ? "Duplicado" : "Conflito",
            "Lido",
          ]);
        }
      } finally {
        await a.end();
        await b.end();
      }
    });
    await t.test("operador, inativo, anônimo e acesso direto bloqueados", async () => {
      for (const i of [1, 2]) {
        await login(i);
        await assert.rejects(enviar(original), /restrito/);
        await assert.rejects(ler(doc.id), /restrito/);
      }
      await db.exec("reset role;set role anon");
      await assert.rejects(ler(doc.id));
      await db.exec("reset role");
      await login(0);
      await assert.rejects(q("select * from private.xml_arquivos"));
      assert.deepEqual(await controles(), antes);
      await db.exec("reset role");
      assert.equal(
        await one(
          "select count(*)::int r from private.xml_itens_pendentes where chave=$1 and bloqueado",
          doc.chave,
        ),
        2,
      );
      for (const tabela of ["xml_eventos", "xml_chaves", "xml_arquivos"])
        await assert.rejects(q("delete from private." + tabela));
    });
  },
);
