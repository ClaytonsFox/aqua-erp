// Executar somente no laboratório local com os três usuários fictícios pré-cadastrados.
import assert from "node:assert/strict";

const senha = process.env.FISCAL_SENHA_TESTE;
if (!senha) throw new Error("Defina a senha dos usuários descartáveis.");

async function sessao(numero) {
  const resposta = await fetch("http://127.0.0.1:55439/token?grant_type=password", {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: numero + "@example.invalid", password: senha }),
  });
  assert.equal(resposta.status, 200);
  const { access_token, user } = await resposta.json();
  assert.ok(access_token && user.id);
  return { token: access_token, id: user.id };
}

async function api(usuario, rota, method = "GET", body) {
  const resposta = await fetch("http://127.0.0.1:55440/" + rota, {
    method,
    redirect: "error",
    headers: {
      ...(usuario ? { Authorization: "Bearer " + usuario.token } : {}),
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body && JSON.stringify(body),
  });
  return { status: resposta.status, data: await resposta.json() };
}

const admin = await sessao(1);
const operador = await sessao(2);
const inativo = await sessao(3);
const perfil = await api(operador, "usuarios?select=nivel_acesso&id=eq." + operador.id);
assert.equal(perfil.data[0].nivel_acesso, "operador");
const regras = await api(admin, "fiscal_regras?estado=eq.aprovada");
assert.equal(regras.status, 200);
assert.ok(regras.data.length);
const regra = regras.data[0];
for (const user of [operador, inativo]) {
  for (const tabela of ["perfis", "classificacoes", "tributos", "regras", "auditoria"]) {
    assert.deepEqual(await api(user, "fiscal_" + tabela), { status: 200, data: [] });
  }
  assert.equal(
    (await api(user, "fiscal_tributos", "POST", { codigo: "BLOQUEADO", nome: "Teste" })).status,
    403,
  );
  assert.deepEqual(await api(user, "fiscal_regras?id=eq." + regra.id, "PATCH", { estado: "pendente" }), {
    status: 200,
    data: [],
  });
}
assert.equal((await api(null, "fiscal_perfis")).status, 401);
console.log("Auth e PostgREST: administrador, operador, inativo e anônimo conferidos.");

const novo = await api(admin, "fiscal_regras", "POST", {
  perfil_id: regra.perfil_id,
  classificacao_id: regra.classificacao_id,
  tributo_id: regra.tributo_id,
  operacao: "TESTE_" + crypto.randomUUID().replaceAll("-", "").toUpperCase(),
  condicao: "DEMO",
  destinatario: "TESTE",
  uf_destino: "PR",
  inicio: "2027-01-01",
  fim: "2027-12-31",
});
assert.equal(novo.status, 201);
const id = novo.data[0].id;
const rota = "fiscal_regras?id=eq." + id;
assert.equal(novo.data[0].estado, "pendente");
assert.equal((await api(admin, rota, "PATCH", { estado: "aprovada" })).status, 400);
const aprovado = await api(admin, rota, "PATCH", {
  estado: "aprovada",
  fonte: "Exemplo fictício",
  fundamento: "Homologação",
});
assert.equal(aprovado.data[0].estado, "aprovada");
const log = await api(admin, "fiscal_auditoria?versao=eq." + id + "&order=sequencia.asc");
assert.equal(log.data.length, 2);
assert.equal(log.data[1].autor, admin.id);
assert.equal(log.data[1].anterior.estado, "pendente");
assert.equal(log.data[1].atual.estado, "aprovada");
assert.equal((await api(admin, "fiscal_auditoria?versao=eq." + id, "DELETE")).status, 403);
console.log("Regra pendente, recusa sem fonte, aprovação, autoria e proteção da trilha conferidas.");
