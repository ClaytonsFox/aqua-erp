import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('Vínculos, permissões e contadores de duas empresas no mesmo banco local', async () => {
 const db=new PGlite({extensions:{btree_gist}});
 const query=async (sql,args=[]) => (await db.query(sql,args)).rows;
 const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'];
 const entrar=async id=>{
   await db.exec("set role authenticated");
   await query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
 };
 try{
 await db.exec(`create schema extensions;
 create extension btree_gist schema extensions;
 create function extensions.gen_random_uuid() returns uuid language sql as 'select pg_catalog.gen_random_uuid()';
 create role authenticated;create role anon;create role service_role;
 create schema private;create schema auth;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth,private to authenticated;`);
 await db.exec(readFileSync('.homologacao/base.sql','utf8').replace(/^\\(?:un)?restrict .*$/gm,''));
 await db.exec("set search_path=public;set row_security=on;insert into empresa(razao_social) values ('AquaERP - HOMOLOGACAO')");
 for(const [i,id] of ids.entries()){
   await query('insert into auth.users(id) values($1)',[id]);
   await query("insert into usuarios(id,nome,email,status,nivel_acesso) values($1,'Teste',$2,'ativo',$3)",[id,i+'@example.invalid',i?'comercial':'administrador']);
 }
 await db.exec(readFileSync('supabase/migrations/20270117_estrutura_multiempresa.sql','utf8'));
 const [a,b]=await query('select id,codigo from empresas order by numero');
 assert.deepEqual([a.codigo,b.codigo],['EMP-000001','EMP-000002']);
 await query("insert into empresa_usuarios values($1,$2,'comercial',true)",[b.id,ids[1]]);
 await entrar(ids[0]);
 assert.equal((await query('select * from empresas')).length,2);
 await query("update configuracoes_empresa set validade_orcamento_dias=21 where empresa_id=$1",[a.id]);
 assert.equal((await query("select validade_orcamento_dias d from configuracoes_empresa where empresa_id=$1",[a.id]))[0].d,21);
 await db.exec("reset role");
 for(const tipo of ['produto','venda','pre_venda','compra']){
   for(const [empresa,n] of [[a,1],[a,2],[b,1]]){
     assert.equal(Number((await query('select private.numerar_documento($1,$2) n',[empresa.id,tipo]))[0].n),n);
   }
 }
 await entrar(ids[1]);
 assert.deepEqual(await query('select codigo from empresas'),[{codigo:b.codigo}]);
 assert.deepEqual(await query('select validade_orcamento_dias d from configuracoes_empresa'),[{d:15}]);
 assert.equal((await query('select * from empresa_usuarios')).length,1);
 assert.deepEqual(await query('update configuracoes_empresa set alerta_vencimento_dias=12 returning *'),[]);
 await assert.rejects(query("update empresa_usuarios set perfil='administrador'"),/permission denied/);
 await assert.rejects(query("select private.numerar_documento($1,'venda')",[a.id]),/permission denied/);
 await db.exec("reset role");
 await query("update empresa_usuarios set ativo=false where usuario_id=$1",[ids[1]]);
 await entrar(ids[1]);
 assert.deepEqual(await query('select * from empresas'),[]);
 await db.exec("reset role");
 await query("update empresa_usuarios set ativo=false where empresa_id=$1",[a.id]);
 await entrar(ids[0]);
 assert.deepEqual(await query('select codigo from empresas'),[{codigo:b.codigo}]);
 assert.deepEqual(await query('update configuracoes_empresa set alerta_vencimento_dias=8 where empresa_id=$1 returning *',[a.id]),[]);
 assert.deepEqual(await query('update configuracoes_empresa set alerta_vencimento_dias=8 returning empresa_id'),[{empresa_id:b.id}]);
 await db.exec("reset role;set role anon");
 await assert.rejects(query('select * from empresas'),/permission denied/);
 } finally {await db.close()}
});
