import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { postgresFiscal } from "./fiscal-postgres.mjs";
import {
  bancoFiscal,
  concluirMigracoes,
  dadosFicticios,
} from "./fiscal-banco.mjs";
import { exemplo } from "./xml-ficticio.mjs";
test(
  "5.2 • Piracema fictícia",
  { skip: process.env.FISCAL_PG_LOCAL !== "1" },
  async (t) => {
    const db = await postgresFiscal();
    t.after(() => db.close());
    await bancoFiscal(db, true);
    await concluirMigracoes(db, true);
    await dadosFicticios(db);
    for (const f of [
      "20270228_xml_compras",
      "20270301_conciliacao52",
      "20270303_conciliacao521",
    ])
      await db.exec(
        readFileSync(
          new URL("../supabase/migrations/" + f + ".sql", import.meta.url),
          "utf8",
        ),
      );
    const q = async (sql, ...a) => (await db.query(sql, a)).rows;
    const users = await q("select id from usuarios order by email");
    const login = async (n, c = db) => {
      await c.query("set role authenticated");
      await c.query("select set_config('request.jwt.claim.sub',$1,false)", [
        users[n].id,
      ]);
    };
    await db.exec(`update empresa set cpf_cnpj='11.111.111/1111-11';
 insert into clientes_fornecedores(tipo,nome_razao_social,cpf_cnpj) values('fornecedor','Alimentos Fictícios & Cia','00.000.000/0000-00');
 insert into produtos(nome,categoria,unidade_medida) values ('Ração fictícia','racao','kg'),('Alevinos para revenda','alevinos','unidade'),('Filé congelado','peixaria','kg'),('Equipamentos','racao','unidade');`);
    const snapshot = async () =>
      q(
        "select (select jsonb_agg(p order by id) from produtos p), (select count(*) from financeiro) titulos,(select count(*) from movimentacoes_estoque) movimentos,(select count(*) from vendas) vendas,dados_dre_gerencial(current_date,current_date) dre",
      );
    await login(0);
    const antes = await snapshot();
    const importar = async (x) =>
      (
        await q(
          "select importar_xml51('ficticio.xml',$1) r",
          Buffer.from(x).toString("base64"),
        )
      )[0].r;
    const ler = async (hash, d = null, c = db, taxa = null) =>
      (await c.query("select conciliar52($1,$2,$3) r", [hash, d, taxa])).rows[0]
        .r;
    const decidir = (x, acao = "aprovar", outro = {}) => ({
      acao,
      token: x.token,
      motivo: "Revisão documentada em homologação",
      ...outro,
    });
    const vincular = (x, nome, fator, item = "1") =>
      decidir(x, "vincular", {
        produto: x.catalogo.find((p) => p.nome === nome).id,
        fator,
        item,
      });
    const saco = exemplo(521)
      .replace("<uCom>KG", "<uCom>SC")
      .replace("2.5000", "2.0000")
      .replace("10.00</vUnCom>", "12.50</vUnCom>")
      .replace(
        "</prod>",
        "<uTrib>KG</uTrib><qTrib>50.0000</qTrib><vUnTrib>0.5000000000</vUnTrib></prod>",
      )
      .replace("</imposto>", "<futuro><ausente/></futuro></imposto>")
      .replace(
        "</total>",
        "</total><cobr><dup><nDup>1</nDup><dVenc>2027-01-01</dVenc><vDup>26.00</vDup></dup></cobr>",
      );
    const { hash: h } = await importar(saco);
    let x = await ler(h);
    await t.test(
      "ração, fornecedor normalizado, XML aninhado, conversões e memória",
      async () => {
        assert.equal(x.fornecedor, "Identificado");
        assert.equal(x.cobertos, 0);
        assert.equal(x.apto_real, false);
        assert.equal(x.parcelas[0].valor, "26.00");
        assert.match(x.itens[0].xml, /ausente/);
        assert.match(x.itens[0].xml, /gCBS/);
        await assert.rejects(
          ler(h, vincular(x, "Ração fictícia", "5")),
          /tributável/,
        );
        await assert.rejects(
          ler(h, vincular(x, "Ração fictícia", "2")),
          /incompatível/,
        );
        x = await ler(h, vincular(x, "Ração fictícia", "25"));
        assert.equal(x.completo, true, JSON.stringify(x.avisos));
        assert.equal(x.itens[0].por_unidade, "0.5200000000");
        assert.equal(x.itens[0].credito_hipotetico, null);
        const sim = await ler(h, null, db, "2");
        assert.equal(Number(sim.itens[0].credito_hipotetico.valor), 0.52);
      },
    );
    await t.test(
      "concorrência em duas sessões e aprovação administrativa",
      async () => {
        const c = await db.sessao();
        try {
          await login(0, c);
          const r = await Promise.allSettled([
            ler(h, decidir(x)),
            ler(h, decidir(x), c),
          ]);
          assert.equal(r.filter((a) => a.status === "fulfilled").length, 1);
          assert.match(
            r.find((a) => a.status === "rejected").reason.message,
            /alterada/,
          );
          x = await ler(h);
          assert.ok(x.aprovado);
          assert.equal((await ler(h, null, db, "2")).aprovado, true);
          assert.equal(x.definitivo, false);
        } finally {
          await c.end();
        }
      },
    );
    if (process.env.VISUAL52 === "1")
      await (await import("./visual52.mjs")).foto(h, ler, "racao");
    await t.test(
      "duplicado, serialização em quarentena e revisão sem liberar",
      async () => {
        assert.equal((await importar(saco)).evento, "Duplicado");
        assert.equal((await importar(saco + " ")).evento, "Conflito");
        x = await ler(h);
        if (process.env.VISUAL52 === "1")
          await (await import("./visual52.mjs")).foto(h, ler, "quarentena");
        assert.ok(!x.aprovado);
        assert.match(x.bloqueio, /Quarentena/);
        await assert.rejects(ler(h, decidir(x)), /bloqueada/);
        assert.ok((await ler(h, decidir(x, "anotar"))).bloqueio);
      },
    );
    for (const [n, nome, u, f, qt] of [
      [522, "Alevinos para revenda", "MIL", "1000", 2500],
      [523, "Filé congelado", "KG", "1", 2.5],
      [524, "Equipamentos", "CX", "4", 8],
    ]) {
      await t.test(nome, async () => {
        const { hash } = await importar(
          exemplo(n, nome)
            .replace("HML-01", "ITEM-" + n)
            .replace("<uCom>KG", "<uCom>" + u)
            .replace("2.5000", u === "CX" ? "2.0000" : "2.5000")
            .replace(
              "10.00</vUnCom>",
              u === "CX" ? "12.50</vUnCom>" : "10.00</vUnCom>",
            ),
        );
        const a = await ler(hash);
        const b = await ler(hash, vincular(a, nome, f));
        assert.equal(Number(b.itens[0].convertida), qt);
        assert.ok((await ler(hash, decidir(b))).aprovado);
        const novo = await ler(hash, vincular(await ler(hash), nome, f));
        assert.equal(novo.aprovado, false);
      });
    }
    await t.test(
      "destinatário incorreto, pendências, crédito e centavos",
      async () => {
        const outro = await importar(
          exemplo(525).replace(
            "11111111111111</CNPJ>",
            "22222222222222</CNPJ>",
          ),
        );
        const d = await ler(outro.hash);
        assert.match(d.bloqueio, /Destinatário/);
        await assert.rejects(
          ler(outro.hash, vincular(d, "Filé congelado", "1")),
          /bloqueada/,
        );
        const dif = await ler(
          (await importar(saco.replace("26.00</vNF>", "27.00</vNF>"))).hash,
        );
        assert.ok(dif.avisos.length >= 2);
        const xml = exemplo(526, "Produto desconhecido");
        const det = xml
          .match(/<det [\s\S]*?<\/det>/)[0]
          .replace('nItem="1"', 'nItem="2"')
          .replace("HML-01", "F-2")
          .replace("<vFrete>1.00</vFrete>", "");
        const { hash } = await importar(
          xml
            .replace("<total>", det + "<total>")
            .replace("<ICMSTot><vProd>25.00", "<ICMSTot><vProd>50.00")
            .replace("1.00</vFrete><vNF>26.00", "1.01</vFrete><vNF>51.01"),
        );
        const a = await ler(hash);
        const b = await ler(hash, vincular(a, "Filé congelado", "1"));
        assert.equal(b.cobertos, 1);
        assert.equal(b.completo, false);
        assert.deepEqual(
          b.itens.map((i) => Number(i.rateio.frete)),
          [1, 0.01],
        );
        await assert.rejects(ler(hash, decidir(b)), /bloqueada/);
        if (process.env.VISUAL52 === "1")
          await (await import("./visual52.mjs")).foto(hash, ler, "parcial");
      },
    );
    await t.test(
      "propagação da quarentena e invalidação cadastral",
      async () => {
        const { hash } = await importar(
          exemplo(531, "Filé congelado").replace("HML-01", "ITEM-523"),
        );
        const a = await ler(hash);
        assert.equal(a.cobertos, 1);
        assert.ok((await ler(hash, decidir(a))).aprovado);
        await importar(
          exemplo(523, "Filé congelado").replace("HML-01", "ITEM-523") + " ",
        );
        const b = await ler(hash);
        assert.equal(b.aprovado, false);
        assert.equal(b.cobertos, 0);
        const v = await ler(hash, vincular(b, "Filé congelado", "1"));
        assert.ok((await ler(hash, decidir(v))).aprovado);
        await db.exec(
          "reset role;begin;update produtos set nome='Alterado' where nome='Filé congelado'",
        );
        await login(0);
        assert.equal((await ler(hash)).aprovado, false);
        await db.exec("rollback");
        await login(0);
      },
    );
    await t.test("CPF e CNPJ, embalagens, centenas e sacos", async () => {
      await db.exec("reset role");
      assert.equal(
        (await q("select private.documento52('000.000.000-00') n"))[0].n,
        "00000000000",
      );
      for (const [u, d, f] of [
        ["SC1", "kg", 1],
        ["SC", "kg", 5],
        ["SC25", "kg", 25],
        ["CENTENA", "unidade", 100],
        ["EMB", "kg", 0.125],
        ["UN", "milheiro", 0.001],
      ]) {
        assert.ok(
          (await q("select private.fator52($1,$2,$3) ok", u, d, f))[0].ok,
        );
      }
      await assert.rejects(
        db.exec(
          "insert into clientes_fornecedores(tipo,nome_razao_social,cpf_cnpj) values('fornecedor','Duplicado','00000000000000')",
        ),
        /cpf_cnpj_unico/,
      );
      await db.exec(
        "begin;update clientes_fornecedores set nome_razao_social='Divergente'",
      );
      await login(0);
      assert.equal((await ler(h)).fornecedor, "Razão social divergente");
      await db.exec("rollback");
      await login(0);
    });
    await t.test("pagamentos, tributos e simulação sem decisão", async () => {
      const nota = exemplo(532).replace(
        "</total>",
        "<IBSCBSTot><gCBS><vCBS>0.01</vCBS></gCBS></IBSCBSTot></total><pag><detPag><vPag>25.00</vPag></detPag></pag>",
      );
      const { hash } = await importar(nota);
      const a = await ler(hash);
      assert.ok(a.avisos.some((x) => x.includes("Pagamentos")));
      assert.ok(a.avisos.some((x) => x.includes("vCBS")));
      const b = await ler(hash, null, db, "3");
      await assert.rejects(
        ler(hash, decidir(b, "anotar"), db, "3"),
        /bloqueada/,
      );
    });
    await t.test(
      "5.2.1 · preservar parcelas individuais e ratear somente saldo",
      async () => {
        await db.exec("reset role");
        const ratear = async (frete, parcelas) =>
          (
            await q(
              "select private.ratear521($1) r",
              JSON.stringify({
                problemas: [],
                frete,
                itens: parcelas.map((f, i) => ({
                  item: String(i + 1),
                  incluir: "1",
                  valor: "25.00",
                  frete: f,
                })),
              }),
            )
          )[0].r;
        for (const [frete, parcelas, esperado] of [
          ["1.01", ["1.00", "0.01"], [1, 0.01]],
          ["1.01", [null, null], [0.51, 0.5]],
          ["1.01", ["0.00", null, null], [0, 0.51, 0.5]],
          ["1.01", ["0.91", null], [0.91, 0.1]],
        ]) {
          const r = await ratear(frete, parcelas);
          assert.deepEqual(
            Object.values(r.partes).map((x) => Number(x.frete)),
            esperado,
          );
          assert.equal(r.partes[1].seguro, null);
        }
        assert.equal((await ratear("0.10", ["0.20", null])).partes, undefined);
        assert.ok((await ratear(null, ["0.20", null])).avisos.length);
        await login(0);
      },
    );
    await t.test(
      "5.2.1 · embalagem fracionada, gramas, precisão e auditoria",
      async () => {
        const { hash } = await importar(
          exemplo(561, "Caixa")
            .replace("HML-01", "CX561")
            .replace("<uCom>KG", "<uCom>CX"),
        );
        await assert.rejects(
          ler(hash, vincular(await ler(hash), "Equipamentos", "4")),
          /fracionada/,
        );
        await db.exec("reset role");
        assert.equal(
          (await q("select private.fator52('G','kg',0.001) ok"))[0].ok,
          true,
        );
        assert.equal(
          (await q("select private.fator52('EMB','kg',0.0001) ok"))[0].ok,
          false,
        );
        assert.ok(
          (
            await q(
              "select 1 from private.revisoes52 where evidencia->>'hash_xml'=$1 and evidencia->>'empresa_id'='1'",
              h,
            )
          ).length,
        );
        await assert.rejects(db.exec("delete from private.revisoes52"));
        await login(0);
        await assert.rejects(q("select * from private.revisoes52"));
      },
    );
    await t.test(
      "5.2.1 · emissores independentes e bloqueio de justificativa vazia",
      async () => {
        const a = await importar(exemplo(571));
        const b = await importar(
          exemplo(572).replaceAll("00000000000000", "33333333333333"),
        );
        const antesA = await ler(a.hash),
          antesB = await ler(b.hash);
        await assert.rejects(
          ler(a.hash, decidir(antesA, "anotar", { motivo: "      " })),
          /Justificativa/,
        );
        const c = await db.sessao();
        try {
          await login(0, c);
          await db.exec("begin");
          await ler(a.hash, decidir(antesA, "anotar"));
          await c.query("set lock_timeout='2s'");
          const revisao = await ler(b.hash, decidir(antesB, "anotar"), c);
          assert.equal(revisao.historico[0].acao, "anotar");
        } finally {
          await db.exec("rollback");
          await c.end();
        }
      },
    );
    await t.test("perfis e invariantes", async () => {
      assert.deepEqual(await snapshot(), antes);
      for (const n of [1, 2]) {
        await login(n);
        await assert.rejects(ler(h), /restrito/);
      }
      await db.exec("reset role;set role anon");
      await assert.rejects(ler(h), /permission/);
      await db.exec(
        "reset role;update clientes_fornecedores set cpf_cnpj=null",
      );
      await login(0);
      assert.equal((await ler(h)).fornecedor, "Desconhecido");
    });
  },
);
