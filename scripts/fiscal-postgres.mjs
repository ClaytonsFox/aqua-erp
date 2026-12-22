import pg from "pg";
import { randomUUID } from "node:crypto";

// Aceita somente o cluster de laboratório em loopback, com uma base modelo de Auth vazia.
// Nunca consome DATABASE_URL nem configurações da aplicação.
export async function postgresFiscal() {
  const password = process.env.FISCAL_LAB_PASSWORD;
  if (!password) throw new Error("Defina a senha temporária do laboratório.");
  const conectar = async (database) => {
    const c = new pg.Client({
      host: "127.0.0.1",
      port: 55438,
      user: "postgres",
      database,
      password,
      ssl: false,
      connectionTimeoutMillis: 5000,
      application_name: "fiscal-hml",
    });
    await c.connect();
    return c;
  };
  const nome = "fiscal_teste_" + randomUUID().replaceAll("-", "");
  const controle = await conectar("postgres");
  try {
    const { rows } = await controle.query(`select 1 from pg_database
      where datname='fiscal_template' and inet_server_addr()='127.0.0.1'::inet
        and inet_server_port()=55438 and shobj_description(oid,'pg_database')='xicotti-lab-descartavel'`);
    if (rows.length !== 1) throw new Error("Cluster isolado não identificado.");
    await controle.query("create database " + nome + " template fiscal_template");
  } finally {
    await controle.end();
  }
  const c = await conectar(nome);
  const close = async () => {
    await c.end();
    const admin = await conectar("postgres");
    try {
      await admin.query("drop database " + nome);
    } finally {
      await admin.end();
    }
  };
  try {
    const { rows } = await c.query("select count(*) from auth.users");
    if (rows[0].count !== "0") throw new Error("A base modelo deve estar vazia.");
    return {
      nativo: true,
      sessao: () => conectar(nome),
      close,
      query: c.query.bind(c),
      exec: (texto) => c.query(texto),
    };
  } catch (e) {
    await close();
    throw e;
  }
}
