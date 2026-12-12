import { test } from "node:test";
import assert from "node:assert/strict";
import { distribuir, ratear, mensais, diasAte } from "../src/app/estoque/compras/calculos.ts";

test("Boletos em 7, 15 e 21 dias com valores fixos e saldo automático",()=>{
  const parcelas=[{dias:"7",valor:"200"},{dias:"15",valor:"220"},{dias:"21"}];
  assert.deepEqual(distribuir(parcelas,67000,"2026-12-12"),[
    {valor:20000,vencimento:"2026-12-19"},
    {valor:22000,vencimento:"2026-12-27"},
    {valor:25000,vencimento:"2027-01-02"}
  ]);
  assert.equal(diasAte("2026-12-12","2027-01-02"),"21");
  assert.equal(distribuir(parcelas,61000,"2026-12-12")[2].valor,19000);
});

test("Mantém as datas mensais e distribui centavos sem perder o total",()=>{
  const parcelas=mensais("2027-01-31",3);
  assert.deepEqual(distribuir(parcelas,10000,"2027-01-01"),[
    {valor:3334,vencimento:"2027-01-31"},
    {valor:3333,vencimento:"2027-02-28"},
    {valor:3333,vencimento:"2027-03-31"}
  ]);
});

test("Valores fixos divergentes não são alterados silenciosamente",()=>{
  const fixas=[{dias:"7",valor:"5.25"},{dias:"90",valor:"4.76"}];
  assert.equal(distribuir(fixas,1000,"2026-12-12").reduce((s,p)=>s+p.valor,0),1001);
});

test("Rateio de aquisição fecha inclusive em frações de centavo",()=>{
  assert.deepEqual(ratear([36000,25000],67000),[39541,27459]);
  for(let i=1;i<200;i++) assert.equal(ratear([97,99,313,1],i).reduce((s,n)=>s+n,0),i);
});
