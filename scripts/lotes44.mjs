import { postgresFiscal } from "./fiscal-postgres.mjs";
import {
  bancoFiscal,
  concluirMigracoes,
  dadosFicticios,
  integrarComercial,
  integrarCustos,
} from "./fiscal-banco.mjs";
import { piracemaFicticia } from "./piracema-ficticia.mjs";
import { motorFicticio } from "./motor-ficticio.mjs";
import { basesFicticias } from "./bases-ficticias.mjs";
import { comercialFicticio } from "./comercial-ficticio.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = await postgresFiscal();
try {
  const one = async (s, ...a) => (await db.query(s, a)).rows[0];
  await bancoFiscal(db, true);
  await concluirMigracoes(db, true);
  await dadosFicticios(db);
  const { cenarios } = await piracemaFicticia(
    {
      ...db,
      query(s, a) {
        if (s.includes("registrar_compra_boletos")) {
          const x = JSON.parse(a[0]);
          x.total = x.boletos[0].valor = 11000;
          x.itens[0].quantidade = 1100;
          a = [JSON.stringify(x)];
        }
        return db.query(s.replace("'entrada',5,10", "'entrada',1100,10"), a);
      },
    },
    true,
  );
  const { ids } = await motorFicticio(db, cenarios);
  const { hoje, dia } = await one(
    "select current_date::text hoje,(current_date+1)::text dia",
  );
  const b = await basesFicticias(db, cenarios, hoje, ids);
  const { venda } = await comercialFicticio(db, cenarios, hoje, b);
  await integrarComercial(db);
  await integrarCustos(db);
  for (const f of [
    "24_precificacao_simulada",
    "25_rentabilidade",
    "26_indicadores",
    "27_intelligence",
  ])
    await db.exec(
      readFileSync(
        new URL("../supabase/migrations/202702" + f + ".sql", import.meta.url),
        "utf8",
      ),
    );
  await db.exec(
    readFileSync(
      new URL(
        "../supabase/migrations/20270302_indicadores521.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const { id } = await one("select id from usuarios order by email");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  const c = cenarios[1],
    n = Number(process.env.AMOSTRA || 1000);
  const { id: cliente } = await one(
    "select id from clientes_fornecedores where nome_razao_social='Parceiro fictício 24'",
  );
  await db.exec("begin");
  for (let i = 0; i < n; i++) {
    const { id: v } = await one(
      "select id from registrar_venda_erp($1,current_date+1,'a_vista',1,null,false,true,false,null,$2,null,0)",
      cliente,
      JSON.stringify([
        {
          produto_id: c.produto,
          quantidade: 2,
          preco_unitario: 20,
          desconto: 0,
        },
      ]),
    );
    const { movimento: m } = await one(
      "select movimento from private.saidas_comerciais where venda=$1",
      v,
    );
    await one(
      "select alocar_procedencia($1,$2)",
      m,
      JSON.stringify(c.alocacoes.map((x) => ({ lote: x.lote, quantidade: 1 }))),
    );
    await db.query(
      "select finalidade_fiscal(saida,lote,'REVENDA','Teste 44',instante,0) from private.alocacoes_comerciais where saida=$1",
      [m],
    );
    if (i % 100 === 0) console.log("amostra", i);
  }
  await db.exec("commit");
  console.log("simulações");
  await db.query(
    "select simular_comercial($1,id,'VALOR','REVENDA',null) from vendas where data_venda=$2",
    [venda, dia],
  );
  await db.exec("set role authenticated");
  const { r: base } = await one("select ler_margens($1,$1) r", dia);
  assert.equal(new Set(base.vendas.map((v) => v.id)).size, n);
  const dados = {};
  for (const v of base.vendas) {
    assert.ok(v.tributos);
    const d = (dados[v.id] = {
      validado: "sim",
      fonte: "Ensaio 44",
      canal: "varejo",
      atividade: "Piscicultura",
      vendedor: "Equipe A",
      comissao: "1.01",
      entrega: "1",
      comercial: "0.50",
      fixas: "1",
    });
    for (const i of v.itens) {
      assert.equal(i.lotes.length, 2);
      assert.equal(
        i.lotes.reduce((s, l) => s + Number(l.qtd), 0),
        Number(i.qtd),
      );
      d["fase" + i.item] = "juvenil";
      d["especie" + i.item] = "Lambari";
      d["fixo" + i.item] = "1.00";
    }
  }
  if (process.env.VISUAL53 === "1") { await db.exec("reset role"); for (const file of ["supabase/migrations/20270228_xml_compras.sql","supabase/migrations/20270301_conciliacao52.sql","supabase/migrations/20270303_conciliacao521.sql","scripts/laboratorio53.sql"]) await db.exec(readFileSync(file,"utf8")); await db.exec("set role authenticated"); }
  console.log("base validada", n, dia);
  if (n === 1000) await (await import("./visual52.mjs")).medir(db, dia, false);
  await one("select gravar_margens($1,$1,$2,$3)", dia, base, dados);
  const { r } = await one(
    "select intelligence($1,$1,'produto','',0,'Vendas') r",
    dia,
  );
  console.log(r.atual, r.cobertura.Conciliadas);
  assert.equal(r.cobertura.Conciliadas.quantidade, n);
  await db.exec("reset role");
  const prova = await one(
    "select assinatura=private.assinatura521() ok from private.provas521",
  );
  assert.ok(prova.ok);
  for (const sql of [
    "select private.assinatura521()",
    "select intelligence($1,$1)",
  ]) {
    const plano = await db.query(
      "explain(analyze,buffers,format json) " + sql,
      sql.includes("$1") ? [dia] : [],
    );
    console.log("perfil", sql, JSON.stringify(plano.rows[0]["QUERY PLAN"]));
  }
  await db.exec("set role authenticated");
  if (n === 1000) await (await import("./visual52.mjs")).medir(db, dia);
} finally {
  await db.close();
}
