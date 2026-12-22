import test from "node:test";
import assert from "node:assert/strict";
import { bancoFiscal, concluirMigracoes, instanciaFiscal } from "./fiscal-banco.mjs";

test("Procedência 2.1 — dados fictícios", async (t) => {
  const db =
    process.env.FISCAL_PG_LOCAL === "1"
      ? await (await import("./fiscal-postgres.mjs")).postgresFiscal()
      : instanciaFiscal();
  t.after(() => db.close());
  const q = async (sql, ...args) => (await db.query(sql, args)).rows;
  await bancoFiscal(db);
  const [admin, operator, inactive] = await q("select id from usuarios order by email");
  const [product, other] =
    await q(`insert into produtos(nome,categoria,unidade_medida,preco_venda,estoque_atual)
    values ('Misto','racao','unidade',20,3),('Outro','racao','unidade',20,1) returning id`);
  const [partner] = await q(
    "insert into clientes_fornecedores(tipo,nome_razao_social) values ('ambos','Teste') returning id",
  );
  const [{ day }] = await q("select current_date::text as day");
  await concluirMigracoes(db);
  const login = async ({ id }) => {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claim.sub',$1,false)", id);
  };
  const read = async (id = product.id) => (await q("select consultar_procedencia($1) r", id))[0].r;
  const allocate = (id, ...pairs) =>
    q(
      "select alocar_procedencia($1,$2)",
      id,
      JSON.stringify(pairs.map(([lote, quantidade]) => ({ lote, quantidade }))),
    );
  const own = (id, ref, op = null) => q("select registrar_producao_comercial($1,$2,$3)", id, ref, op);
  const sell = async () =>
    (
      await q(
        `select id from registrar_venda_erp($1,current_date,'a_vista',
    1,null,false,true,false,null,$2,null,0)`,
        partner.id,
        JSON.stringify([{ produto_id: product.id, quantidade: 2, preco_unitario: 20, desconto: 0 }]),
      )
    )[0].id;
  await login(admin);
  const [old] = (await read()).lotes;
  const [foreign] = (await read(other.id)).lotes;
  await t.test("abertura pendente e acesso restrito inclusive às trilhas", async () => {
    assert.equal(old.procedencia, "pendente");
    assert.equal(old.quantidade, 3);
    await assert.rejects(own(old.id, "Falso"), /incompatível/);
    for (const user of [operator, inactive]) {
      await login(user);
      await assert.rejects(read(), /restrito/);
      await assert.rejects(allocate(old.id), /restrito/);
      await assert.rejects(own(old.id, "Falso"), /restrito/);
    }
    await db.exec("set role anon");
    await assert.rejects(read(), /permission denied/);
    await login(admin);
    await assert.rejects(q("delete from private.alocacoes_comerciais"), /permission denied/);
  });
  await db.exec("reset role");
  const [op] = await q(
    "insert into lotes_operacionais_estoque(produto_id,nome,viveiro,saldo) values ($1,'L01','V01',0) returning id",
    product.id,
  );
  await login(admin);
  await q(
    "select registrar_compra_boletos(gen_random_uuid(),$1)",
    JSON.stringify({
      fornecedor: partner.id,
      documento: "NF-TESTE",
      entrada: day,
      emissao: day,
      total: 100,
      frete: 0,
      despesas: 0,
      seguro: 0,
      desconto: 0,
      itens: [{ produto_id: product.id, quantidade: 10, custo: 10 }],
      boletos: [{ vencimento: day, valor: 100 }],
    }),
  );
  await db.exec("reset role");
  await q(
    "insert into movimentacoes_estoque(produto_id,tipo,quantidade,custo_unitario) values($1,'entrada',1,10)",
    product.id,
  );
  await login(admin);
  const [, buy, local] = (await read()).lotes;
  await t.test("compra documentada e produção com entrada e lote operacional", async () => {
    assert.equal(buy.procedencia, "terceiros");
    assert.ok(buy.compra && buy.entrada);
    assert.equal(buy.fornecedor, partner.id);
    assert.equal(buy.documento, "NF-TESTE");
    await assert.rejects(own(buy.id, "Falso"), /incompatível/);
    await own(local.id, "PROD-01", op.id);
    const l = (await read()).lotes[2];
    assert.equal(l.procedencia, "propria");
    assert.ok(l.entrada);
    assert.equal(l.producao.operacional, op.id);
    assert.equal(l.producao.autor, admin.id);
  });
  const venda = await sell();
  const [s] = (await read()).saidas;
  const id = s.movimento;
  await t.test(
    "rejeita excesso, fração inválida, negativo, duplicação, outro produto e soma parcial",
    async () => {
      for (const args of [
        [[local.id, 2]],
        [[buy.id, 1.0001]],
        [[buy.id, -1]],
        [[buy.id, 0]],
        [
          [buy.id, 1],
          [buy.id, 1],
        ],
        [[foreign.id, 1]],
        [[buy.id, 1]],
        [
          [buy.id, 2],
          [local.id, 1],
        ],
      ]) {
        await assert.rejects(allocate(id, ...args), /inválida|insuficiente|duplicate key|Soma/);
        assert.deepEqual((await read()).saidas[0].alocacoes, []);
      }
    },
  );
  const stock = () =>
    q("select estoque_atual,custo_medio,valor_estoque from produtos where id=$1", product.id);
  await t.test("venda mista preserva custo, saldo e autoria por item", async () => {
    const before = await stock();
    await allocate(id, [local.id, 1], [buy.id, 1]);
    assert.deepEqual(await stock(), before);
    const r = await read();
    assert.equal(r.saidas[0].venda, venda);
    assert.ok(s.item);
    assert.deepEqual(
      r.lotes.map((l) => l.nao_alocada),
      [3, 9, 0],
    );
    assert.equal(r.saidas[0].alocacoes.length, 2);
    assert.ok(r.saidas[0].alocacoes.every((a) => a.autor === admin.id && a.quantidade === 1));
    await assert.rejects(allocate(id, [buy.id, 2]), /conciliada/);
  });
  await sell();
  const second = (await read()).saidas[1].movimento;
  await t.test("estorno conserva histórico sem liberar saldo retroativamente", async () => {
    await assert.rejects(allocate(second, [local.id, 1], [buy.id, 1]), /insuficiente/);
    await q("select cancelar_venda_integral($1,40,'Estorno de teste',false,null)", venda);
    const r = await read();
    assert.deepEqual(
      r.lotes.map((l) => l.nao_alocada),
      [3, 10, 1],
    );
    assert.ok(r.saidas[0].estorno.retorno);
    assert.equal(r.saidas[0].alocacoes.length, 2);
    await assert.rejects(allocate(id, [buy.id, 2]), /estornada/);
    await assert.rejects(allocate(second, [local.id, 1], [buy.id, 1]), /insuficiente/);
    await allocate(second, [buy.id, 2]);
    await sell();
    await allocate((await read()).saidas[2].movimento, [local.id, 1], [old.id, 1]);
    assert.deepEqual(
      (await read()).lotes.map((l) => l.nao_alocada),
      [2, 8, 0],
    );
  });

  if (db.nativo)
    await t.test("duas sessões e lotes distintos não conciliam a mesma saída", async () => {
      await sell();
      const saida = (await read()).saidas.at(-1).movimento;
      const otherSession = await db.sessao();
      try {
        await otherSession.query("begin isolation level repeatable read");
        await otherSession.query("set local role authenticated");
        await otherSession.query("select set_config('request.jwt.claim.sub',$1,true)", [admin.id]);
        await db.exec("begin");
        await allocate(saida, [buy.id, 2]);
        const concorrente = assert.rejects(
          otherSession.query("select alocar_procedencia($1,$2)", [
            saida,
            JSON.stringify([{ lote: old.id, quantidade: 2 }]),
          ]),
          /duplicate key|conciliada|serialize/,
        );
        await db.exec("commit");
        await concorrente;
        const [a] = (await read()).saidas.at(-1).alocacoes;
        assert.equal(a.lote, buy.id);
        assert.deepEqual(
          (await read()).lotes.map((l) => l.nao_alocada),
          [2, 6, 0],
        );
      } finally {
        await otherSession.end();
      }
    });
  await t.test("estoque insuficiente mantém a venda e não cria quantidade fictícia", async () => {
    await q(
      `select id from registrar_venda_erp($1,current_date,'a_vista',
    1,null,false,true,true,null,$2,null,0)`,
      partner.id,
      JSON.stringify([{ produto_id: other.id, quantidade: 2, preco_unitario: 20, desconto: 0 }]),
    );
    const [s] = (await read(other.id)).saidas;
    assert.equal(s.coberta, 1);
    assert.equal(s.quantidade, 2);
    await assert.rejects(allocate(s.movimento, [foreign.id, 2]), /inválida/);
    await allocate(s.movimento, [foreign.id, 1]);
    assert.equal((await read(other.id)).lotes[0].nao_alocada, 0);
  });
  await t.test("compra sem documento permanece pendente e não vira produção", async () => {
    await q(
      "select registrar_compra_boletos(gen_random_uuid(),$1)",
      JSON.stringify({
        fornecedor: partner.id,
        entrada: day,
        emissao: day,
        total: 100,
        frete: 0,
        despesas: 0,
        seguro: 0,
        desconto: 0,
        itens: [{ produto_id: product.id, quantidade: 10, custo: 10 }],
        boletos: [{ vencimento: day, valor: 100 }],
      }),
    );
    const l = (await read()).lotes.at(-1);
    assert.ok(l.compra);
    assert.equal(l.procedencia, "pendente");
    await assert.rejects(own(l.id, "Falso"), /incompatível/);
  });
  const revise = (l, t, r, m = "Conferência documental", v = l.revisoes.at(-1)?.id ?? 0) =>
    q(
      "select revisar_lote_comercial($1,$2,$3,$4,$5,$6,true)",
      l.id,
      v,
      t,
      r,
      t === "terceiros" ? partner.id : null,
      m,
    );
  const change = (s, items, m = "Correção de separação") =>
    q(
      "select retificar_alocacao_comercial($1,$2,$3,$4)",
      s.movimento,
      s.revisoes.at(-1)?.id ?? 0,
      JSON.stringify(items.map(([lote, quantidade]) => ({ lote, quantidade }))),
      m,
    );
  const controls = async () => {
    await db.exec("reset role");
    const result = await q(`select
    (select jsonb_agg(to_jsonb(p) order by id) from produtos p) produtos,
    (select jsonb_agg(to_jsonb(m) order by id) from movimentacoes_estoque m) movimentos,
    (select jsonb_agg(to_jsonb(i) order by id) from itens_venda i) itens,
    (select jsonb_agg(to_jsonb(f) order by id) from financeiro f) titulos,
    (select jsonb_agg(to_jsonb(c) order by id) from private.compras_revenda c) compras,
    (select jsonb_agg(to_jsonb(l) order by id) from lotes_operacionais_estoque l) operacionais,
    dados_relatorios_vendas('mix',current_date,current_date,null,null,null,null,null)->'linhas' mix,
    dados_dre_gerencial(current_date,current_date) dre`);
    await login(admin);
    return result;
  };
  await t.test("regulariza abertura e compra, retifica e preserva os controles do ERP", async () => {
    const before = await controls();
    const compra = (await read()).lotes.at(-1);
    await assert.rejects(revise(old, "propria", "OP-01", ""), /Justificativa/);
    await assert.rejects(revise(compra, "propria", "OP-01"), /parceiro/);
    await revise(compra, "terceiros", "NF-POSTERIOR");
    await assert.rejects(
      q("select revisar_lote_comercial($1,0,'propria','OP-01',null,'Saldo misto')", old.id),
      /misto/,
    );
    await revise(old, "propria", "OP-01");
    const l = (await read()).lotes[0];
    assert.equal(l.producao.registro, "OP-01");
    await assert.rejects(revise(old, "terceiros", "NF-2"), /desatualizada/);
    await revise(l, "terceiros", "NF-2");
    const r = await read();
    assert.equal(r.lotes[0].procedencia, "terceiros");
    assert.equal(r.lotes[0].revisoes[1].antes.producao.registro, "OP-01");
    assert.equal(r.lotes[0].revisoes[1].depois.documento, "NF-2");
    assert.equal(r.lotes.at(-1).documento, "NF-POSTERIOR");
    assert.equal(r.lotes.at(-1).procedencia, "terceiros");
    assert.equal(r.lotes.at(-1).compra, compra.compra);
    assert.deepEqual(await controls(), before);
  });
  await t.test("retificação atômica, trilha, permissões e saldo histórico", async () => {
    const before = await controls();
    const s = (await read()).saidas[2];
    for (const user of [operator, inactive]) {
      await login(user);
      await assert.rejects(change(s, [[buy.id, 2]]), /restrito/);
      await assert.rejects(revise(old, "propria", "OP-01"), /restrito/);
    }
    await login(admin);
    await assert.rejects(q("delete from private.revisoes_comerciais"), /permission denied/);
    await assert.rejects(change(s, [[buy.id, 2]], " "), /Justificativa/);
    await assert.rejects(change(s, [[local.id, 2]]), /insuficiente/);
    await assert.rejects(change((await read()).saidas[0], [[buy.id, 2]]), /ativa/);
    assert.deepEqual((await read()).saidas[2], s);
    await change(s, [[buy.id, 2]]);
    const atual = (await read()).saidas[2];
    assert.equal(atual.alocacoes[0].lote, buy.id);
    assert.equal(atual.revisoes[0].antes.length, 2);
    assert.equal(atual.revisoes[0].depois.length, 1);
    assert.equal(atual.revisoes[0].autor, admin.id);
    assert.ok(atual.revisoes[0].instante);
    await assert.rejects(change(s, [[buy.id, 2]]), /desatualizada/);
    await change(atual, [
      [local.id, 1],
      [old.id, 1],
    ]);
    assert.equal((await read()).saidas[2].revisoes.length, 2);
    assert.deepEqual(await controls(), before);
  });
  const move = async (tipo, n, origem) => {
    await db.exec("reset role");
    await q(
      "insert into movimentacoes_estoque(produto_id,tipo,quantidade,origem) values($1,$2,$3,$4)",
      product.id,
      tipo,
      n,
      origem,
    );
    await login(admin);
  };
  await t.test("retorno parcial manual explícito fica pendente e não libera a venda", async () => {
    const r = await read();
    await move("entrada", 0.5, "Devolução parcial de cliente");
    const after = await read();
    const l = after.lotes.at(-1);
    assert.equal(l.retorno_pendente, true);
    assert.equal(l.procedencia, "pendente");
    assert.deepEqual(r.saidas, after.saidas);
    await assert.rejects(own(l.id, "OP-1"), /incompatível/);
    await assert.rejects(revise(l, "propria", "OP-1"), /Retorno/);
  });
  await t.test("ajuste neutro, entrada, saída manual, perdas, mortalidade e exclusão", async () => {
    const r = await read();
    const prior = await stock();
    await move("ajuste", 1, "Ajuste");
    assert.deepEqual(await stock(), prior);
    assert.deepEqual(await read(), r);
    await move("entrada", 4, "Inventário");
    const lote = (await read()).lotes.at(-1);
    assert.equal(lote.procedencia, "pendente");
    await move("saida", 1, "Consumo");
    for (const tipo of ["quebra_insumo", "mortalidade"]) {
      await q(
        "select registrar_perda_operacional(gen_random_uuid(),$1,null,'V01',$2,'Teste',now(),1,null,null)",
        product.id,
        tipo,
      );
    }
    const before = await controls();
    const saidas = (await read()).saidas.slice(-3);
    assert.deepEqual(
      saidas.map((s) => s.motivo),
      [null, "quebra", "mortalidade"],
    );
    for (const s of saidas) await allocate(s.movimento, [lote.id, 1]);
    assert.equal((await read()).lotes.at(-1).nao_alocada, 1);
    assert.deepEqual(await controls(), before);
    await db.exec("reset role");
    await assert.rejects(
      q("delete from movimentacoes_estoque where id=$1", lote.entrada),
      /foreign key|exclu/i,
    );
    await assert.rejects(q("delete from produtos where id=$1", product.id), /foreign key|exclu/i);
    const [unused] = await q(
      "insert into produtos(nome,categoria,unidade_medida,preco_venda) values ('Sem uso','racao','unidade',20) returning id",
    );
    assert.equal((await q("delete from produtos where id=$1 returning id", unused.id)).length, 1);
    await login(admin);
  });
  await t.test(
    "retificação respeita o pico de ocupação antes e depois da devolução integral",
    async () => {
      await move("entrada", 3, "Estoque de teste");
      const l = (await read()).lotes.at(-1);
      await sell();
      const first = (await read()).saidas.at(-1);
      await allocate(first.movimento, [buy.id, 2]);
      const returned = await sell();
      await allocate((await read()).saidas.at(-1).movimento, [l.id, 2]);
      await q("select cancelar_venda_integral($1,40,'Devolução integral fictícia',true,null)", returned);
      await sell();
      await allocate((await read()).saidas.at(-1).movimento, [l.id, 2]);
      const before = await controls();
      await assert.rejects(change(first, [[l.id, 2]]), /insuficiente/);
      await change(first, [
        [l.id, 1],
        [buy.id, 1],
      ]);
      const r = await read();
      assert.equal(r.lotes.at(-1).nao_alocada, 0);
      assert.ok(r.saidas.at(-2).estorno);
      assert.deepEqual(await controls(), before);
    },
  );
  if (db.nativo)
    for (const isolamento of ["repeatable read", "read committed"])
      await t.test("retificações simultâneas de saídas distintas · " + isolamento, async () => {
        await move("entrada", 4, "Base de retificação");
        const origem = (await read()).lotes.at(-1);
        await move("entrada", 2, "Saldo disputado");
        const alvo = (await read()).lotes.at(-1);
        const saidas = [];
        for (let i = 0; i < 2; i++) {
          await sell();
          const s = (await read()).saidas.at(-1);
          await allocate(s.movimento, [origem.id, 2]);
          saidas.push(s);
        }
        const antes = await controls();
        const b = await db.sessao();
        try {
          await b.query("begin isolation level " + isolamento);
          await b.query("set local role authenticated");
          await b.query("select set_config('request.jwt.claim.sub',$1,true)", [admin.id]);
          await db.exec("begin isolation level " + isolamento);
          await change(saidas[0], [[alvo.id, 2]]);
          const resultado = b
            .query("select retificar_alocacao_comercial($1,0,$2,'Segunda revisão')", [
              saidas[1].movimento,
              JSON.stringify([{ lote: alvo.id, quantidade: 2 }]),
            ])
            .then(
              () => null,
              (e) => e,
            );
          let waiting = false;
          for (let i = 0; i < 100 && !waiting; i++) {
            waiting = (
              await q("select pg_backend_pid()=any(pg_blocking_pids($1)) as ok", b.processID)
            )[0].ok;
            if (!waiting) await new Promise((r) => setTimeout(r, 10));
          }
          await db.exec("commit");
          const erro = await resultado;
          await b.query(erro ? "rollback" : "commit");
          assert.ok(waiting);
          assert.match(erro?.message ?? "dupla alocação", /serialize|insuficiente/);
          const r = await read();
          assert.equal(r.lotes.at(-1).nao_alocada, 0);
          assert.deepEqual(
            r.saidas.slice(-2).map((s) => s.revisoes.length),
            [1, 0],
          );
          assert.equal(r.saidas.at(-1).alocacoes[0].lote, origem.id);
          assert.deepEqual(await controls(), antes);
        } finally {
          await db.exec("rollback");
          await b.end();
        }
      });
  await t.test("ajuste direto autorizado de saldo não simula movimento do ERP", async () => {
    const [p] = await q(
      "insert into produtos(nome,categoria,unidade_medida,preco_venda) values ('Ajustável','racao','unidade',20) returning id",
    );
    for (const n of [5, 3])
      assert.equal(
        (await q("update produtos set estoque_atual=$2 where id=$1 returning id", p.id, n)).length,
        1,
      );
    assert.equal((await q("select id from movimentacoes_estoque where produto_id=$1", p.id)).length, 0);
    const r = await read(p.id);
    assert.equal(r.lotes.length, 1);
    assert.equal(r.lotes[0].procedencia, "pendente");
    assert.equal(r.saidas[0].coberta, 2);
    await allocate(r.saidas[0].movimento, [r.lotes[0].id, 2]);
    assert.equal((await read(p.id)).lotes[0].nao_alocada, 3);
  });
  await t.test("finalidade por fração, revisão e estorno preservam histórico sem impacto", async () => {
    await move("entrada", 2, "Amostra");
    const l = (await read()).lotes.at(-1);
    await sell();
    const s = (await read()).saidas.at(-1);
    await allocate(s.movimento, [l.id, 1], [buy.id, 1]);
    const atual = (await read()).saidas.at(-1);
    const a = atual.alocacoes.find((a) => a.lote === l.id);
    const contexts = async () => (await q("select contextos_fiscais_produto($1) r", product.id))[0].r;
    const purpose = (v) =>
      q(
        "select finalidade_fiscal($1,$2,'Teste de saída','Documento fictício',$3,$4)",
        s.movimento,
        l.id,
        a.instante,
        v,
      );
    const before = await controls();
    await login(operator);
    await assert.rejects(purpose(0), /restrito/);
    await assert.rejects(contexts(), /restrito/);
    await login(admin);
    await purpose(0);
    assert.equal((await contexts())[0].procedencia, "pendente");
    assert.equal((await contexts())[0].vigente, true);
    await revise(l, "propria", "Teste");
    assert.equal((await contexts())[0].vigente, false);
    await assert.rejects(purpose(0), /alterada/);
    await purpose((await read()).lotes.at(-1).revisoes[0].id);
    assert.equal((await contexts())[0].procedencia, "propria");
    assert.deepEqual(await controls(), before);
    await q("select cancelar_venda_integral($1,40,'Estorno de teste',false,null)", s.venda);
    assert.equal(
      (await contexts()).some((c) => c.vigente),
      false,
    );
    await assert.rejects(purpose(0), /estornada/);
  });
});
