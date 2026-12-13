import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { access, mkdir, rename, rm, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { acessoNegado, cabecalhosDownload, sessaoAdministrativa } from "@/lib/seguranca-admin";

const executar = promisify(execFile);
let emAndamento = false;

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao") return acessoNegado(403);
  const sessao = await sessaoAdministrativa();
  if (!sessao.autorizado) return acessoNegado(sessao.status);
  const origem = request.headers.get("origin");
  if (origem !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") return acessoNegado(403);
  if (emAndamento) return Response.json({ erro: "Já existe um backup em andamento neste servidor." }, { status: 409 });

  const {
    AQUA_BACKUP_DIR: diretorio, AQUA_BACKUP_PG_DUMP: pgDump, AQUA_BACKUP_PG_RESTORE: pgRestore,
    AQUA_BACKUP_HOST: host, AQUA_BACKUP_USER: usuario, AQUA_BACKUP_PORT: porta = "5432",
    AQUA_BACKUP_DB: banco = "postgres", AQUA_BACKUP_CA: certificado, AQUA_BACKUP_PGPASS: pgpass,
  } = process.env;
  if (!host || !usuario || !diretorio || !pgDump || !pgRestore || !certificado || !pgpass ||
    ![diretorio, pgDump, pgRestore, certificado, pgpass].every(isAbsolute)) {
    return Response.json({ erro: "O backup técnico ainda precisa ser configurado neste servidor." }, { status: 503 });
  }

  emAndamento = true;
  const nome = `aqua-erp-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}.dump`;
  const parcial = join(diretorio, nome + ".partial");
  const final = join(diretorio, nome);
  try {
    await Promise.all([pgDump, pgRestore, certificado, pgpass].map(caminho => access(caminho)));
    await mkdir(diretorio, { recursive: true, mode: 0o700 });
    const opcoes = { windowsHide: true, timeout: 240_000, maxBuffer: 1024 * 1024 };
    await executar(pgDump, ["--no-password", "--format=custom", "--lock-wait-timeout=15s", "--file", parcial], {
      ...opcoes,
      env: {
        ...process.env, PGHOST: host, PGPORT: porta, PGDATABASE: banco, PGUSER: usuario, PGPASSFILE: pgpass,
        PGSSLMODE: "verify-full", PGSSLROOTCERT: certificado, PGCONNECT_TIMEOUT: "12", PGAPPNAME: "AquaERP backup administrativo",
        PGPASSWORD: undefined, PGSERVICE: undefined, PGHOSTADDR: undefined,
      },
    });
    await executar(pgRestore, ["--exit-on-error", "--file", process.platform === "win32" ? "NUL" : "/dev/null", parcial], opcoes);
    await rename(parcial, final);
    const { size } = await stat(final);
    const arquivo = Readable.toWeb(createReadStream(final)) as ReadableStream<Uint8Array>;
    return new Response(arquivo, { headers: { ...cabecalhosDownload(nome, "application/octet-stream"), "Content-Length": String(size) } });
  } catch {
    await rm(parcial, { force: true }).catch(() => undefined);
    return Response.json({ erro: "Falha ao gerar ou validar o backup. Verifique as ferramentas e a conexão PostgreSQL no servidor." }, { status: 502 });
  } finally {
    emAndamento = false;
  }
}
