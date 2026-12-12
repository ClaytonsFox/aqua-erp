export type Dia = { vencimento:string; quantidade:number; clientes:number; cartoes:number; pagar:number }
export type Painel = {
  hoje:string
  contas:{ nome:string; tipo:string; realizado:number; saldo_atual:number }[]
  agenda:Dia[]
}

const cents = (n:number) => Math.round(n*100)

export function projetar({hoje,contas,agenda}:Painel, incluirAtrasados=false) {
  const realizado = contas.reduce((s,c)=>s+cents(c.realizado),0)
  const conciliado = contas.reduce((s,c)=>s+cents(c.saldo_atual),0)
  let pagar=0, clientes=0, cartoes=0, atrasos=0, devidas=0, vencidos=0
  const dias = new Map<string,{entrada:number;saida:number}>()
  for(const d of agenda){
    const cliente=cents(d.clientes), cartao=cents(d.cartoes), saida=cents(d.pagar)
    clientes+=cliente
    cartoes+=cartao
    pagar+=saida
    const vencido=d.vencimento<hoje
    if(vencido){
      atrasos+=cliente+cartao
      devidas+=saida
      vencidos+=d.quantidade
    }
    const data=vencido?hoje:d.vencimento
    const item=dias.get(data)??{entrada:0,saida:0}
    if(!vencido || incluirAtrasados) item.entrada+=cliente+cartao
    item.saida+=saida
    dias.set(data,item)
  }

  let saldo=realizado, entradas=0, saidas=0, minimo=0, piorDia="", primeiro=""
  const prazos=[]
  for(let i=0;i<=90;i++){
    const data=new Date(Date.parse(hoje)+i*86400000).toISOString().slice(0,10)
    entradas+=dias.get(data)?.entrada??0
    saidas+=dias.get(data)?.saida??0
    saldo=realizado+entradas-saidas
    if(saldo<minimo){
      minimo=saldo
      piorDia=data
      primeiro ||= data
    }
    if([7,15,30,60,90].includes(i)) prazos.push({dias:i,data,entradas,saidas,saldo,necessidade:Math.max(0,-minimo)})
  }
  return {realizado,conciliado,pagar,clientes,cartoes,atrasos,devidas,vencidos,prazos,primeiro,piorDia,necessidade:Math.max(0,-minimo)}
}
