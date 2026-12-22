const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const base = "http://127.0.0.1:3521";
  let p;
  try {
    async function login(n) {
      p = await b.newPage({ viewport: { width: 1380, height: 970 } });
      p.setDefaultTimeout(45000);
      await p.route("**/*", (r) =>
        /^http:\/\/127\.0\.0\.1:(3521|35561)\//.test(r.request().url()) ? r.continue() : r.abort(),
      );
      await p.goto(base + "/login");
      await p.screenshot({ path: "docs/fiscal/xml/login.png" });
      await p.locator("[type=email]").fill(n + "@example.invalid");
      await p.locator("[type=password]").fill(process.env.FISCAL_SENHA_FICTICIA);
      await p.getByText("Entrar no sistema").click();
      await p.waitForURL((u) => !u.pathname.startsWith("/login"));
      await p.goto(base + "/empresa/fiscal");
    }
    await login(1);
    p.on("dialog", (d) => d.accept());

    p.setDefaultTimeout(60000);

    const { exemplo } = await import("./xml-ficticio.mjs");
    const out = "docs/fiscal/xml/";
    const foto = async (name) => {
      await p.waitForTimeout(300);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await p.screenshot({ path: out + name + ".png", fullPage: true });
    };
    await p.getByText(/XML de compras/).click();
    const c = p.locator("#xml-compras");
    const file = (name, x) => ({
      name: name + ".xml",
      mimeType: "application/xml",
      buffer: Buffer.from(x),
    });
    const enviar = async (files) => {
      await c.locator("input[type=file]").setInputFiles(files);
      await c.getByText("Importar XML").click();
      await c
        .locator("[role=status] p")
        .nth(files.length - 1)
        .waitFor();
    };
    const n = Number(process.env.XML_NUMERO || 510);
    const nota = file("compra", exemplo(n));
    await enviar([nota]);
    await c
      .getByRole("button", { name: new RegExp("NF-e " + n + " ·") })
      .first()
      .click();
    await c.getByText(/Integridade dos bytes/).waitFor();
    assert.match(await c.innerText(), /Não verificada/);
    await foto("itens");
    await c.getByText(/Voltar à central/).click();
    await enviar([
      nota,
      file("divergente", exemplo(n, "Outro produto")),
      file("incompleto", exemplo(n + 1).replace(/<dest>.*<\/dest>/, "")),
      file("invalido", "<NFe>"),
      file("avulso", exemplo(n + 2, "Insumo", false)),
    ]);
    await c
      .getByRole("button", { name: /divergente.xml/ })
      .first()
      .waitFor();
    const msg = await c.getByRole("status").innerText();
    for (const nome of ["Duplicado", "Conflito", "Pendente", "Rejeitado", "Lido"])
      assert.ok(msg.includes(nome), msg);
    await foto("central");
    await c.getByLabel("Situação").selectOption("Conflito");
    await c.getByLabel("Pesquisar").fill(String(n));
    await c.getByRole("button", { name: "Pesquisar" }).click();
    await c.getByText("Central de documentos · 2", { exact: true }).waitFor();
    await c
      .getByRole("button", { name: /divergente.xml/ })
      .first()
      .click();
    await c.getByText(/Bloqueada para revisão/).waitFor();
    await p.setViewportSize({ width: 390, height: 844 });
    await foto("conflito");
    console.log("OK · importação individual, lote, pesquisa, filtro, integridade e bloqueio");
  } catch (e) {
    console.log(
      e.message.slice(0, 420),
      p.url().split("?")[0],
      await p.locator("#xml-compras [role=alert]").allTextContents(),
    );
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
