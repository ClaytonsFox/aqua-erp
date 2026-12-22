import test from "node:test";
import assert from "node:assert/strict";
import { bancoFiscal, concluirMigracoes, instanciaFiscal } from "./fiscal-banco.mjs";

test("Fase 2.3 · matriz documental fictícia", async (t) => {
  const db =
    process.env.FISCAL_PG_LOCAL === "1"
      ? await (await import("./fiscal-postgres.mjs")).postgresFiscal()
      : instanciaFiscal();
  t.after(() => db.close());
  const q = async (sql, ...args) => (await db.query(sql, args)).rows;
  const one = async (...args) => (await q(...args))[0];
  await bancoFiscal(db);
  const [admin, operador, inativo] = await q("select id from usuarios order by email");
  const login = async (u) => {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claim.sub',$1,false)", u.id);
  };
  const [r1, r2] = await q(
    "insert into produtos(nome,categoria,unidade_medida,preco_venda,estoque_atual) values('Ração A','racao','unidade',20,2),('Ração B','racao','unidade',20,0) returning id",
  );
  const parceiro = await one(
    "insert into clientes_fornecedores(tipo,nome_razao_social) values ('ambos','Fictício') returning id",
  );
  await concluirMigracoes(db);
  const { dia } = await one("select current_date::text dia");
  const movimentar = async (produto, origem) => {
    await db.exec("reset role");
    await q(
      "insert into movimentacoes_estoque(produto_id,tipo,quantidade,custo_unitario,origem) values ($1,'entrada',5,10,$2)",
      produto.id,
      origem,
    );
    await login(admin);
  };
  await movimentar(r1, "Produção fictícia");
  await movimentar(r1, "Devolução parcial fictícia");
  await movimentar(r2, "Produção fictícia");
  await q(
    "select registrar_compra_boletos(gen_random_uuid(),$1)",
    JSON.stringify({
      fornecedor: parceiro.id,
      documento: "DOC-TESTE",
      entrada: dia,
      emissao: dia,
      total: 50,
      frete: 0,
      despesas: 0,
      seguro: 0,
      desconto: 0,
      itens: [{ produto_id: r1.id, quantidade: 5, custo: 10 }],
      boletos: [{ vencimento: dia, valor: 50 }],
    }),
  );
  const ler = async (p) => (await one("select consultar_procedencia($1) r", p.id)).r;
  const [abertura, propria, devolucao, revenda] = (await ler(r1)).lotes;
  const [outra] = (await ler(r2)).lotes;
  for (const l of [propria, outra])
    await q("select registrar_producao_comercial($1,'Registro de teste')", l.id);
  const perfil =
    await one(`insert into fiscal_perfis(empresa_id,estabelecimento,uf,regime,modalidade_ibs_cbs,inicio,estado,fonte)
 values(1,'TESTE','ZZ','Regime fictício','Modo fictício','2026-01-01','validado','Fonte teste') returning id`);
  const incompleto = await one(
    "insert into fiscal_perfis(empresa_id,estabelecimento,inicio) values(1,'SEM_REGIME','2026-01-01') returning id",
  );
  const semModo = await one(
    "insert into fiscal_perfis(empresa_id,estabelecimento,uf,regime,inicio,estado,fonte) values(1,'SEM_MODO','ZZ','Teste','2026-01-01','validado','Fonte') returning id",
  );
  const tributo = await one(
    "insert into fiscal_tributos(codigo,nome) values('TESTE','Tributo fictício') returning id",
  );
  const raiz = await one("insert into fiscal_grupos(nome) values('Rações') returning id");
  const [a, b] = await q(
    "insert into fiscal_grupos(nome,pai_id) values('Tratamento A',$1),('Tratamento B',$1) returning id",
    raiz.id,
  );
  const classificar = async (p, g) =>
    one(
      `insert into fiscal_classificacoes(produto_id,grupo_id,inicio,ncm,origem,fonte,justificativa)
 values($1,$2,'2026-01-01','00000000','0','Fonte teste','Teste estrutural') returning id`,
      p.id,
      g.id,
    );
  const c1 = await classificar(r1, a);
  await classificar(r2, b);
  const base = {
    perfil_id: perfil.id,
    tributo_id: tributo.id,
    operacao: "VENDA",
    destinatario: "CONTRIBUINTE",
    uf_origem: "ZZ",
    uf_destino: "ZZ",
    finalidade: "REVENDA",
    condicao: "TESTE",
    beneficio: "CENARIO",
  };
  const sim = async (extra = {}) =>
    (
      await one(
        "select simular_matriz($1) r",
        JSON.stringify({ ...base, data: "2027-02-01", lote: propria.id, ...extra }),
      )
    ).r;
  const aprovar = (id) => q("update fiscal_matriz set estado='aprovada' where id=$1", id);
  const regra = async (extra = {}, aprova = true) => {
    const col = {
      ...base,
      grupo_id: a.id,
      procedencia: "propria",
      inicio: "2027-01-01",
      fonte: "Fonte fictícia",
      fundamento: "Hipótese HML",
      tratamento: "A",
      ...extra,
    };
    const { id } = await one(
      `insert into fiscal_matriz(${Object.keys(col).join(",")}) values(${Object.keys(col).map((_, i) => "$" + (i + 1))}) returning id`,
      ...Object.values(col),
    );
    if (aprova) await aprovar(id);
    return id;
  };
  const controles = async () => {
    await db.exec("reset role");
    const resultado =
      await one(`select (select jsonb_agg(to_jsonb(p) order by id) from produtos p) produtos,
   (select jsonb_agg(to_jsonb(m) order by id) from movimentacoes_estoque m) movimentos,
   (select jsonb_agg(to_jsonb(f) order by id) from financeiro f) financeiro,
   (select jsonb_agg(to_jsonb(i) order by id) from itens_venda i) itens,
   dados_relatorios_vendas('mix',current_date,current_date,null,null,null,null,null)->'linhas' margem,
   dados_dre_gerencial(current_date,current_date) dre`);
    await login(admin);
    return resultado;
  };
  const antes = await controles();
  await t.test("regime e classificação não confirmados, devolução e abertura pendentes", async () => {
    assert.equal((await sim()).motivo, "classificacao_pendente");
    await q("update fiscal_classificacoes set estado='validado'");
    assert.equal((await sim({ perfil_id: incompleto.id })).motivo, "perfil_pendente");
    assert.equal((await sim({ perfil_id: semModo.id })).motivo, "perfil_pendente");
    assert.equal((await sim({ uf_origem: "YY" })).motivo, "perfil_pendente");
    assert.equal(
      (await sim({ lote: abertura.id, procedencia: "propria" })).fracoes[0].motivo,
      "abertura_sem_comprovacao",
    );
    assert.equal((await sim({ lote: devolucao.id })).fracoes[0].motivo, "devolucao_pendente");
    assert.equal((await sim({ operacao: "VENDA LIVRE" })).situacao, "pendente");
    assert.equal((await sim({ finalidade: "texto livre" })).situacao, "pendente");
    assert.equal((await sim({ beneficio: null })).motivo, "contexto_incompleto");
  });
  await t.test("aprovação explícita, fonte, auditoria e segregação", async () => {
    await assert.rejects(regra({ estado: "aprovada" }, false), /aprovação/);
    await assert.rejects(regra({ aliquota: 101 }), { code: "23514" });
    await assert.rejects(regra({ perfil_id: incompleto.id }), /regime/);
    await assert.rejects(regra({ fonte: null }), { code: "23514" });
    const id = await regra({ fim: "2027-02-28" }, false);
    assert.equal((await sim()).situacao, "ausente");
    for (const user of [operador, inativo]) {
      await login(user);
      await assert.rejects(sim(), /restrito/);
      assert.deepEqual(await q("select id from fiscal_matriz"), []);
      assert.deepEqual(await q("update fiscal_matriz set estado='aprovada' returning id"), []);
      await assert.rejects(regra({}, false));
    }
    await db.exec("set role anon");
    await assert.rejects(sim(), /permission denied/);
    await login(admin);
    await aprovar(id);
    await assert.rejects(
      q("update fiscal_matriz set tratamento='Alterado' where id=$1", id),
      /protegida/,
    );
    const log = await q("select * from fiscal_auditoria where versao=$1 order by sequencia", id);
    assert.equal(log.length, 2);
    assert.equal(log[1].autor, admin.id);
    assert.equal(log[1].atual.estado, "aprovada");
  });
  await t.test("rações distintas, vigência inclusiva e nenhuma alíquota implícita", async () => {
    await regra({ grupo_id: b.id, tratamento: "B" });
    await regra({ inicio: "2027-03-01", tratamento: "A2" });
    assert.equal((await sim({ data: "2026-12-31" })).situacao, "ausente");
    for (const data of ["2027-01-01", "2027-02-28"]) {
      const r = await sim({ data });
      assert.equal(r.situacao, "aplicavel");
      assert.equal(r.calculo_habilitado, false);
      assert.equal(r.fracoes[0].regras[0].tratamento, "A");
      assert.equal(r.fracoes[0].regras[0].aliquota, null);
    }
    assert.equal((await sim({ data: "2027-03-01" })).fracoes[0].regras[0].tratamento, "A2");
    assert.equal((await sim({ lote: outra.id })).fracoes[0].regras[0].tratamento, "B");
    assert.equal((await sim({ beneficio: "OUTRO" })).situacao, "ausente");
    assert.equal((await sim({ destinatario: "ISENTO" })).situacao, "ausente");
  });
  await t.test("UF, município, operações, condição e classificação individual", async () => {
    const interestadual = { uf_destino: "YY", municipio_destino: "0000000" };
    await regra({
      ...interestadual,
      grupo_id: null,
      classificacao_id: c1.id,
      tratamento: "INTER",
      cfop: "0000",
      csosn: "000",
      cst: "00",
      cbenef: "TESTE",
      cclasstrib: "000000",
      aliquota: 1.23,
      reducao: 2,
      diferimento: 3,
    });
    assert.equal((await sim({ uf_destino: "YY" })).fracoes[0].motivo, "municipio_pendente");
    assert.equal((await sim({ ...interestadual, municipio_destino: "1111111" })).situacao, "ausente");
    const r = await sim(interestadual);
    assert.equal(r.situacao, "aplicavel");
    assert.equal(r.fracoes[0].regras[0].aliquota, 1.23);
    assert.equal((await sim({ condicao: "OUTRA" })).situacao, "ausente");
    for (const operacao of ["COMPRA", "TRANSFERENCIA", "DEVOLUCAO", "OUTRA"]) {
      await regra({ operacao, tratamento: operacao });
      assert.equal((await sim({ operacao })).fracoes[0].regras[0].tratamento, operacao);
    }
    await regra({ procedencia: "terceiros", tratamento: "REVENDA" });
    assert.equal((await sim({ lote: revenda.id })).fracoes[0].regras[0].tratamento, "REVENDA");
    assert.deepEqual(await controles(), antes);
  });
  const venda = async (lotes) => {
    const v = await one(
      "select id from registrar_venda_erp($1,current_date,'a_vista',1,null,false,true,false,null,$2,null,0)",
      parceiro.id,
      JSON.stringify([{ produto_id: r1.id, quantidade: lotes.length, preco_unitario: 20, desconto: 0 }]),
    );
    const s = (await ler(r1)).saidas.at(-1);
    await q(
      "select alocar_procedencia($1,$2)",
      s.movimento,
      JSON.stringify(lotes.map((l) => ({ lote: l.id, quantidade: 1 }))),
    );
    return { id: v.id, saida: s.movimento, lote: null };
  };
  const registrar = async (v, finalidade) => {
    const s = (await ler(r1)).saidas.find((x) => x.movimento === v.saida);
    for (const a of s.alocacoes)
      await q(
        "select finalidade_fiscal($1,$2,$3,'Teste registrado',$4,0)",
        v.saida,
        a.lote,
        finalidade,
        a.instante,
      );
  };
  await t.test("finalidade registrada não comprova abertura mista", async () => {
    const v = await venda([abertura]);
    await registrar(v, "REVENDA");
    const r = await sim(v);
    assert.equal(r.fracoes[0].finalidade, "REVENDA");
    assert.equal(r.fracoes[0].motivo, "abertura_sem_comprovacao");
    assert.deepEqual(r.fracoes[0].regras, []);
  });
  await t.test("venda mista, finalidade legada, conflito de escopo e cancelamento", async () => {
    const v = await venda([propria, revenda]);
    await registrar(v, "Descrição livre");
    assert.equal((await sim(v)).fracoes[0].motivo, "finalidade_pendente");
    await registrar(v, "REVENDA");
    const controle = await controles();
    const r = await sim({ ...v, finalidade: "OUTRA" });
    assert.equal(r.situacao, "aplicavel");
    assert.deepEqual(
      r.fracoes.map((f) => [f.quantidade, f.regras[0].tratamento]),
      [
        [1, "A"],
        [1, "REVENDA"],
      ],
    );
    await regra({ grupo_id: raiz.id, tratamento: "Grupo amplo" });
    const conflito = await sim(v);
    assert.equal(conflito.situacao, "conflitante");
    assert.equal(conflito.fracoes[0].regras.length, 2);
    assert.equal(conflito.fracoes[1].situacao, "aplicavel");
    assert.deepEqual(await controles(), controle);
    await q("select cancelar_venda_integral($1,40,'Cancelamento fictício',false,null)", v.id);
    assert.equal((await sim(v)).motivo, "saida_estornada");
  });
});
