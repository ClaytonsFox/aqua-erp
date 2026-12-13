import {PGlite} from "@electric-sql/pglite";
import {readFile, mkdir} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {abrir} from "../src/lib/arquivo-backup.mjs";

const tabelas = [
  "public.pre_vendas",
  "public.extratos_linhas",
  "public.financeiro",
  "public.vendas",
  "public.expedicao_fila",
  "private.cancelamentos_venda",
  "private.compras_revenda",
  "private.conciliacao_repasse_cartao",
  "private.dre_venda_itens",
  "private.expedicao_servicos",
  "private.historico_acessos",
  "private.pagamentos_cartao_confirmados",
  "private.pre_venda_participantes",
  "public.adquirentes_cartoes",
  "public.auditoria_financeira",
  "public.campanhas_vendas_app",
  "public.categorias_financeiras",
  "public.centros_custo",
  "public.classificacao_produto_dre",
  "public.classificacoes_dre",
  "public.clientes_fornecedores",
  "public.comissoes_vendas_app",
  "public.compras_codigos",
  "public.conciliacoes_desfeitas",
  "public.contas_financeiras",
  "public.crm_chamados",
  "public.crm_contatos",
  "public.crm_etapas",
  "public.crm_eventos_pedido",
  "public.crm_funis",
  "public.crm_interacoes",
  "public.crm_leads",
  "public.crm_oportunidades",
  "public.crm_pos_venda_ciclos",
  "public.crm_proposta_itens",
  "public.crm_propostas",
  "public.crm_propriedades",
  "public.crm_tanques",
  "public.crm_tarefas",
  "public.empresa",
  "public.extratos_importados",
  "public.financeiro_baixas",
  "public.formas_pagamento",
  "public.itens_venda",
  "public.lotes_operacionais_estoque",
  "public.movimentacoes_estoque",
  "public.perdas_operacionais",
  "public.plano_contas_gerencial",
  "public.pre_venda_itens",
  "public.produto_faixas_preco",
  "public.produtos",
  "public.transferencias_financeiras",
  "public.user_dashboard_preferences",
  "public.empresa_usuarios",
  "public.configuracoes_empresa",
  "private.sequencias_empresa",
  "private.perfis_locais",
  "private.equipe_local",
  "private.trilha_empresa"
];
function nome(x) {
  if(!/^[a-z_][a-z_0-9]{0,62}$/.test(x)) throw new Error("Identificador inválido");
  return '"'+x+'"';
}
function tipo(x) {
  if(/^(uuid|date|time without time zone|timestamp (with|without) time zone|text|boolean|integer|smallint|bigint|numeric(\(\d{1,4},\d{1,4}\))?|double precision|real|jsonb|json|character varying(\(\d+\))?)$/.test(x))return x;
  return x.endsWith("[]")?"jsonb":"text";
}

// Importação em um diretório novo. O arquivo não fornece comandos SQL.
export async function recuperar(bytes,senha,destino) {
  const conteudo=await abrir(bytes,senha);
  const doc=JSON.parse(conteudo);
  if(doc.versao!==1||!/^EMP-\d+$/.test(doc.codigo)||!doc.empresa||Object.keys(doc.tabelas).length!==tabelas.length)
    throw new Error("Versão inválida");
  await mkdir(destino,{mode:0o700});
  const db=new PGlite(destino);
  let total=0;
  try {
    await db.transaction(async tx=>{
      await tx.exec("create schema private; create table public.manifesto(empresa uuid, codigo text, instante timestamptz, colunas jsonb)");
      await tx.query("insert into manifesto values($1,$2,$3,$4)",[doc.empresa,doc.codigo,doc.instante,JSON.stringify(Object.fromEntries(tabelas.map(t=>[t,doc.tabelas[t].colunas])))]);
      await tx.exec("create temp table origem as select null::jsonb dados with no data");
      await tx.query("insert into origem values($1::jsonb)",[conteudo]);
      for(const t of tabelas) {
        const {colunas,linhas}=doc.tabelas[t];
        if(colunas.empresa_id!=="uuid"||!linhas.every(r=>r.empresa_id===doc.empresa))throw new Error("Empresa divergente");
        const campos=Object.entries(colunas).map(([k,v])=>nome(k)+" "+tipo(v)).join(",");
        await tx.exec("create table "+t+" ("+campos+")");
        // Os valores vão do texto original ao PostgreSQL sem arredondamento no JavaScript.
        const r=await tx.query("insert into "+t+" select * from jsonb_populate_recordset(null::"+t+",(select dados->'tabelas'->$1::text->'linhas' from origem))",[t]);
        if(r.affectedRows!==linhas.length)throw new Error("Contagem inválida");
        total+=linhas.length;
      }
    });
    return {empresa:doc.codigo,tabelas:tabelas.length,registros:total};
  } finally {await db.close();}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [, ,arquivo,destino]=process.argv;
    if(!arquivo||!destino||process.stdin.isTTY)throw new Error();
    process.stdin.setEncoding("utf8");
    let senha="";
    for await (const parte of process.stdin)senha+=parte;
    console.log(await recuperar(await readFile(arquivo),senha.replace(/\r?\n$/,""),destino));
  } catch {
    console.error("Falha na recuperação. Confira a senha, o arquivo e se o diretório de destino é novo.");
    process.exitCode=1;
  }
}
