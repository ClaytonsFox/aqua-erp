import test from "node:test"
import assert from "node:assert/strict"
import {bancoFiscal,concluirMigracoes} from "./fiscal-banco.mjs"
import {postgresFiscal} from "./fiscal-postgres.mjs"
import {piracemaFicticia} from "./piracema-ficticia.mjs"

test("PR 10 · permissões mínimas em banco local descartável",async t=>{
const db=await postgresFiscal()
t.after(()=>db.close())
const q=async(sql,...args)=>(await db.query(sql,args)).rows
const one=async(...args)=>(await q(...args))[0]
await bancoFiscal(db,true);await concluirMigracoes(db,true)
await db.exec("begin")
try{
await db.exec(`insert into empresa(razao_social) values('Laboratório de permissões');
insert into auth.users(id,email) select gen_random_uuid(),n||'@example.invalid' from generate_series(1,6) n;
update usuarios set nivel_acesso='administrador',status='ativo' where email='1@example.invalid';
update usuarios set nivel_acesso='operador',status='ativo',areas_acesso=array['financeiro'] where email='2@example.invalid';
update usuarios set nivel_acesso='operador',status='ativo',areas_acesso=array['estoque'] where email='3@example.invalid';
update usuarios set nivel_acesso='operador',status='ativo',areas_acesso=array['comercial'] where email='4@example.invalid';
update usuarios set nivel_acesso='operador',status='ativo',areas_acesso='{}' where email='5@example.invalid';
insert into private.pre_venda_participantes select id from usuarios where email in ('3@example.invalid','6@example.invalid');`)
await piracemaFicticia(db)
await db.exec("insert into clientes_fornecedores(tipo,nome_razao_social) values('cliente','Somente cliente fictício')")
await db.exec("insert into contas_financeiras(nome,tipo) values('Conta fictícia',(enum_range(null::tipo_conta_financeira))[1]); insert into adquirentes_cartoes(nome) values('Adquirente fictício')")
const users=await q("select id,status from usuarios order by email")
assert.notEqual(users[5].status,'ativo')
const before=await q(`select relname,relrowsecurity,has_table_privilege('authenticated',oid,'SELECT') leitura
from pg_class where relnamespace='public'::regnamespace and relname in ('financeiro','contas_financeiras','adquirentes_cartoes','clientes_fornecedores') order by 1`)
assert.equal(before.length,4);assert.ok(before.every(x=>x.relrowsecurity&&!x.leitura))
await db.exec(`grant usage on schema private to authenticated;
grant select(id) on financeiro,contas_financeiras,adquirentes_cartoes,clientes_fornecedores to authenticated;
grant select(tipo) on clientes_fornecedores to authenticated`)
for(const [i,nome] of ['administrador','financeiro','estoque piloto','comercial','sem áreas','inativo piloto'].entries()){
await t.test(nome,async()=>{
await db.exec('set local role authenticated')
await q("select set_config('request.jwt.claim.sub',$1,true)",users[i].id)
const r=await one(`select current_user papel, row_security_active('financeiro') rls,
(select count(id)::int from financeiro) titulos,
(select count(id)::int from clientes_fornecedores where tipo='cliente') clientes,
(select count(id)::int from clientes_fornecedores where tipo='ambos') parceiros,
(select count(id)::int from contas_financeiras) contas,
(select count(id)::int from adquirentes_cartoes) adquirentes,
acesso_app_vendas() piloto, private.tem_permissao('administracao') admin,
has_column_privilege('financeiro','valor_original','select') valor,
has_table_privilege('financeiro','update') escrita`)
assert.equal(r.papel,'authenticated');assert.ok(r.rls)
assert.equal(r.titulos>0,i<2);assert.equal(r.clientes>0,[0,1,3].includes(i))
assert.equal(r.parceiros>0,i<4);assert.equal(r.piloto,i===2)
assert.equal(r.admin,i===0);assert.ok(!r.escrita&&!r.valor)
assert.equal(r.contas>0,i<2);assert.equal(r.adquirentes>0,i<2)
await db.exec('savepoint negar')
await assert.rejects(q("select valor_original from financeiro"),e=>e.code==='42501')
await db.exec("rollback to negar")
await assert.rejects(q("update financeiro set id=id where false"),e=>e.code==='42501')
await db.exec("rollback to negar")
await db.exec('reset role')
})
}
}finally{await db.exec('rollback')}
})
