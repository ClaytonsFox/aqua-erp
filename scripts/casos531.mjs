import assert from "node:assert/strict";
import { exemplo } from "./xml-ficticio.mjs";

export async function complementos({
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
}) {
  const nome = "Alevinos para revenda";
  const recebimento = (e, itens) => ({
    token: e.token,
    entrada: "2026-12-24",
    situacao: "integral",
    destino: "revenda",
    parcelas_aprovadas: true,
    motivo: "Conferência de lotes fictícios",
    itens,
  });
  const duplicata = (valor) =>
    "<cobr><dup><nDup>01</nDup><dVenc>2027-01-10</dVenc><vDup>" +
    valor +
    "</vDup></dup></cobr>";
  async function alevinos(serie, u, f, ref = "100000001", pag = "") {
    const xml = exemplo(700, nome, true, serie, ref)
      .replace("</ide>", "<finNFe>1</finNFe></ide>")
      .replace("HML-01", "A-" + u)
      .replace(">KG<", ">" + u + "<")
      .replace("2.5000", String(1000 / f))
      .replace(
        ">10.00</vUnCom>",
        ">" +
          ["0.175", "17.50", "175.00"][[1, 100, 1000].indexOf(f)] +
          "</vUnCom>",
      )
      .replaceAll(">25.00<", ">175.00<")
      .replaceAll("<vFrete>1.00", "<vFrete>0.00")
      .replace(">26.00<", ">175.00<")
      .replace("</total>", "</total>" + duplicata("175.00") + pag);
    const { hash } = await importar(xml);
    let e = await ler(hash);
    e = await ler(hash, vincular(e, nome, String(f)));
    e = await ler(hash, decidir(e));
    return {
      hash,
      r: recebimento(e, [
        { item: "1", quantidade: "1000", lote: "L-" + serie },
      ]),
    };
  }
  const historico = () =>
    q(
      "select id,custo_unitario,custo_total_compra,valor_movimento from movimentacoes_estoque order by id",
    );
  const original = await historico();
  for (const [serie, u, f] of [
    [1, "UN", 1],
    [2, "CENTENA", 100],
    [3, "MILHEIRO", 1000],
  ]) {
    await t.test(
      "NF 700 série " + serie + " · " + u + " · custo exato 0,175",
      async () => {
        const { hash, r } = await alevinos(serie, u, f);
        const plano = await call(hash, r);
        assert.equal(plano.identidade.serie, serie);
        assert.equal(plano.compra.total, 175);
        const x = await call(hash, r, plano.previa);
        assert.equal(x.lotes[0].nota, "0.175000000000");
        assert.equal(x.lotes[0].unitario, "0.175000000000");
        assert.equal(x.lotes[0].medio, 0.175);
        assert.equal(x.titulos[0].valor, 175);
        const [s] = await q(
          "select estoque_atual,valor_estoque,custo_medio from produtos where nome=$1",
          nome,
        );
        assert.equal(+s.estoque_atual, serie * 1000);
        assert.equal(+s.valor_estoque, serie * 175);
        assert.equal(s.custo_medio, "0.175000000000");
      },
    );
  }
  await t.test("mesma identidade com chave diferente bloqueada", async () => {
    const { hash, r } = await alevinos(2, "UN", 1, "100000002");
    await assert.rejects(call(hash, r), /duplicada/);
  });
  await t.test(
    "fracionamento de uma linha · 333 + 667 e centavo residual",
    async () => {
      const { hash, r } = await alevinos(4, "UN", 1);
      const lotes = [
        { lote: "F1", quantidade: "333" },
        { lote: "F2", quantidade: "667" },
      ];
      r.itens = [{ item: "1", lotes }];
      const p = await call(hash, r);
      assert.deepEqual(p.linhas.map((l) => l.aquisicao), [58.28, 116.72]);
      const x = await call(hash, r, p.previa);
      assert.equal(new Set(x.lotes.map((l) => l.id)).size, 2);
      assert.equal(x.lotes[1].medio, 0.175);
      assert.deepEqual(
        (await historico()).filter((x) => original.some((y) => y.id === x.id)),
        original,
      );
    },
  );
  await t.test(
    "mesmo produto em duas linhas · componentes explícitos e lotes distintos",
    async () => {
      let xml = exemplo(701, nome)
        .replace("</ide>", "<finNFe>1</finNFe></ide>")
        .replace("HML-01", "A-701")
        .replace(">KG<", ">UN<")
        .replace("2.5000", "25")
        .replace(">10.00</vUnCom>", ">1.00</vUnCom>");
      const linha = xml.match(/<det [\s\S]*?<\/det>/)[0];
      const extras = (a, b, c, d) =>
        "<vFrete>" +
        a +
        "</vFrete><vSeg>" +
        b +
        "</vSeg><vDesc>" +
        c +
        "</vDesc><vOutro>" +
        d +
        "</vOutro>";
      xml = xml
        .replace(
          linha,
          linha.replace(
            "<vFrete>1.00</vFrete>",
            extras("4.00", "1.00", "0.50", "1.00"),
          ) +
            linha
              .replace('nItem="1"', 'nItem="2"')
              .replace(
                "<vFrete>1.00</vFrete>",
                extras("0.00", "0.00", "2.50", "0.00"),
              ),
        )
        .replace(
          "<ICMSTot><vProd>25.00</vProd><vFrete>1.00</vFrete><vNF>26.00",
          "<ICMSTot><vProd>50.00</vProd>" +
            extras("4.00", "1.00", "3.00", "1.00") +
            "<vNF>53.00",
        )
        .replace("</total>", "</total>" + duplicata("53.00"));
      const { hash } = await importar(xml);
      let e = await ler(hash);
      e = await ler(hash, vincular(e, nome, "1"));
      e = await ler(hash, decidir(e));
      const r = recebimento(
        e,
        ["1", "2"].map((item) => ({ item, quantidade: "25", lote: "A" })),
      );
      await assert.rejects(call(hash, r), /repetido/);
      r.itens[1].lote = "B";
      const p = await call(hash, r);
      const x = await call(hash, r, p.previa);
      assert.deepEqual(
        x.lotes.map((l) => l.custo),
        [30.5, 22.5],
      );
      assert.equal(x.titulos[0].valor, 53);
    },
  );
  for (const [k, meio] of ["01", "03", "17", "90"].entries()) {
    await t.test(
      "pagamento explícito " + meio + " não gera dívida automática",
      async () => {
        const { hash, r } = await alevinos(
          10 + k,
          "UN",
          1,
          "100000001",
          "<pag><detPag><tPag>" +
            meio +
            "</tPag><vPag>175.00</vPag></detPag></pag>",
        );
        const antes = await snapshot();
        await assert.rejects(call(hash, r), /pagamentos/);
        assert.deepEqual(await snapshot(), antes);
      },
    );
  }
  for (const campo of ["vencimento", "valor"]) {
    await t.test(
      "reversão com divergência individual de " + campo,
      async () => {
        const { hash, r } = await preparar(
          campo === "valor" ? 722 : 721,
          "Ração fictícia",
        );
        const p = await call(hash, r);
        const antes = await snapshot();
        await db.exec("reset role;begin");
        try {
          const alterar =
            campo === "valor"
              ? "new.valor_original:=26-new.valor_original;new.valor_bruto:=new.valor_original;new.valor_liquido:=new.valor_original;"
              : "new.vencimento:=new.vencimento+1;";
          await db.exec(
            "create function private.desvio531() returns trigger language plpgsql as $$ begin " +
              alterar +
              " return new; end $$;create trigger desvio531 before insert on financeiro for each row execute function private.desvio531()",
          );
          await login(0);
          await assert.rejects(call(hash, r, p.previa), /Títulos divergentes/);
        } finally {
          await db.exec("rollback");
          await login(0);
        }
        assert.deepEqual(await snapshot(), antes);
      },
    );
  }

  await t.test(
    "vínculo manual com série declarada e outra série livre",
    async () => {
      const { hash, r } = await preparar(725, "Ração fictícia");
      const p = await call(hash, r);
      await q("select registrar_compra_boletos(gen_random_uuid(),$1)", {
        ...p.compra,
        documento: "55/2/725",
      });
      const e = await ler(hash);
      const novo = await ler(hash, vincular(e, "Ração fictícia", "1"));
      const revisao = await ler(hash, decidir(novo));
      r.token = revisao.token;
      const livre = await call(hash, r);
      assert.equal(livre.identidade.serie, 1);
      await q("select registrar_compra_boletos(gen_random_uuid(),$1)", {
        ...p.compra,
        documento: "55/001/000725",
      });
      await assert.rejects(call(hash, r, livre.previa), /manual/);
    },
  );
  if (process.env.VISUAL53 === "1")
    await t.test("Chrome · custo 0,175 e dois lotes do milheiro", async () => {
      const { hash } = await alevinos(25, "MILHEIRO", 1000);
      const { tela } = await import("./visual52.mjs");
      await tela(
        "xml/conciliacao",
        { hash },
        (a) =>
          a.p_recebimento ? call(hash, a.p_recebimento, a.p_previa) : ler(hash),
        async (page) => {
          page.setDefaultTimeout(12000);
          await page.locator("[name=entrada]").fill("2026-12-24");
          await page.locator("[name=situacao]").selectOption("integral");
          await page.locator("[name=destino]").selectOption("revenda");
          await page.getByText("Adicionar lote", { exact: true }).click();
          for (const n of [0, 1]) {
            await page
              .locator("[name=q1]")
              .nth(n)
              .fill(n ? "600" : "400");
            await page
              .locator("[name=lote1]")
              .nth(n)
              .fill(n ? "ALE-B" : "ALE-A");
          }
          await page
            .locator("[name=motivo]")
            .fill("Conferência física fictícia de milheiro");
          await page.locator("[name=aceite]").check();
          await page.getByText("Conferir impactos").click();
          const confirmar = page.getByText("Confirmar compra fictícia");
          await confirmar.waitFor();
          assert.equal(
            await page.getByText(/Unitário da nota R\$ 0,175 /).count(),
            2,
          );
          await page.screenshot({
            path: "docs/fiscal/complemento531/milheiro.png",
            fullPage: true,
          });
          await confirmar.click();
          await page.getByText(/Compra registrada no laboratório/).waitFor();
        },
      );
    });
}
