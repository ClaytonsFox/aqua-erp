import test from "node:test";
import assert from "node:assert/strict";
import {
  bancoFiscal,
  instanciaFiscal,
  concluirMigracoes,
  verificarCompatibilidade,
} from "./fiscal-banco.mjs";

test("Fiscal 1.0 em PostgreSQL descartável", async (t) => {
  const db =
    process.env.FISCAL_PG_LOCAL === "1"
      ? await (await import("./fiscal-postgres.mjs")).postgresFiscal()
      : instanciaFiscal();
  t.after(() => db.close());
  const query = async (statement, ...args) => (await db.query(statement, args)).rows;
  await bancoFiscal(db);
  await t.test("compatibilidade não altera a função após 20270110", async () => {
    assert.equal(await verificarCompatibilidade(db), true);
  });
  const [admin, operator, inactive] = await query("select id from usuarios order by email");
  assert.equal(
    (await query("select nivel_acesso from usuarios where id=$1", operator.id))[0].nivel_acesso,
    "operador",
  );
  const login = async (user) => {
    await db.exec("set role authenticated");
    await query("select set_config('request.jwt.claim.sub',$1,false)", user.id);
  };
  const [product] = await query(
    "insert into produtos(nome,categoria,unidade_medida,preco_venda) values ('Teste','racao','unidade',20) returning id",
  );
  const [partner] = await query(
    "insert into clientes_fornecedores(tipo,nome_razao_social) values ('ambos','Teste') returning id",
  );
  const [{ day }] = await query("select current_date::text as day");
  await login(admin);
  const purchase = async () =>
    query(
      "select registrar_compra_boletos(gen_random_uuid(),$1)",
      JSON.stringify({
        fornecedor: partner.id,
        entrada: day,
        emissao: day,
        frete: 12,
        despesas: 3,
        seguro: 1,
        desconto: 6,
        total: 110,
        itens: [{ produto_id: product.id, quantidade: 10, custo: 10 }],
        boletos: [{ vencimento: day, valor: 110 }],
      }),
    );
  const sale = async () =>
    (
      await query(
        `select id,total from registrar_venda_erp($1,current_date,'a_vista',
    1,null,false,true,false,null,$2,null,0)`,
        partner.id,
        JSON.stringify([{ produto_id: product.id, quantidade: 2, preco_unitario: 20, desconto: 0 }]),
      )
    )[0];
  const snapshot = async () => {
    await db.exec("reset role");
    const result = (
      await query(
        `select estoque_atual::int estoque,valor_estoque::float8 valor,
      (select sum(valor_original)::int from financeiro where tipo='pagar' and status<>'cancelado') pagar,
      (select sum(valor_original)::int from financeiro where tipo='receber' and status<>'cancelado') receber,
      (select jsonb_agg(to_jsonb(i) order by i.id) from itens_venda i) itens,
      dados_relatorios_vendas('mix',current_date,current_date,null,null,null,null,null)->'linhas' mix,
      dados_dre_gerencial(current_date,current_date) dre from produtos where id=$1`,
        product.id,
      )
    )[0];
    await login(admin);
    return result;
  };
  await purchase();
  const first = await sale();
  const before = await snapshot();
  assert.equal(Number(first.total), 40);
  assert.equal(before.mix[0].margem, 18);
  assert.deepEqual([before.estoque, before.valor, before.pagar, before.receber], [8, 88, 110, 40]);
  await db.exec("reset role");
  await concluirMigracoes(db);
  await login(admin);
  assert.deepEqual(await snapshot(), before);

  // A ausência de qualquer cadastro fiscal não pode impedir a operação.
  const probe = await sale();
  await query("select cancelar_venda_integral($1,40,'Sem cadastro fiscal',false,null)", probe.id);
  const baseline = await snapshot();
  assert.deepEqual(
    [baseline.estoque, baseline.valor, baseline.pagar, baseline.receber],
    [8, 88, 110, 40],
  );
  const [tax] = await query(
    "insert into fiscal_tributos(codigo,nome) values ('TESTE','Fictício') returning id",
  );
  const resolve = async (date, recipient = "TESTE") =>
    (
      await query(
        `
    select consultar_fiscal_fase1(1::smallint,'MATRIZ',$1,$2,$3,'VENDA',$4,'ZZ','CENARIO') as result`,
        product.id,
        tax.id,
        date,
        recipient,
      )
    )[0].result;

  await t.test("RLS para operador, administrador inativo e anônimo", async () => {
    for (const user of [operator, inactive]) {
      await login(user);
      assert.deepEqual(await query("select * from fiscal_tributos"), []);
      assert.deepEqual(await query("select * from fiscal_auditoria"), []);
      assert.equal(await resolve(day), null);
      await assert.rejects(query("insert into fiscal_tributos(codigo,nome) values ('B','Teste')"), {
        code: "42501",
      });
    }
    await db.exec("set role anon");
    await assert.rejects(query("select * from fiscal_perfis"), { code: "42501" });
    await login(admin);
  });

  const profile = async (from, to, regime) =>
    (
      await query(
        `
    insert into fiscal_perfis(empresa_id,estabelecimento,uf,regime,modalidade_ibs_cbs,inicio,fim,estado,fonte)
    values(1,'MATRIZ','ZZ',$1,'MODALIDADE FICTÍCIA',$2,$3,'validado','Teste') returning id`,
        regime,
        from,
        to,
      )
    )[0];
  const old = await profile("2026-01-01", "2026-12-31", "A");
  const current = await profile("2027-01-01", null, "B");
  await t.test("limites inclusivos, intervalo inválido e versão anterior preservada", async () => {
    assert.equal((await resolve("2026-12-31")).perfil, old.id);
    assert.equal((await resolve("2027-01-01")).perfil, current.id);
    assert.equal((await resolve("2025-12-31")).situacao, "perfil_pendente");
    await assert.rejects(profile("2026-12-31", null, "C"), { code: "23P01" });
    await assert.rejects(profile("2025-02-01", "2025-01-01", "C"), /range|check/);
    await assert.rejects(query("update fiscal_perfis set regime='Z' where id=$1", old.id), /protegida/);
    await assert.rejects(query("delete from fiscal_perfis"), { code: "42501" });
  });

  const [classification] = await query(
    `insert into fiscal_classificacoes(produto_id,inicio)
    values ($1,'2027-01-01') returning id`,
    product.id,
  );
  const rule = () =>
    query(
      `insert into fiscal_regras(perfil_id,classificacao_id,tributo_id,
    operacao,destinatario,uf_destino,condicao,inicio,fim)
    values ($1,$2,$3,'VENDA','TESTE','ZZ','CENARIO','2027-02-01','2027-02-28') returning id`,
      current.id,
      classification.id,
      tax.id,
    );
  const [draft] = await rule();
  const approve = (id) =>
    query(
      "update fiscal_regras set estado='aprovada',fonte='Teste',fundamento='Simulação' where id=$1",
      id,
    );
  await t.test("pendências, fonte obrigatória, contexto e histórico auditável", async () => {
    assert.equal((await resolve("2027-02-01")).situacao, "classificacao_pendente");
    await assert.rejects(approve(draft.id), /vigência/);
    await query("insert into fiscal_grupos(nome) values ('Teste fictício')");
    await assert.rejects(query("update fiscal_classificacoes set estado='validado'"), { code: "23514" });
    await query(
      "update fiscal_classificacoes set ncm='00000000',origem='0',fonte='Teste',justificativa='Teste fictício',grupo_id=(select id from fiscal_grupos limit 1)",
    );
    await query("update fiscal_classificacoes set estado='validado'");
    assert.equal((await resolve("2027-02-01")).situacao, "regra_pendente");
    await assert.rejects(query("update fiscal_regras set estado='aprovada'"), { code: "23514" });
    await assert.rejects(query("update fiscal_regras set csosn='A' where id=$1", draft.id), {
      code: "23514",
    });
    await query("update fiscal_regras set csosn='000',cbenef='TESTE' where id=$1", draft.id);
    await approve(draft.id);
    await assert.rejects(approve((await rule())[0].id), { code: "23P01" });
    for (const date of ["2027-02-01", "2027-02-28"]) {
      const result = await resolve(date);
      assert.equal(result.regra, draft.id);
      assert.equal(result.aliquota, null);
      assert.equal(result.calculo_habilitado, false);
    }
    assert.equal((await resolve("2027-02-01", "OUTRO")).regra, null);
    assert.equal((await resolve("2027-03-01")).regra, null);
    const [preparacao, log] = await query(
      "select * from fiscal_auditoria where versao=$1 and anterior is not null order by sequencia",
      draft.id,
    );
    assert.equal(preparacao.atual.estado, "pendente");
    assert.equal(preparacao.atual.csosn, "000");
    assert.equal(preparacao.atual.cbenef, "TESTE");
    assert.equal(log.autor, admin.id);
    assert.equal(log.anterior.estado, "pendente");
    assert.equal(log.atual.estado, "aprovada");
    await assert.rejects(query("delete from fiscal_auditoria"), { code: "42501" });
    await query("update fiscal_perfis set fim='2099-12-31' where id=$1", current.id);
    assert.equal((await resolve("2100-01-01")).perfil, null);
  });
  await t.test("operador não aprova, não altera vigência e não forja auditoria", async () => {
    await login(operator);
    for (const tabela of ["fiscal_perfis", "fiscal_regras", "fiscal_classificacoes"]) {
      assert.deepEqual(await query("select id from " + tabela), []);
      assert.deepEqual(await query("update " + tabela + " set fim=current_date returning id"), []);
    }
    assert.deepEqual(
      await query("update fiscal_regras set estado='aprovada' where estado='pendente' returning id"),
      [],
    );
    await assert.rejects(query("insert into fiscal_auditoria(tabela) values ('teste')"), {
      code: "42501",
    });
    await login(admin);
    assert.equal((await resolve("2027-02-01")).regra, draft.id);
  });
  await t.test("compra, custo histórico, estoque, títulos, DRE e cancelamento", async () => {
    assert.deepEqual(await snapshot(), baseline);
    const cancel = (id) =>
      query("select cancelar_venda_integral($1,40,'Teste de cancelamento',false,null)", id);
    await cancel(first.id);
    const cancelled = await snapshot();
    assert.deepEqual([cancelled.estoque, cancelled.valor, cancelled.receber], [10, 110, null]);
    await purchase();
    const second = await sale();
    const after = await snapshot();
    assert.deepEqual([after.estoque, after.valor, after.pagar, after.receber], [18, 198, 220, 40]);
    await cancel(second.id);
    assert.equal((await snapshot()).estoque, 20);
  });

  await t.test("cartão gera repasses somente na aprovação e não duplica parcelas", async (cartao) => {
    await db.exec("reset role");
    const [conta] = await query(
      "insert into contas_financeiras(nome,tipo) values ('Banco HML','conta_corrente') returning id",
    );
    const [plano] = await query(
      `insert into adquirentes_cartoes(nome,conta_financeira_id,taxa_credito_parcelado,modalidade,prazo_recebimento_dias,regra_prazo)
      values ('Plano HML',$1,3,'cartao_credito_parcelado',30,'dias_por_parcela') returning id`,
      conta.id,
    );
    await login(admin);
    const [venda] = await query(
      `select id from registrar_venda_erp($1,current_date,'cartao_credito_parcelado',3,$2,false,true,false,null,$3,null,0)`,
      partner.id,
      plano.id,
      JSON.stringify([{ produto_id: product.id, quantidade: 3, preco_unitario: 20, desconto: 0 }]),
    );
    const parcelas = () =>
      query(
        "select valor_bruto,valor_taxa,valor_liquido from financeiro where venda_id=$1 and status<>'cancelado'",
        venda.id,
      );
    assert.equal((await parcelas()).length, 0);
    const confirmar = () =>
      query("select receber_cartao_integral($1,60,'cartao_credito_parcelado',$2,3)", venda.id, plano.id);
    await confirmar();
    await assert.rejects(confirmar(), /já recebida/);
    const repasses = await parcelas();
    assert.equal(repasses.length, 3);
    for (const parcela of repasses)
      assert.deepEqual(
        [+parcela.valor_bruto, +parcela.valor_taxa, +parcela.valor_liquido],
        [20, 0.6, 19.4],
      );
    await cartao.test(
      "reaplicar com recebimento existente preserva todos os títulos e o relatório",
      async () => {
        const titulos = () => query("select to_jsonb(f) as titulo from financeiro f order by id");
        const anteriores = await titulos();
        assert.ok(anteriores.length >= 3);
        const saldos = await snapshot();
        await db.exec("reset role");
        assert.equal(await verificarCompatibilidade(db), true);
        await login(admin);
        assert.deepEqual(await titulos(), anteriores);
        assert.deepEqual(await snapshot(), saldos);
        await assert.rejects(confirmar(), /já recebida/);
        assert.equal((await parcelas()).length, 3);
      },
    );
  });
  await t.test("2.2 grupos, subgrupos e permissões", async () => {
    await login(admin);
    const [root] = await query("insert into fiscal_grupos(nome) values('Grupo fictício') returning id");
    const [sub] = await query(
      "insert into fiscal_grupos(nome,pai_id) values('Subgrupo fictício',$1) returning id",
      root.id,
    );
    await assert.rejects(
      query("insert into fiscal_grupos(nome,pai_id) values('Indevido',$1)", sub.id),
      /principal/,
    );
    await assert.rejects(query("insert into fiscal_grupos(nome) values(' GRUPO FICTÍCIO ')"), {
      code: "23505",
    });
    await query("update fiscal_grupos set nome='Subgrupo revisado' where id=$1", sub.id);
    assert.equal((await query("select autor from fiscal_auditoria where versao=$1", sub.id)).length, 2);
    for (const user of [operator, inactive]) {
      await login(user);
      assert.deepEqual(await query("select * from fiscal_grupos"), []);
      await assert.rejects(query("insert into fiscal_grupos(nome) values('Indevido')"));
      await assert.rejects(
        query(
          "select rascunhos_fiscais(array[$1::uuid],$2,current_date,null,null,null,null,null,null)",
          product.id,
          sub.id,
        ),
        /restrito/,
      );
    }
    await db.exec("set role anon");
    await assert.rejects(query("select * from fiscal_grupos"), /permission denied/);
    await login(admin);
  });
  await t.test("2.2 lote atômico, vigência, validação separada e auditoria", async () => {
    const [sub] = await query("select id from fiscal_grupos where pai_id is not null");
    const ids = (
      await query(
        "insert into produtos(nome,categoria,unidade_medida,preco_venda) values ('Fictício A','racao','unidade',20),('Fictício B','racao','unidade',30) returning id",
      )
    ).map((x) => x.id);
    const control = await snapshot();
    const batch = (list) =>
      query(
        "select rascunhos_fiscais($1,$2,current_date,null,null,null,null,null,null) n",
        list,
        sub.id,
      );
    await assert.rejects(batch([...ids, ids[0]]), /distintos/);
    await assert.rejects(batch([...ids, "ffffffff-ffff-ffff-ffff-ffffffffffff"]), /inexistente/);
    assert.equal(
      (await query("select * from fiscal_classificacoes where grupo_id=$1", sub.id)).length,
      0,
    );
    await db.exec("reset role; revoke update on produtos from authenticated");
    await login(admin);
    assert.equal((await batch(ids))[0].n, 2);
    await assert.rejects(batch(ids), /rascunho/);
    const rows = await query("select * from fiscal_classificacoes where grupo_id=$1", sub.id);
    assert.ok(rows.every((x) => x.estado === "pendente" && !x.ncm && !x.gtin && !x.origem));
    const id = rows[0].id;
    const approve = () => query("update fiscal_classificacoes set estado='validado' where id=$1", id);
    await assert.rejects(approve(), { code: "23514" });
    const fields =
      "ncm='00000000',origem='0',cest='0000000',gtin='00000000',justificativa='Exemplo fictício',fonte='Documento fictício'";
    await assert.rejects(
      query("update fiscal_classificacoes set " + fields + ",estado='validado' where id=$1", id),
      { code: "23514" },
    );
    await assert.rejects(query("update fiscal_classificacoes set cest='ABC' where id=$1", id), {
      code: "23514",
    });
    await query("update fiscal_classificacoes set " + fields + " where id=$1", id);
    await approve();
    await assert.rejects(
      query("update fiscal_classificacoes set grupo_id=null where id=$1", id),
      /protegida/,
    );
    const audit = await query(
      "select anterior,atual,autor from fiscal_auditoria where versao=$1 order by sequencia",
      id,
    );
    assert.equal(audit.length, 3);
    assert.equal(audit.at(-1).anterior.estado, "pendente");
    assert.equal(audit.at(-1).atual.estado, "validado");
    assert.equal(audit.at(-1).autor, admin.id);
    assert.deepEqual(await snapshot(), control);
  });
});
