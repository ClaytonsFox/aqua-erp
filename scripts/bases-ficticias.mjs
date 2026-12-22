export async function basesFicticias(db, cenarios, dia, ids) {
  const one = async (sql, ...a) => (await db.query(sql, a)).rows[0];
  const g = await one(
    "select current_database() nome,not exists(select from auth.users where email is null or email not like '%@example.invalid') seguro",
  );
  if (!g.seguro || (db.nativo && !/^(fiscal_teste_[0-9a-f]{32}|fiscal_ui32|fiscal_ui33|fiscal_ui41|fiscal_ui42)$/.test(g.nome)))
    throw Error("Somente laboratório");
  const cfg = ids.map((tributo, i) => ({
    tributo,
    condicao: i ? "B32" : "A32",
    beneficio: i ? "BETA" : "ALFA",
    metodo: i ? "DIRETO" : "AMBOS",
    arredondamento: "MEIO_ACIMA",
    recuperacao: i ? "NAO_RECUPERAVEL" : "POTENCIAL",
    credito: i ? null : "25",
    componentes: {
      mercadoria: "+",
      desconto: "-",
      frete: i ? "excluir" : "+",
      seguro: "excluir",
      despesas: "+",
      embalagem: "+",
    },
  }));
  const criar = async (id, config = cfg, ant = null, dias = 5) =>
    (
      await one(
        "select modelo_base($1,current_date-1,current_date+$2::int,$3,'Exercício descartável',$4) id",
        id,
        dias,
        JSON.stringify(config),
        ant,
      )
    ).id;
  const revisar = async (m, ant = null, sim = true) =>
    (await one("select revisar_base($1,$2,$3,'Exemplo fictício HML32') id", m, ant, sim)).id;
  const capturar = async (c, i = 0, compra = false) =>
    (
      await one(
        "select registrar_consulta_fiscal($1,$2) r",
        JSON.stringify({
          ...c.p,
          tributo_id: ids[i],
          condicao: cfg[i].condicao,
          beneficio: cfg[i].beneficio,
          ...(compra
            ? {
                operacao: "COMPRA",
                saida: undefined,
                lote: c.alocacoes[0].lote,
                finalidade: "REVENDA",
                data: dia,
              }
            : {}),
        }),
        compra ? "hipotese" : "venda",
      )
    ).r.registro.id;
  for (const [operacao, uf, origem] of [
    ["VENDA", "ZZ", "propria"],
    ["VENDA", "ZZ", "terceiros"],
    ["VENDA", "YY", "terceiros"],
    ["COMPRA", "ZZ", "terceiros"],
  ]) {
    for (const [i, t] of cfg.entries()) {
      const r = await one(
        `insert into fiscal_matriz(perfil_id,tributo_id,grupo_id,procedencia,operacao,finalidade,destinatario,uf_origem,uf_destino,condicao,beneficio,inicio,fonte,fundamento,aliquota,reducao,diferimento)
values($1,$2,(select id from fiscal_grupos where nome='Grupo fictício 24'),$3,$4,'REVENDA','CONTRIBUINTE','ZZ',$5,$6,$7,current_date-5,'Exercício fictício','Teste de composição',$8,$9,$10) returning id`,
        cenarios[0].p.perfil_id,
        t.tributo,
        origem,
        operacao,
        uf,
        t.condicao,
        t.beneficio,
        i ? "1" : "10",
        i ? null : "20",
        i ? null : "50",
      );
      await one("update fiscal_matriz set estado='aprovada' where id=$1", r.id);
      await one(
        "select registrar_parecer_fiscal($1,'Parecer fictício de teste',true,(select max(sequencia) from fiscal_auditoria where versao=$1),null)",
        r.id,
      );
    }
  }
  const snaps = [];
  for (const i of [0, 1, 6, 8, 5, 9]) {
    snaps[i] = await capturar(cenarios[i], 0, [8, 5].includes(i));
    await capturar(cenarios[i], 1, [8, 5].includes(i));
  }
  const venda = await criar(snaps[1]),
    compra = await criar(snaps[8]),
    fora = await criar(snaps[6]);
  return { cfg, criar, revisar, capturar, snaps, venda, compra, fora };
}
