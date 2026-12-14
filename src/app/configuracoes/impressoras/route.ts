import { spawn } from "node:child_process";
import path from "node:path";
import { createClient } from "@/lib/supabase/server";

function imprimir(nome: string, setor: string, vias: number, ordem: unknown) {
  return new Promise<void>((resolve,reject)=>{
    const ps = spawn(process.env.AQUA_PWSH||"pwsh.exe",["-NoProfile","-NonInteractive","-File",
      path.resolve("scripts/expedicao-windows.ps1"),"-OrdemLocal","-Setor",setor,
      "-Impressora",nome,"-Vias",String(vias)],{
      windowsHide:true,timeout:45000,stdio:["pipe","ignore","ignore"],
      env:{NODE_ENV:process.env.NODE_ENV,SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,
        USERPROFILE:process.env.USERPROFILE,LOCALAPPDATA:process.env.LOCALAPPDATA,APPDATA:process.env.APPDATA}
    });
    ps.on("error",reject);
    ps.on("close",code=>code===0?resolve():reject(new Error("Impressão interrompida")));
    ps.stdin.on("error",reject);
    ps.stdin.end(JSON.stringify(ordem));
  });
}
const erro=(mensagem:string,status=409)=>Response.json({mensagem},{status});
export async function POST(req: Request) {
  const host=req.headers.get("host");
  if(process.env.NEXT_PUBLIC_AQUA_AMBIENTE!=="homologacao" ||
    !["127.0.0.1:3101","localhost:3101"].includes(host??"") || req.headers.get("origin")!=="http://"+host ||
    req.headers.get("content-type")!=="application/json") return erro("Use a estação local de homologação.",403);
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) return erro("Entre novamente.",401);
  const {data:perfil}=await db.from("usuarios").select("status,nivel_acesso").eq("id",user.id).single();
  const {data:empresa}=await db.from("empresas").select("id,codigo").single();
  const dados=await req.json();
  if(perfil?.status!=="ativo" || perfil.nivel_acesso!=="administrador" || empresa?.codigo!=="EMP-000001" ||
    dados?.empresa!==empresa.id) return erro("Confira a empresa e o acesso à estação.",403);
  const {setor,nome,vias,acao}=dados;
  if(!["caixa","expedicao"].includes(setor) || !["teste","fila"].includes(acao) ||
    !["Bematech MP-4200 HS Caixa","Bematech MP-4200 HS Expedicao"].includes(nome) ||
    ![1,2,3].includes(vias)) return erro("Configuração inválida.",400);
  if(acao==="teste"){
    try { await imprimir(nome,setor,1,{teste:true}); }
    catch { return erro("Falha no teste. Confira a fila do Windows."); }
    return Response.json({mensagem:"Teste enviado ao Windows."});
  }
  const {data:ordem,error}=await db.rpc("tomar_ordem_setor",{p_setor:setor});
  if(error) return erro("Fila indisponível. Confira a autorização da estação.");
  if(!ordem?.id){
    const pendentes=db.from("expedicao_fila").select("id").is("enviada_em",null).not("tomada_em","is",null);
    const bloqueio=await (setor==="caixa"?pendentes.eq("tipo","liberar"):pendentes.neq("tipo","liberar")).limit(1);
    if(bloqueio.error || bloqueio.data?.length) return erro("Ordem em processamento ou pendente de conferência. Consulte Expedição.");
    return Response.json({mensagem:"Aguardando pedidos."});
  }
  try {
    if(setor==="caixa"){
      const recibo=await db.rpc("comprovante_para_impressao",{p_id:ordem.id,p_tentativa:ordem.tentativa_id});
      if(recibo.error||!recibo.data?.numero) throw Error();
      ordem.comprovante=recibo.data;
    }
    await imprimir(nome,setor,vias,ordem);
    for(let i=0;i<3;i++){
      const confirmacao=await db.rpc("confirmar_envio_expedicao",{p_id:ordem.id,p_tentativa:ordem.tentativa_id});
      if(!confirmacao.error) return Response.json({mensagem:"Ordem "+ordem.id+" enviada ao Windows.",enviada:true});
    }
  } catch { /* A reserva impede uma segunda impressão após falha de comunicação. */ }
  return erro("Confira a ordem "+ordem.id+" no Windows e em Expedição antes de reenviar.");
}
