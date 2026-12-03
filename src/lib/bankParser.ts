import Papa from "papaparse";

export type Instituicao = "BB_PJ" | "BB_PF" | "STONE";
export type TipoTransacao = "ENTRADA" | "SAIDA";
export type TransacaoNormalizada = {
  idTransacaoBanco: string;
  data: string;
  descricao: string;
  valor: number;
  tipo: TipoTransacao;
  instituicao: Instituicao;
  origem: "OFX" | "CSV";
  jaImportado?: boolean;
};

const clean = (value: string) => value.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

async function hash(input: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function parseBrazilianNumber(raw: unknown) {
  const text = String(raw ?? "").trim().replace(/R\$|\s/g, "");
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  let normalized = text;
  if (comma > dot) {
    normalized = text.replace(/\./g, "").replace(",", ".");
  } else if (comma !== -1) {
    normalized = text.replace(/,/g, "");
  }
  return /^[-+]?\d+(?:\.\d+)?$/.test(normalized) ? Number(normalized) : 0;
}

export function parseDate(raw: unknown) {
  const value = String(raw ?? "").trim();
  const compact = value.match(/^(\d{4})(\d{2})(\d{2})/);
  const brazilian = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  let iso = value;
  if (compact) iso = `${compact[1]}-${compact[2]}-${compact[3]}`;
  if (brazilian) iso = `${brazilian[3]}-${brazilian[2]}-${brazilian[1]}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : "";
}

export async function parseOfx(content: string, instituicao: Instituicao): Promise<TransacaoNormalizada[]> {
  const blocks = content.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) ?? [];
  return blocks.map(block => {
    const tag = (name: string) => block.match(new RegExp(`<${name}>([^<\r\n]+)`, "i"))?.[1]?.trim() ?? "";
    const amount = parseBrazilianNumber(tag("TRNAMT"));
    return {
      idTransacaoBanco: tag("FITID"),
      data: parseDate(tag("DTPOSTED")),
      descricao: clean(tag("MEMO") || tag("NAME")),
      valor: Math.abs(amount),
      tipo: amount < 0 ? "SAIDA" : "ENTRADA",
      instituicao,
      origem: "OFX",
    };
  });
}

export async function parseCsv(content: string, instituicao: Instituicao) {
  const first = content.split(/\r?\n/).find(Boolean) ?? "";
  const delimiter = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const { data: rows, errors } = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: "greedy",
    delimiter,
    transformHeader: header => clean(header).toLowerCase(),
  });
  if (errors.some(error => error.type === "Quotes")) {
    throw new Error("O CSV contém campos entre aspas malformados.");
  }

  const occurrences = new Map<string, number>();
  const output: TransacaoNormalizada[] = [];
  for (const row of rows) {
    const get = (...names: string[]) => names.map(name => row[name]).find(Boolean) ?? "";
    const data = parseDate(get("data", "data lancamento", "data do lancamento", "dt. lancamento"));
    const descricao = clean(get("historico", "descricao", "descricao lancamento", "detalhe", "movimentacao"));
    if (!data || /^(?:s\s*a\s*l\s*d\s*o\b|resumo\b)/i.test(descricao)) continue;

    const direction = clean(get("tipo lancamento", "movimentacao", "tipo"));
    const amount = parseBrazilianNumber(instituicao === "STONE"
      ? get("valor liquido", "valor", "valor bruto")
      : get("valor", "valor lancamento"));
    const isDebit = amount < 0 || /saida|debito|^d$/i.test(direction)
      || (instituicao === "STONE" && /tarifa|taxa/i.test(descricao));
    const tipo: TipoTransacao = isDebit ? "SAIDA" : "ENTRADA";
    const valor = Math.abs(amount);
    const key = `${data}|${valor}|${tipo}|${descricao}`;
    const index = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, index);
    output.push({
      idTransacaoBanco: await hash(`${key}|${index}`),
      data, descricao, valor, tipo, instituicao, origem: "CSV",
    });
  }
  return output;
}

export async function parseBankFile(file: File, instituicao: Instituicao) {
  const extension = file.name.toLowerCase().split(".").pop();
  if (extension !== "ofx" && extension !== "csv") {
    throw new Error("Selecione um arquivo com extensão .ofx ou .csv.");
  }

  const buffer = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder("windows-1252").decode(buffer);
  }

  const lines = await (extension === "ofx" ? parseOfx(text, instituicao) : parseCsv(text, instituicao));
  for (const [index, line] of lines.entries()) {
    if (!line.data || !Number.isFinite(line.valor) || line.valor < 0.005 || !line.idTransacaoBanco) {
      throw new Error(`O movimento ${index + 1} tem data, valor ou identificador inválido.`);
    }
  }
  return lines;
}
