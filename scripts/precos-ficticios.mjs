export async function referenciasFicticias(db, cenarios, cfg) {
  const one = async (sql, ...a) => (await db.query(sql, a)).rows[0];
  const g = await one(
    "select current_database() nome,not exists(select from auth.users where email is null or email not like '%@example.invalid') seguro",
  );
  if (!g.seguro || (db.nativo && !/^(fiscal_teste_[0-9a-f]{32}|fiscal_ui42)$/.test(g.nome)))
    throw Error("Somente laboratório fictício");
  const custos = {};
  for (const n of [0, 1, 2, 3, 4, 6, 7, 8]) {
    const c = {
      ...cfg,
      classe: ["alevino", "juvenil", "adulto"][n] ?? "nao_aplicavel",
      producao: n < 5 ? cfg.producao : {},
      fatores: n < 5 ? cfg.fatores : {},
    };
    custos[n] = (
      await one(
        "select registrar_custo_gerencial($1,$2,'Referência fictícia 42',null) r",
        cenarios[n].produto,
        JSON.stringify(c),
      )
    ).r;
  }
  return custos;
}
