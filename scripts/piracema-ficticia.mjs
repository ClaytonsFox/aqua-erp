// Exclusivo das bases descartáveis. Não exporta conexão nem lê configurações do aplicativo.
export async function piracemaFicticia(db, comercial = false) {
  const q = async (sql, ...args) => (await db.query(sql, args)).rows;
  const one = async (...args) => (await q(...args))[0];
  const guard = await one(`select current_database() nome,
 not exists(select from auth.users where email is null or email not like '%@example.invalid') seguro`);
  if (
    !guard.seguro ||
    (db.nativo &&
      !/^(fiscal_teste_[0-9a-f]{32}|fiscal_ui24|fiscal_ui31|fiscal_ui32|fiscal_ui33|fiscal_ui41|fiscal_ui42)$/.test(guard.nome))
  )
    throw Error("Base fictícia não reconhecida");
  const admin = await one("select id from usuarios where email='1@example.invalid'");
  await q("select set_config('request.jwt.claim.sub',$1,false)", admin.id);
  const { dia } = await one("select current_date::text dia");
  const parceiro = await one(
    "insert into clientes_fornecedores(tipo,nome_razao_social) values ('ambos','Parceiro fictício 24') returning id",
  );
  const perfil =
    await one(`insert into fiscal_perfis(empresa_id,estabelecimento,uf,regime,modalidade_ibs_cbs,inicio,estado,fonte)
 values(1,'HML24','ZZ','Regime fictício','Modalidade fictícia',current_date-30,'validado','Exemplo') returning id`);
  await q(
    "insert into fiscal_perfis(empresa_id,estabelecimento,inicio) values (1,'INCOMPLETO24',current_date)",
  );
  const tributo = await one(
    "insert into fiscal_tributos(codigo,nome) values('HML24','Tributo fictício 24') returning id",
  );
  const grupo = await one("insert into fiscal_grupos(nome) values ('Grupo fictício 24') returning id");
  const base = {
    perfil_id: perfil.id,
    tributo_id: tributo.id,
    operacao: "VENDA",
    destinatario: "CONTRIBUINTE",
    uf_origem: "ZZ",
    uf_destino: "ZZ",
    condicao: "TESTE",
    beneficio: "CENARIO",
  };
  const regra = async (origem, uf = "ZZ", aprovar = true) => {
    const r = await one(
      `insert into fiscal_matriz(perfil_id,tributo_id,grupo_id,procedencia,operacao,finalidade,destinatario,uf_origem,uf_destino,condicao,beneficio,inicio,fonte,fundamento)
 values($1,$2,$3,$4,'VENDA','REVENDA','CONTRIBUINTE','ZZ',$5,'TESTE','CENARIO',current_date-5,'Exemplo fictício','Hipótese de homologação') returning id`,
      perfil.id,
      tributo.id,
      grupo.id,
      origem,
      uf,
    );
    if (aprovar) await q("update fiscal_matriz set estado='aprovada' where id=$1", r.id);
    return r.id;
  };
  const propria = await regra("propria");
  await regra("terceiros");
  await regra("terceiros", "YY");
  await regra("propria", "YY", false);
  const tipos = [
    ["Tilápia", "P"],
    ["Lambari", "PT"],
    ["Pacu", "PT"],
    ["Tambacu", "PT"],
    ["Carpa-húngara", "PT"],
    ["Outra espécie para revenda", "T"],
    ["Filé adquirido", "T"],
    ["Peixe congelado", "T"],
    ["Ração carnívoro", "T"],
    ["Saldo sem prova", "?"],
    ["Cadastro incompleto", "?"],
  ];
  const cenarios = [];
  for (const [nome, origens] of tipos) {
    const produto = await one(
      "insert into produtos(nome,categoria,unidade_medida,preco_venda,estoque_atual) values ($1,$2,'unidade',20,$3) returning id",
      nome +
        (comercial
          ? ({ Tilápia: " · Alevino", Lambari: " · Juvenil", Pacu: " · Adulto" }[nome] ?? "") +
            " · HML33"
          : " · HML24"),
      comercial && nome === "Tilápia"
        ? "alevinos"
        : comercial && (nome.startsWith("Filé") || nome.startsWith("Peixe congelado"))
          ? "peixaria"
          : nome.startsWith("Ração")
            ? "racao"
            : "peixe_vivo_engorda",
      origens === "?" ? 3 : 0,
    );
    if (!nome.startsWith("Cadastro")) {
      const c = await one(
        `insert into fiscal_classificacoes(produto_id,grupo_id,inicio,ncm,origem,fonte,justificativa)
   values($1,$2,current_date-15,'00000000','0','Marcadores fictícios','Exemplo de estrutura') returning id`,
        produto.id,
        grupo.id,
      );
      await q("update fiscal_classificacoes set estado='validado' where id=$1", c.id);
    }
    const ler = async () => (await one("select consultar_procedencia($1) r", produto.id)).r;
    if (origens.includes("P")) {
      await q(
        "insert into movimentacoes_estoque(produto_id,tipo,quantidade,custo_unitario) values ($1,'entrada',5,10)",
        produto.id,
      );
      await q("select registrar_producao_comercial($1,$2)", (await ler()).lotes[0].id, "Teste " + nome);
    }
    if (origens.includes("T"))
      await q(
        "select registrar_compra_boletos(gen_random_uuid(),$1)",
        JSON.stringify({
          fornecedor: parceiro.id,
          documento: "FICTICIO24-" + cenarios.length,
          entrada: dia,
          emissao: dia,
          total: 50,
          frete: 0,
          despesas: 0,
          seguro: 0,
          desconto: 0,
          itens: [{ produto_id: produto.id, quantidade: 5, custo: 10 }],
          boletos: [{ vencimento: dia, valor: 50 }],
        }),
      );
    const v = await one(
      "select id from registrar_venda_erp($1,current_date,'a_vista',1,null,false,true,false,null,$2,null,0)",
      parceiro.id,
      JSON.stringify([
        { produto_id: produto.id, quantidade: origens.length, preco_unitario: 20, desconto: 0 },
      ]),
    );
    const { lotes, saidas } = await ler();
    const saida = saidas[0].movimento;
    await q(
      "select alocar_procedencia($1,$2)",
      saida,
      JSON.stringify(lotes.map((l) => ({ lote: l.id, quantidade: 1 }))),
    );
    const alocacoes = (await ler()).saidas[0].alocacoes;
    for (const a of alocacoes)
      await q(
        "select finalidade_fiscal($1,$2,'REVENDA','Registro de teste',$3,0)",
        saida,
        a.lote,
        a.instante,
      );
    cenarios.push({
      nome,
      origens,
      venda: v.id,
      produto: produto.id,
      alocacoes,
      p: { ...base, saida, uf_destino: nome.startsWith("Filé") ? "YY" : "ZZ" },
    });
  }
  return { cenarios, propria, regra, dia };
}
