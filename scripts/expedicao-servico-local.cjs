const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const { setTimeout: esperar } = require("node:timers/promises");
const { createClient } = require("@supabase/supabase-js");

const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key, SUPABASE_SERVICE_ROLE_KEY: adminKey } = process.env;
const email = "expedicao-piloto@aquaerp.invalid";

async function iniciar() {
  const db = createClient(url, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let conta;
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error("Não foi possível consultar a conta de serviço.");
    conta = data.users.find(usuario => usuario.email === email);
    if (conta || data.users.length < 100) break;
  }
  if (conta?.app_metadata?.aquaerp_servico !== "expedicao_piloto") {
    throw new Error("A conta exclusiva da expedição não foi provisionada.");
  }

  const password = randomBytes(36).toString("base64url");
  const { error } = await db.auth.admin.updateUserById(conta.id, { password });
  if (error) throw new Error("Não foi possível iniciar uma nova sessão de impressão.");
  const fila = createClient(url, key, { auth: { persistSession: false } });
  const login = await fila.auth.signInWithPassword({ email, password });
  if (login.error) throw new Error("A autenticação da conta exclusiva da expedição falhou.");

  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (name.startsWith("AQUA_BACKUP_") || ["SUPABASE_SERVICE_ROLE_KEY", "PSModulePath"].includes(name)) {
      delete env[name];
    }
  }
  const script = path.join(__dirname, "expedicao-windows.ps1");
  let conectado = false;
  try {
    for (;;) {
      const { data: ordem, error: falha } = await fila.rpc("tomar_ordem_expedicao");
      if (falha) {
        if (conectado) console.error("Conexão com a fila interrompida. Tentando novamente.");
        conectado = false;
        await esperar(10000);
        continue;
      }
      if (!conectado) {
        console.log("Serviço conectado à fila da expedição.");
        conectado = true;
      }
      if (!ordem?.id) {
        await esperar(4000);
        continue;
      }

      if (ordem.tipo === "liberar") {
        const { data, error: falhaComprovante } = await fila.rpc("comprovante_para_impressao", {
          p_id: ordem.id, p_tentativa: ordem.tentativa_id,
        });
        if (falhaComprovante || !data?.numero) throw new Error("Não foi possível carregar o comprovante de venda.");
        ordem.comprovante = data;
      }

      await new Promise((resolve, reject) => {
        const worker = spawn("powershell.exe", [
          "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-OrdemLocal",
        ], { env, windowsHide: true, stdio: ["pipe", "inherit", "inherit"] });
        worker.on("error", reject);
        worker.stdin.on("error", reject);
        worker.on("exit", code => code === 0 ? resolve() : reject(new Error("Falha no envio à Bematech.")));
        worker.stdin.end(JSON.stringify(ordem));
      });

      for (let tentativa = 1; ; tentativa++) {
        const { error: falhaConfirmacao } = await fila.rpc("confirmar_envio_expedicao", {
          p_id: ordem.id, p_tentativa: ordem.tentativa_id,
        });
        if (!falhaConfirmacao) break;
        if (tentativa === 3) throw new Error("Confira a via na Bematech antes de reenviar.");
        await esperar(2000);
      }
      console.log(`${ordem.comprovante ? "Comprovante" : "Ordem"} ${ordem.id} enviado à fila do Windows.`);
    }
  } finally {
    await fila.auth.stopAutoRefresh();
  }
}

iniciar().catch(error => { console.error(error.message); process.exitCode = 1; });
