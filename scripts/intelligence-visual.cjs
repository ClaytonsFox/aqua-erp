const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const base = "http://127.0.0.1:3513";
  let p;
  try {
    async function login(n) {
      p = await b.newPage({ viewport: { width: 1380, height: 970 } });
      p.setDefaultTimeout(45000);
      await p.route("**/*", (r) =>
        /^http:\/\/127\.0\.0\.1:(3513|35553)\//.test(r.request().url()) ? r.continue() : r.abort(),
      );
      await p.goto(base + "/login");
      await p.screenshot({ path: "docs/fiscal/intelligence/login.png" });
      await p.locator("[type=email]").fill(n + "@example.invalid");
      await p.locator("[type=password]").fill(process.env.FISCAL_SENHA_FICTICIA);
      await p.getByText("Entrar no sistema").click();
      await p.waitForURL((u) => !u.pathname.startsWith("/login"));
      await p.goto(base + "/empresa/fiscal");
    }
    await login(1);
    p.on("dialog", (d) => d.accept());

    p.setDefaultTimeout(60000);

    await p.getByText(/XICOTTI Intelligence/).click();
    const c = p.locator("#intelligence");
    const esperar = async () => {
      await p.locator('#intelligence[aria-busy="false"]').waitFor();
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      assert.equal(await c.locator("[role=alert]").count(), 0);
    };
    await esperar();
    const foto = async (file, width, height) => {
      await p.setViewportSize({ width, height });
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(250);
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        "Transbordamento em " + width,
      );
      await p.screenshot({ path: "docs/fiscal/intelligence/" + file + ".png", fullPage: true });
    };
    const periodo = async (de, ate = de) => {
      await c.locator("input[name=de]").fill(de);
      await c.locator("input[name=ate]").fill(ate);
      const inicio = performance.now();
      await c.getByText("Consultar", { exact: true }).click();
      await esperar();
      console.log(de, ate, Math.round(performance.now() - inicio), "ms");
    };
    const ver = async (t) => assert.ok((await c.innerText()).includes(t), t);
    if (process.env.INTELLIGENCE_LOTES === "1") {
      const de = process.env.INICIO_LOTES,
        ate = process.env.FIM_LOTES;
      assert.ok(de && ate);
      for (let i = 0; i < 4; i++) {
        const resposta = p.waitForResponse(
          (r) =>
            r.url().endsWith("/rpc/intelligence") &&
            r.request().method() === "POST" &&
            r.request().postDataJSON().p_de === de,
        );
        await periodo(de, ate);
        const x = await (await resposta).json();
        assert.ok(
          x.atual && x.cobertura?.Conciliadas.quantidade === 1000 && x.vendas === 1000,
          "Exige mil vendas conciliadas em captura vigente",
        );
        await ver("Cobertura completa");
      }
      await c.getByLabel("Fonte", { exact: true }).selectOption("Contribuição");
      await esperar();
      await ver("lote ");
      await foto("mil-lotes", 1440, 1050);
      return;
    }
    await ver("Cobertura parcial");
    await c.getByText("Ver pendências", { exact: false }).click();
    await esperar();
    await ver("7 registros");
    await foto("pendentes", 1440, 1050);
    await c.getByLabel("Fonte", { exact: true }).selectOption("Vendas");
    await esperar();
    await foto("parcial", 1440, 1050);
    await c.getByLabel("Dimensão").selectOption("procedencia");
    await c.getByText("Filtrar", { exact: true }).click();
    await esperar();
    await ver("terceiros");
    await periodo("2026-12-23");
    await ver("Cobertura completa");
    assert.match(await c.getByTestId("cobertura-anterior").innerText(), /Conciliadas · 5/);
    await foto("completa", 820, 1080);
    await periodo("2026-12-20");
    await c.getByLabel("Fonte", { exact: true }).selectOption("Caixa");
    await esperar();
    await ver("Canceladas · 1");
    await ver("Devolvidas · 1");
    await ver("Estornos · 1");
    await ver("10,00");
    await foto("caixa", 390, 844);
    await c.getByLabel("Fonte", { exact: true }).selectOption("Vendas");
    await esperar();
    await ver("Devolvidas");
    await ver("Canceladas");
    await foto("eventos", 820, 1080);
    await p.setViewportSize({ width: 1440, height: 1060 });
    for (let i = 0; i < 3; i++) {
      await periodo("2026-11-01", "2026-11-30");
      await ver("1000 registros");
      await ver("20.000,00");
    }
    await foto("volume", 1440, 1060);
    await c.getByText("Próxima", { exact: true }).click();
    await esperar();
    await ver("Página 2");
    console.log("OK");
  } catch (e) {
    console.log(
      e.message.slice(0, 420),
      p.url().split("?")[0],
      await p.locator("#intelligence [role=alert]").allTextContents(),
    );
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
