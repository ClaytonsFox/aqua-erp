export async function motorFicticio(db, cenarios) {
  const one = async (sql, ...a) => (await db.query(sql, a)).rows[0];
  const g = await one(
    "select current_database() nome,not exists(select from auth.users where email is null or email not like '%@example.invalid') seguro",
  );
  if (!g.seguro || (db.nativo && !/^(fiscal_teste_[0-9a-f]{32}|fiscal_ui31|fiscal_ui32|fiscal_ui33|fiscal_ui41|fiscal_ui42)$/.test(g.nome)))
    throw Error("Base fictícia não reconhecida");
  const grupo = await one("select id from fiscal_grupos where nome='Grupo fictício 24'");
  const ids = [],
    regras = [];
  const regra = async (t, origem, taxa, cond = "TESTE", confirmar = true) => {
    const r = await one(
      `insert into fiscal_matriz(perfil_id,tributo_id,grupo_id,procedencia,operacao,finalidade,destinatario,uf_origem,uf_destino,condicao,beneficio,inicio,fonte,fundamento,aliquota)
values($1,$2,$3,$4,'VENDA','REVENDA','CONTRIBUINTE','ZZ','ZZ',$5,'CENARIO',current_date-5,'Exemplo fictício','Hipótese de homologação',$6) returning id`,
      cenarios[0].p.perfil_id,
      t,
      grupo.id,
      origem,
      cond,
      taxa,
    );
    await one("update fiscal_matriz set estado='aprovada' where id=$1", r.id);
    if (confirmar)
      await one(
        "select registrar_parecer_fiscal($1,'Exercício fictício',true,(select max(sequencia) from fiscal_auditoria where versao=$1),null)",
        r.id,
      );
    return r.id;
  };
  for (const codigo of ["HML31A", "HML31B"]) {
    const { id } = await one(
      "insert into fiscal_tributos(codigo,nome) values($1,'Exercício fictício '||$1) returning id",
      codigo,
    );
    ids.push(id);
    regras.push(await regra(id, "propria", ids.length === 1 ? "1.005" : "0"));
    await regra(id, "terceiros", ids.length === 1 ? "2.555" : "1.005");
  }
  await regra(ids[0], "propria", null, "NULA", false);
  await regra(ids[0], "propria", "1", "DUPLA");
  await regra(ids[0], "propria", "2", "DUPLA");
  const cfg = ids.map((tributo, i) => ({
    tributo,
    base: i ? "UNITARIO" : "VALOR",
    metodo: "DIRETO",
    arredondamento: i ? "MEIO_PAR" : "MEIO_ACIMA",
  }));
  const modelo = (
    await one(
      "select configurar_motor('VENDA',$1,'Exemplo fictício de cobertura',null) id",
      JSON.stringify(cfg),
    )
  ).id;
  const capturar = async (c, i = 0, condicao = "TESTE") =>
    (
      await one(
        "select registrar_consulta_fiscal($1,'venda') r",
        JSON.stringify({ ...c.p, tributo_id: ids[i], condicao }),
      )
    ).r.registro.id;
  return { modelo, cfg, ids, regras, capturar };
}
