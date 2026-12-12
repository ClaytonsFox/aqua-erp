import { dataBr, reais } from "@/lib/financeiro";

export function Parcelas({ total, quantidade, primeiro }: {
  total: number; quantidade: number; primeiro: string;
}) {
  if (!primeiro || !Number.isSafeInteger(total) || total < quantidade || quantidade<1 || quantidade>12) return null;
  const [ano,mes,dia] = primeiro.split("-").map(Number);
  return <div className="col-span-full rounded-xl bg-teal-50 p-3 text-sm text-teal-950">
    <strong>Total de {reais(total/100)} em {quantidade}x</strong>
    <ol className="mt-2 grid gap-2 sm:grid-cols-2">
      {Array.from({length:quantidade},(_,i)=>{
        const data=new Date(Date.UTC(ano,mes+i,0));
        data.setUTCDate(Math.min(dia,data.getUTCDate()));
        const valor=Math.floor(total/quantidade)+(i<total%quantidade?1:0);
        return <li key={i} className="flex justify-between gap-2">
          <span>{i+1}/{quantidade} · {dataBr(data.toISOString().slice(0,10))}</span>
          <strong>{reais(valor/100)}</strong>
        </li>;
      })}
    </ol>
  </div>;
}
