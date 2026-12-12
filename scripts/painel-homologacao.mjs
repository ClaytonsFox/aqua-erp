import {createServer} from "node:http";
import {readFile} from "node:fs/promises";

const pagina = async () => {
  const dados = JSON.parse(await readFile(".homologacao/resultado.json","utf8"));
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>AquaERP • Homologação</title>
  <style>*{box-sizing:border-box}body{margin:0;background:#f2f7f5;color:#073b34;font:16px/1.6 system-ui}header{background:#073b34;color:white;padding:18px 6%;font-size:20px;font-weight:bold}main{max-width:980px;margin:5vh auto;padding:0 5%}strong{display:inline-block;background:#ffe6a9;padding:5px 12px;border-radius:8px;color:#6f4200}h1{line-height:1.2}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(310px,100%),1fr));gap:18px}article{padding:22px;background:white;border:1px solid #d8e5de;border-radius:18px}article b{color:#087f6a}h2{font-size:19px}dl{display:grid;grid-template-columns:1fr auto}dd{font-weight:bold}footer{margin:22px 0;font-size:14px;color:#45635c}</style>
  <header>AquaERP</header><main><strong>HOMOLOGAÇÃO LOCAL · DADOS FICTÍCIOS</strong>
  <h1>Validação da estrutura do banco</h1>
  <p>Resultado da última execução em dois bancos temporários independentes. Nenhuma conexão com a produção.</p>
  <section>${dados.map(d=>`<article><b>✓ Estrutura validada</b><h2>${String(d.nome).replaceAll("&","&amp;").replaceAll("<","&lt;")}</h2>
  <dl>${Object.entries({Tabelas:d.tabelas,Políticas:d.politicas,Gatilhos:d.gatilhos,Funções:d.funcoes}).map(([k,v])=>`<dt>${k}</dt><dd>${Number(v)}</dd>`).join("")}</dl>
  Sem usuários ou operações reais.</article>`).join("")}</section>
  <footer>Ambiente de diagnóstico. Autenticação, expedição e isolamento entre empresas na mesma base ainda não foram testados.</footer></main></html>`;
};
createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
  if(req.url!=="/" || req.method!=="GET"){res.writeHead(404).end();return}
  try{res.end(await pagina())}catch{res.writeHead(503).end("Execute o teste local antes de abrir o painel.")}
}).listen(3100,"127.0.0.1");
