const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const base = "http://127.0.0.1:3512";
  let p;
  try {
    async function login(n) {
      p = await b.newPage({ viewport: { width: 1380, height: 970 } });
      p.setDefaultTimeout(45000);
      await p.route("**/*", (r) =>
        /^http:\/\/127\.0\.0\.1:(3512|35552)\//.test(r.request().url()) ? r.continue() : r.abort(),
      );
      await p.goto(base + "/login");
      await p.screenshot({ path: "docs/fiscal/rentabilidade/login.png" });
      await p.locator("[type=email]").fill(n + "@example.invalid");
      await p.locator("[type=password]").fill(process.env.FISCAL_SENHA_FICTICIA);
      await p.getByText("Entrar no sistema").click();
      await p.waitForURL((u) => !u.pathname.startsWith("/login"));
      await p.goto(base + "/empresa/fiscal");
    }
    await login(1);
    p.on("dialog", (d) => d.accept());

    p.setDefaultTimeout(60000);

    const c = p.locator("#rentabilidade"),
      out = "docs/fiscal/rentabilidade/";
    await p.setViewportSize({ width: 1650, height: 1200 });
    const consulta = async (dia) => {
      for (const el of await c.locator("input[type=date]").all()) await el.fill(dia);
      await c.getByText("Consultar competência").click();
      await c.getByText(/vendas analisadas/).waitFor();
    };
    await c.waitFor();
    await consulta("2026-12-21");
    await consulta("2026-12-22");
    console.log((await c.innerText()).slice(0, 260));
    console.log((await c.locator("summary").allTextContents()).slice(0, 3));
    const n = await c.getByRole("button", { name: /Versão/ }).count();
    for (const k of [3, 4, 5, 9, 10]) {
      const d = c.locator("details").filter({ hasText: new RegExp("Venda\\s*" + k + "\\s*·") });
      await d.locator("summary").click();
      for (const [name, value] of Object.entries({
        Espécie: ["Tilápia", "Lambari", "Pacu"][k - 3] || "Processado",
        Fase: ["alevino", "juvenil", "adulto"][k - 3] || "processado",
        "Fixo direto": k <= 5 ? "1" : "0",
        Fonte: "Documento fictício",
        Atividade: "Piscicultura",
        Canal: "varejo",
        Vendedor: "Equipe A",
        "Comissão direta": "1.01",
        "Comercial variável": "0.50",
        "Entrega variável": k === 10 ? "25" : "1",
        "Fixos indiretos": "1",
      })) {
        const input = d.getByLabel(new RegExp(name, "i"));
        if (await input.count()) await input.fill(value);
      }
      await d.locator("[type=checkbox]").check();
      await d.locator("summary").click();
    }
    await c.getByText("Preservar versão").click();
    await c.getByText(/Histórico · versão/).waitFor();
    const foto = async (file) => {
      await c.evaluate((e) => e.scrollIntoView());
      await p.waitForTimeout(450);
      await p.screenshot({ path: out + file + ".png" });
    };
    await foto("cobertura");
    assert.match(await c.innerText(), /Cobertura parcial/);
    assert.match(await c.innerText(), /140,00/);
    assert.equal(await c.locator("tbody tr").count(), 5);
    await c.locator("select").selectOption("procedencia");
    await c.getByLabel("Ordenar por margem").check();
    assert.equal(await c.locator("tbody tr").count(), 2);
    await foto("origens");
    await p.reload();
    await c.waitFor();
    await consulta("2026-12-22");
    await c.getByRole("button", { name: "Versão " + (n + 1), exact: true }).click();
    await c.getByText(/Histórico · versão/).waitFor();
    assert.equal(await c.locator("tbody tr").count(), 5);
    await foto("historico");
    console.log("Histórico OK");
  } catch (e) {
    console.log(
      e.message.slice(0, 420),
      p.url().split("?")[0],
      await p.locator("#rentabilidade [role=status]").allTextContents(),
    );
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
