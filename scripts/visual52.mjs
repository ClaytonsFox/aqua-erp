import { createRequire } from "node:module";
import fs from "node:fs";
import assert from "node:assert/strict";
import ts from "typescript";
const require = createRequire(import.meta.url);
const dir = process.env.VISUAL53 === "1" ? "docs/fiscal/complemento531/" : "docs/fiscal/complemento521/";
export async function tela(file, props, rpc, fn) {
  const browser = await require("playwright").chromium.launch({
    channel: "chrome",
    headless: true,
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 1050 },
    });
    p.on("pageerror", (e) => console.error(e.message));
    p.setDefaultTimeout(120000);
    await p.route("**/*", async (r) => {
      const req = r.request();
      if (req.url() === "http://127.0.0.1:3513/")
        return r.fulfill({
          contentType: "text/html",
          body: '<!doctype html><meta charset="utf-8"><main style="margin:25px"></main>',
        });
      if (!req.url().startsWith("http://127.0.0.1:3513/rpc/")) return r.abort();
      try {
        await r.fulfill({ json: { data: await rpc(req.postDataJSON()) } });
      } catch (e) {
        console.error(e.message);
        await r.fulfill({ json: { error: { message: e.message } } });
      }
    });
    await p.goto("http://127.0.0.1:3513/");
    for (const f of fs
      .readdirSync(".next/static/chunks")
      .filter((x) => x.endsWith(".css")))
      await p.addStyleTag({ path: ".next/static/chunks/" + f });
    await p.addScriptTag({
      content: `window.modules={};window.require=k=>modules[k];window.process={env:{NODE_ENV:'production'}};modules['@/lib/supabase/client']={createClient:()=>({rpc:(name,x)=>fetch('/rpc/'+name,{method:'POST',body:JSON.stringify(x)}).then(r=>r.json())})}`,
    });
    for (const [k, f] of Object.entries({
      react: "react/cjs/react.production",
      "react/jsx-runtime": "react/cjs/react-jsx-runtime.production",
      scheduler: "scheduler/cjs/scheduler.production",
      "react-dom": "react-dom/cjs/react-dom.production",
      "react-dom/client": "react-dom/cjs/react-dom-client.production",
      "lucide-react": "lucide-react/dist/cjs/lucide-react",
    }))
      await p.addScriptTag({
        content: `(function(exports){${fs.readFileSync("node_modules/" + f + ".js", "utf8")}\n})(modules['${k}']={})`,
      });
    const js = ts.transpileModule(
      fs.readFileSync("src/app/empresa/fiscal/" + file + ".tsx", "utf8"),
      {
        fileName: "a.tsx",
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
        },
      },
    ).outputText;
    await p.addScriptTag({
      content: `(function(exports){${js}})(modules.ui={});require('react-dom/client').createRoot(document.querySelector('main')).render(require('react').createElement(Object.values(modules.ui)[0],${JSON.stringify(props)}))`,
    });
    await fn(p);
  } finally {
    await browser.close();
  }
}
export async function medir(db, dia, com = true) {
  const tempos = [];
  const quantil = (xs, q) => {
    const a = xs.slice(1).sort((a, b) => a - b);
    return q === 0.5 && a.length % 2 === 0
      ? (a[a.length / 2 - 1] + a[a.length / 2]) / 2
      : a[Math.ceil(q * a.length) - 1];
  };
  await tela(
    "intelligence/painel",
    { hoje: "2020-01-01" },
    async (a) => {
      const t = performance.now();
      const x = (
        await db.query("select intelligence($1,$2,$3,$4,$5,$6) r", [
          a.p_de,
          a.p_ate,
          a.p_grupo,
          a.p_busca,
          a.p_pagina,
          a.p_lista,
        ])
      ).rows[0].r;
      if (a.p_de === dia)
        console.log(
          "RPC ms",
          Math.round(performance.now() - t),
          JSON.stringify(x).length,
        );
      return x;
    },
    async (p) => {
      const c = p.locator("#intelligence");
      const wait = async () => {
        await p.locator('#intelligence[aria-busy="false"]').waitFor();
        await p.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            ),
        );
        assert.equal(await c.locator("[role=alert]").count(), 0);
      };
      await wait();
      for (let i = 0; i < (com ? 21 : 4); i++) {
        for (const name of ["de", "ate"])
          await c.locator("input[name=" + name + "]").fill(dia);
        const resposta = p.waitForResponse(
          (r) =>
            r.url().endsWith("/rpc/intelligence") &&
            r.request().postDataJSON().p_de === dia,
        );
        const t = performance.now();
        await c.getByText("Consultar", { exact: true }).click();
        const res = await resposta;
        await wait();
        tempos.push(Math.round(performance.now() - t));
        const x = (await res.json()).data;
        assert.equal(x.vendas, 1000);
        if (com) {
          assert.ok(x.atual && x.cobertura.Conciliadas.quantidade === 1000);
          assert.ok((await c.innerText()).includes("Cobertura completa"));
        } else assert.ok(!x.atual);
      }
      console.log(
        com ? "Detalhada" : "Controle",
        tempos,
        "mediana",
        quantil(tempos, 0.5),
        "p95",
        quantil(tempos, 0.95),
      );
      if (com) {
        await c
          .getByLabel("Fonte", { exact: true })
          .selectOption("Contribuição");
        await wait();
        assert.ok((await c.innerText()).includes("lote "));
        await p.screenshot({ path: dir + "mil.png", fullPage: true });
      }
    },
  );
}
export async function foto(hash, ler, nome) {
  await tela(
    "xml/conciliacao",
    { hash },
    async (a) => ler(a.p_hash, a.p_decisao, undefined, a.p_taxa),
    async (p) => {
      await p.getByText("Conciliação de compras", { exact: true }).waitFor();
      if (nome === "parcial") {
        await p.setViewportSize({ width: 390, height: 844 });
        await p.getByText("Revisar sugestões e associar").first().click();
        await p
          .locator("details[open]")
          .getByLabel("Produto interno")
          .waitFor();
        assert.equal(
          await p
            .locator("details[open]")
            .getByLabel("Produto interno")
            .inputValue(),
          "",
        );
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      await p.screenshot({ path: dir + nome + ".png", fullPage: true });
      if (nome === "racao") {
        await p.getByLabel("Crédito hipotético (%)").fill("2");
        await p.getByText("Simular", { exact: true }).click();
        await p.getByText(/Crédito hipotético 0,52/).waitFor();
        assert.ok(
          await p
            .getByText("Aprovar conciliação", { exact: true })
            .isDisabled(),
        );
        await p.screenshot({ path: dir + "credito.png", fullPage: true });
      }
    },
  );
}
