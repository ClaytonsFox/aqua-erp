export async function comercialFicticio(db, cenarios, dia, b) {
  const one = async (sql, ...a) => (await db.query(sql, a)).rows[0];
  const g = await one(
    "select current_database() nome,not exists(select from auth.users where email is null or email not like '%@example.invalid') seguro",
  );
  if (!g.seguro || (db.nativo && !/^(fiscal_teste_[0-9a-f]{32}|fiscal_ui33|fiscal_ui41|fiscal_ui42)$/.test(g.nome)))
    throw Error("Somente laboratório");
  const cfg = b.cfg.map((t) => ({
    ...t,
    componentes: { ...t.componentes, embalagem: "excluir", despesas: "excluir" },
  }));
  const venda = await b.criar(b.snaps[0], cfg, b.venda);
  const fora = await b.criar(b.snaps[6], cfg, b.fora);
  const compra = await b.criar(
    b.snaps[8],
    b.cfg.map((t) => ({ ...t, componentes: { ...t.componentes, embalagem: "excluir", seguro: "+" } })),
    b.compra,
  );
  for (const m of [venda, fora, compra]) await b.revisar(m);
  const { id: parceiro } = await one(
    "select id from clientes_fornecedores where nome_razao_social='Parceiro fictício 24'",
  );
  const { id: pedido } = await one("select gen_random_uuid() id");
  await one(
    "select registrar_compra_boletos($1,$2)",
    pedido,
    JSON.stringify({
      fornecedor: parceiro,
      documento: "FICTICIO33",
      entrada: dia,
      emissao: dia,
      total: 85.01,
      frete: 5.01,
      despesas: 1,
      seguro: 2,
      desconto: 3,
      itens: [
        { produto_id: cenarios[8].produto, quantidade: 2, custo: 10 },
        { produto_id: cenarios[5].produto, quantidade: 3, custo: 20 },
      ],
      boletos: [{ vencimento: dia, valor: 85.01 }],
    }),
  );
  const { id: dupla } = await one(
    "select id from registrar_venda_erp($1,current_date,'a_vista',1,null,false,true,false,null,$2,null,5.01)",
    parceiro,
    JSON.stringify([
      { produto_id: cenarios[0].produto, quantidade: 1, preco_unitario: 20, desconto: 1 },
      { produto_id: cenarios[7].produto, quantidade: 2, preco_unitario: 20, desconto: 3 },
    ]),
  );
  for (const n of [0, 7]) {
    const c = cenarios[n];
    const { movimento } = await one(
      "select movimento from private.saidas_comerciais where venda=$1 and produto=$2",
      dupla,
      c.produto,
    );
    const lote = c.alocacoes[0].lote;
    await one(
      "select alocar_procedencia($1,$2)",
      movimento,
      JSON.stringify([{ lote, quantidade: n === 0 ? 1 : 2 }]),
    );
    const a = (await one("select consultar_procedencia($1) r", c.produto)).r.saidas.find(
      (s) => s.movimento === movimento,
    ).alocacoes[0];
    await one(
      "select finalidade_fiscal($1,$2,'REVENDA','Teste integrado',$3,0)",
      movimento,
      lote,
      a.instante,
    );
  }
  return { venda, fora, compra, pedido, dupla, cfg };
}
