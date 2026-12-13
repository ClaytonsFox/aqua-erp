const utf8 = new TextEncoder();
const cabecalho = utf8.encode("AQUAERP1");

async function chave(senha, salt) {
  if (senha.length < 12) throw new Error("Use pelo menos 12 caracteres.");
  const base = await crypto.subtle.importKey("raw", utf8.encode(senha), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:600000},
    base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}

export async function proteger(conteudo, resumo, senha) {
  const bytes = utf8.encode(conteudo);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("")!==resumo)
    throw new Error("Integridade inválida.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const dados = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:cabecalho},await chave(senha,salt),bytes);
  const arquivo = new Uint8Array(36+dados.byteLength);
  arquivo.set(cabecalho); arquivo.set(salt,8); arquivo.set(iv,24); arquivo.set(new Uint8Array(dados),36);
  return arquivo;
}

export async function abrir(bytes, senha) {
  if (bytes.length<52 || !cabecalho.every((x,i)=>bytes[i]===x)) throw new Error("Arquivo inválido.");
  const dados = await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.subarray(24,36),additionalData:cabecalho},
    await chave(senha,bytes.subarray(8,24)),bytes.subarray(36));
  return new TextDecoder("utf-8",{fatal:true}).decode(dados);
}
