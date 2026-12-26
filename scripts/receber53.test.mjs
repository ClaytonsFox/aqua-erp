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
  "5.3 • Piracema fictícia",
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
    await db.exec("reset role");
    await db.exec(readFileSync("scripts/laboratorio53.sql", "utf8"));
    await db.exec(
      "insert into produtos(nome,categoria,unidade_medida) values ('Peixe congelado','peixaria','kg'),('Aerador','racao','unidade'),('Bomba','racao','unidade'),('Insumo','racao','kg')",
    );
    await login(0);
    await db.exec(
      "reset role;insert into private.revenda53 select id from produtos where nome in ('Ração fictícia','Alevinos para revenda','Peixe congelado','Filé congelado')",
    );
    await login(0);
    const call = async (hash, r, id = null, c = db) =>
      (await c.query("select receber53($1,$2,$3) r", [hash, r, id])).rows[0].r;
    async function preparar(n, nome, un = false) {
      let xml = exemplo(n, nome)
        .replace("</ide>", "<finNFe>1</finNFe></ide>")
        .replace("HML-01", "REF-" + n)
        .replace(
          "</total>",
          "</total><cobr><dup><nDup>1</nDup><dVenc>2027-01-05</dVenc><vDup>10.00</vDup></dup><dup><nDup>2</nDup><dVenc>2027-02-05</dVenc><vDup>16.00</vDup></dup></cobr>",
        );
      if (un)
        xml = xml
          .replace(">KG<", ">UN<")
          .replace("2.5000", "25.0000")
          .replace(">10.00</vUnCom>", ">1.00</vUnCom>");
      const { hash } = await importar(xml);
      let e = await ler(hash);
      e = await ler(hash, vincular(e, nome, "1"));
      e = await ler(hash, decidir(e));
      assert.ok(e.aprovado);
      const r = {
        token: e.token,
        entrada: "2026-12-24",
        situacao: "integral",
        destino: "revenda",
        parcelas_aprovadas: true,
        motivo: "Conferência física fictícia",
        itens: [{ item: "1", quantidade: un ? "25" : "2.5", lote: "HML-" + n }],
      };
      return { hash, r, e };
    }
    await t.test(
      "dois produtos, dois lotes e frete conciliado por item",
      async () => {
        let xml = exemplo(529, "Ração fictícia").replace(
          "</ide>",
          "<finNFe>1</finNFe></ide>",
        );
        const segundo = xml
          .match(/<det [\s\S]*?<\/det>/)[0]
          .replace('nItem="1"', 'nItem="2"')
          .replace("HML-01", "HML-02")
          .replace("Ração fictícia", "Filé congelado");
        xml = xml
          .replace("<total>", segundo + "<total>")
          .replace(
            "<ICMSTot><vProd>25.00</vProd><vFrete>1.00</vFrete><vNF>26.00",
            "<ICMSTot><vProd>50.00</vProd><vFrete>2.00</vFrete><vNF>52.00",
          )
          .replace(
            "</total>",
            "</total><cobr><dup><nDup>1</nDup><dVenc>2027-01-05</dVenc><vDup>52.00</vDup></dup></cobr>",
          );
        const { hash } = await importar(xml);
        let e = await ler(hash);
        e = await ler(hash, vincular(e, "Ração fictícia", "1"));
        e = await ler(hash, vincular(e, "Filé congelado", "1", "2"));
        e = await ler(hash, decidir(e));
        const r = {
          token: e.token,
          entrada: "2026-12-24",
          situacao: "integral",
          destino: "revenda",
          parcelas_aprovadas: true,
          motivo: "Dois lotes fictícios",
          itens: ["1", "2"].map((item) => ({
            item,
            quantidade: "2.5",
            lote: "HML-529-" + item,
          })),
        };
        const plano = await call(hash, r);
        const final = await call(hash, r, plano.previa);
        assert.equal(new Set(final.lotes.map((l) => l.id)).size, 2);
        assert.deepEqual(
          final.lotes.map((l) => l.custo),
          [26, 26],
        );
        assert.equal(final.titulos[0].valor, 52);
      },
    );
    await (
      await import("./casos531.mjs")
    ).complementos({
      t,
      db,
      q,
      login,
      ler,
      decidir,
      vincular,
      importar,
      call,
      snapshot,
      preparar,
    });
    const { hash: h, r } = await preparar(530, "Ração fictícia");
    const antes = await snapshot();
    const prev = await call(h, r);
    assert.deepEqual(await snapshot(), antes);
    await t.test(
      "parciais, cancelamento, devolução, divergência, permissão e prévia alterada",
      async () => {
        for (const situacao of ["parcial", "cancelamento", "devolucao"])
          await assert.rejects(call(h, { ...r, situacao }), /integral/);
        await assert.rejects(
          call(h, { ...r, itens: [{ ...r.itens[0], quantidade: "2" }] }),
          /divergente/,
        );
        await assert.rejects(
          call(h, { ...r, parcelas_aprovadas: false }),
          /duplicatas/,
        );
        await assert.rejects(
          call(h, { ...r, motivo: "Outra conferência" }, prev.previa),
          /alterada/,
        );
        await login(1);
        await assert.rejects(call(h, r, prev.previa), /restrito/);
        await login(0);
      },
    );
    await t.test("falha após estoque e títulos desfaz a operação", async () => {
      await db.exec(
        "reset role;alter table private.lancamentos53 add constraint falha_final check(false) not valid",
      );
      await login(0);
      await assert.rejects(call(h, r, prev.previa), /falha_final/);
      assert.deepEqual(await snapshot(), antes);
      await db.exec(
        "reset role;alter table private.lancamentos53 drop constraint falha_final",
      );
      await login(0);
    });
    await t.test(
      "ração · duas sessões · um lançamento, duas parcelas, um lote",
      async () => {
        const c = await db.sessao();
        try {
          await login(0, c);
          const res = await Promise.allSettled([
            call(h, r, prev.previa),
            call(h, r, prev.previa, c),
          ]);
          assert.equal(res.filter((x) => x.status === "fulfilled").length, 1);
          assert.match(res.find((x) => x.reason).reason.message, /já lançado/);
          const compra = res.find((x) => x.value).value;
          assert.deepEqual(
            compra.titulos.map((t) => t.valor),
            [10, 16],
          );
          assert.equal(compra.contabil.credito_fiscal, null);
          assert.equal(compra.contabil.estoque, compra.contabil.fornecedores);
          assert.equal(compra.contabil.categoria.compra_estoque, true);
          await assert.rejects(call(h, r, prev.previa), /já lançado/);
          await assert.rejects(
            q("select registrar_compra_boletos(gen_random_uuid(),$1)", {
              ...prev.compra,
              documento: "NF 000530",
            }),
            /documento|registrado/,
          );
          assert.equal(res.find((x) => x.value).value.lotes[0].medio, 10.4);
          const [atual] = await snapshot();
          assert.equal(+atual.titulos, +antes[0].titulos + 2);
          assert.equal(+atual.movimentos, +antes[0].movimentos + 1);
        } finally {
          await c.end();
        }
      },
    );
    for (const [k, nome] of [
      "Alevinos para revenda",
      "Filé congelado",
      "Peixe congelado",
      "Aerador",
      "Bomba",
      "Equipamentos",
      "Insumo",
    ].entries()) {
      await t.test(nome, async () => {
        const { hash, r } = await preparar(
          531 + k,
          nome,
          k === 0 || (k >= 3 && k < 6),
        );
        if (k >= 3) await assert.rejects(call(hash, r), /destinação/);
        if (k >= 3)
          return assert.rejects(
            call(hash, { ...r, destino: k === 6 ? "consumo" : "imobilizado" }),
            /bloqueados/,
          );
        const plano = await call(hash, r);
        const resultado = await call(hash, r, plano.previa);
        assert.equal(resultado.lotes[0].custo, 26);
      });
    }
    await t.test(
      "prévia desatualizada após alteração de cadastro",
      async () => {
        const { hash, r } = await preparar(549, "Peixe congelado");
        const plano = await call(hash, r);
        await db.exec(
          "reset role;update produtos set nome='Peixe revisado' where nome='Peixe congelado'",
        );
        await login(0);
        await assert.rejects(call(hash, r, plano.previa), /alterada/);
      },
    );
    if (process.env.VISUAL53 === "1")
      await t.test("Chrome · conferência, prévia e confirmação", async () => {
        const { hash } = await preparar(550, "Filé congelado");
        const { tela } = await import("./visual52.mjs");
        await tela(
          "xml/conciliacao",
          { hash },
          (a) =>
            a.p_recebimento
              ? call(hash, a.p_recebimento, a.p_previa)
              : ler(hash),
          async (page) => {
            page.setDefaultTimeout(7000);
            await page.locator("[name=entrada]").fill("2026-12-24");
            await page.locator("[name=situacao]").selectOption("integral");
            await page.locator("[name=destino]").selectOption("revenda");
            await page.locator("[name=q1]").fill("2,5");
            await page.locator("[name=lote1]").fill("HML-550");
            await page
              .locator("[name=motivo]")
              .fill("Conferência de filés fictícios");
            await page.locator("[name=aceite]").check();
            await page.getByText("Conferir impactos").click();
            const confirmar = page.getByText("Confirmar compra fictícia");
            await confirmar.waitFor();
            await page.screenshot({
              path: "docs/fiscal/complemento531/previa.png",
              fullPage: true,
            });
            await confirmar.click();
            await page.getByText(/Compra registrada no laboratório/).waitFor();
            await page.screenshot({
              path: "docs/fiscal/complemento531/recibo.png",
              fullPage: true,
            });
          },
        );
      });
    await t.test(
      "compra manual com prefixo e zeros impede duplicação por XML",
      async () => {
        const { hash, r } = await preparar(551, "Ração fictícia");
        const plano = await call(hash, r);
        await q("select registrar_compra_boletos(gen_random_uuid(),$1)", {
          ...plano.compra,
          documento: "NF 000551",
        });
        const controle = await snapshot();
        await assert.rejects(call(hash, r, plano.previa), /manual/);
        assert.deepEqual(await snapshot(), controle);
        await assert.rejects(
          q("select * from private.lancamentos53"),
          /permission/,
        );
      },
    );
  },
);
