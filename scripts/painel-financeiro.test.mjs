import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projetar } from '../src/app/financeiro/painel/projecao.ts'

const hoje='2026-12-12'
const contas=[{realizado:100,saldo_atual:50}]
const dia=(vencimento,pagar=0,cartoes=0,clientes=0)=>({vencimento,pagar,cartoes,clientes,quantidade:1})

test('O pico de falta de caixa permanece mesmo depois do repasse',()=>{
  const p=projetar({hoje,contas,agenda:[dia('2026-12-13',150.01),dia('2026-12-19',0,70.11)]})
  assert.equal(p.primeiro,'2026-12-13')
  assert.equal(p.necessidade,5001)
  assert.equal(p.prazos[0].saldo,2010)
  assert.equal(p.prazos[0].entradas,7011)
})

test('Vencidos a pagar são imediatos e atrasos a receber exigem simulação',()=>{
  const dados={hoje,contas,agenda:[dia('2026-12-11',105,0,10),dia(hoje,1)]}
  assert.equal(projetar(dados).prazos[0].saldo,-600)
  assert.equal(projetar(dados,true).prazos[0].saldo,400)
  assert.equal(projetar(dados).primeiro,hoje)
})

test('Prazos inclusivos na virada do ano e agenda além de 90 dias',()=>{
  const agenda=['2026-12-19','2026-12-27','2027-01-11','2027-02-10','2027-03-12','2027-03-13'].map(d=>dia(d,1))
  const p=projetar({hoje,contas,agenda})
  assert.deepEqual(p.prazos.map(l=>l.saidas),[100,200,300,400,500])
  assert.equal(p.pagar,600)
  assert.equal(p.necessidade,0)
})
