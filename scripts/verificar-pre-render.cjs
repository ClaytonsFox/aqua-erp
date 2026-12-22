const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const base = "http://127.0.0.1:3482";
  let p;
  try {
    async function login(n) {
      p = await b.newPage({ viewport: { width: 1380, height: 970 } });
      p.setDefaultTimeout(45000);
      await p.route("**/*", (r) =>
        /^http:\/\/127\.0\.0\.1:(3482|35522)\//.test(r.request().url()) ? r.continue() : r.abort(),
      );
      await p.goto(base + "/login");
      await p.locator("[type=email]").fill(n + "@example.invalid");
      await p.locator("[type=password]").fill(process.env.SENHA_FICTICIA);
      await p.getByText("Entrar no sistema").click();
      await p.waitForURL((u) => !u.pathname.startsWith("/login"));
      await p.goto(base + "/empresa/fiscal");
    }
    await login(1);

    p.setDefaultTimeout(11000);

    await p.goto(base + "/financeiro");
    await p
      .getByText(/Compra para revenda · FICTICIO/)
      .first()
      .waitFor();
    await p.getByText("Baixas e recibos", { exact: true }).first().click();
    await p.getByText(/Nenhuma baixa com data/).waitFor();
    console.log("Financeiro OK");
    await p.goto(base + "/contabilidade");
    const seletor = p
      .locator("select")
      .filter({ has: p.locator("option", { hasText: "Filé adquirido" }) })
      .first();
    await seletor.selectOption({ label: "Filé adquirido · HML33" });
    assert.ok(await seletor.inputValue());
    console.log("Contabilidade OK");
    await p.goto(base + "/estoque/expedicao");
    await p.getByText("Fila da expedição").waitFor();
    await p.getByRole("button", { name: "Produtos do app" }).click();
    await p.getByLabel("Buscar produto").fill("Filé");
    await p.getByText("Filé adquirido", { exact: false }).first().waitFor();
    await p.getByRole("button", { name: "Expedição", exact: true }).click();
    await p.getByText("Nenhuma ordem na fila.", { exact: true }).waitFor();
    console.log("Expedição OK");
  } catch (e) {
    console.log(e.message.slice(0, 260));
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
