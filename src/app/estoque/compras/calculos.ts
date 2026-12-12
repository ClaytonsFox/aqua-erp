// Valores monetários em centavos. Datas civis em UTC, sem deslocamento de fuso.
export type Boleto = { dias: string; data?: string; valor?: string };
export const prazos = [7,15,21,28,30,45,60,90];

export function dataPrazo(emissao:string,dias:string) {
  if (!emissao || !dias || !Number.isInteger(Number(dias))) return "";
  const d=new Date(emissao+"T00:00:00Z");
  d.setUTCDate(d.getUTCDate()+Number(dias));
  return Number.isFinite(d.getTime()) && d.getUTCFullYear()<=9999 ? d.toISOString().slice(0,10) : "";
}

export function diasAte(emissao:string,data:string){
  return emissao && data ? String((Date.parse(data)-Date.parse(emissao))/86400000) : "";
}

export function mensais(primeiro:string,n:number):Boleto[]{
  const [ano,mes,dia]=primeiro.split("-").map(Number);
  return Array.from({length:n},(_,i)=>{
    const fim=new Date(Date.UTC(ano,mes+i,0));
    fim.setUTCDate(Math.min(dia,fim.getUTCDate()));
    return {dias:"",data:fim.toISOString().slice(0,10)};
  });
}

export function distribuir(boletos:Boleto[],total:number,emissao:string) {
  const livres=boletos.filter(b=>b.valor===undefined).length;
  const restante=Math.max(0,total-boletos.reduce((s,b)=>s+Math.round(Number(b.valor||0)*100),0));
  let ordem=0;
  return boletos.map(b=>({
    vencimento:b.data??dataPrazo(emissao,b.dias),
    valor:b.valor!==undefined ? Math.round(Number(b.valor)*100)
      : Math.floor(restante/livres)+(ordem++<restante%livres?1:0)
  }));
}

export function ratear(valores:number[],total:number){
  const base=valores.reduce((a,b)=>a+b,0);
  if(total<=0 || base<=0 || !Number.isSafeInteger(base) || !Number.isSafeInteger(total)
    || valores.some(v=>v<0 || !Number.isSafeInteger(v))) return valores.map(()=>0);
  let soma=0,anterior=0;
  return valores.map(v=>{
    soma+=v;
    const acumulado=Number((BigInt(total)*BigInt(soma)+BigInt(Math.floor(base/2)))/BigInt(base));
    const linha=acumulado-anterior;
    anterior=acumulado;
    return linha;
  });
}
