export async function custosFicticios(db, cenarios, compra, pedido) {
  const one = async (sql, ...a) => (await db.query(sql, a)).rows[0];
  const g = await one(
    "select current_database() nome,not exists(select from auth.users where email is null or email not like '%@example.invalid') seguro",
  );
  if (!g.seguro || (db.nativo && !/^(fiscal_teste_[0-9a-f]{32}|fiscal_ui41|fiscal_ui42)$/.test(g.nome)))
    throw Error("Somente laboratório fictício");
  const prod = cenarios[1].produto;
  const entrada = await one(
    "insert into movimentacoes_estoque(produto_id,tipo,quantidade,custo_unitario) values ($1,'entrada',3,10) returning id",
    prod,
  );
  const extra = await one("select id from private.lotes_comerciais where entrada=$1", entrada.id);
  await one("select registrar_producao_comercial($1,'Produção HML41 B')", extra.id);
  const propria = await one(
    "select l.id from private.lotes_comerciais l join private.producao_comercial p on p.lote=l.id where l.produto=$1 order by l.ordem limit 1",
    prod,
  );
  for (const [tipo, q, lote] of [
    ["mortalidade", 1, propria.id],
    ["outros", 0.5, extra.id],
  ]) {
    const { id } = await one(
      "select registrar_perda_operacional(gen_random_uuid(),$1,null,'Teste 41',$2,$3,now(),$4,null,null) id",
      prod,
      tipo,
      tipo === "outros" ? "Desperdício fictício" : "Mortalidade fictícia",
      q,
    );
    const { movimento_id } = await one("select movimento_id from perdas_operacionais where id=$1", id);
    await one(
      "select alocar_procedencia($1,$2)",
      movimento_id,
      JSON.stringify([{ lote, quantidade: q }]),
    );
  }
  await one("select simular_comercial($1,$2,'QUANTIDADE','REVENDA',null)", compra, pedido);
  const cfg = {
    classe: "juvenil",
    perdas: "absorver",
    fatores: { kg: "0.125", embalagens: "0.01" },
    fonte: "Lote fictício 41 e ficha técnica fictícia",
    producao: Object.fromEntries(
      [
        "racao",
        "mao_de_obra",
        "energia",
        "medicamentos",
        "insumos",
        "manutencao",
        "depreciacao",
        "indiretas",
      ].map((k, i) => [
        k,
        {
          valor: ["32.01", "16", "8", "4", "4", "4", "6", "6"][i],
          criterio: i === 7 ? "igual" : "quantidade",
          fonte: "Teste 41 " + k,
        },
      ]),
    ),
  };
  return { prod, cfg };
}
