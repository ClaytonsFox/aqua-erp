type Produto = { id: string; codigo?: string | null; nome?: string | null };
type Versao = {
  id: string;
  produto_id?: string | null;
  inicio?: string | null;
  fim?: string | null;
  estado?: string | null;
};

export function pendenciasFiscais<P extends Produto, V extends Versao>(
  produtos: P[],
  versoes: V[],
  data: string,
) {
  const porProduto = new Map<string, V[]>();
  for (const v of versoes) {
    if (!v.produto_id) continue;
    const grupo = porProduto.get(v.produto_id) ?? [];
    grupo.push(v);
    porProduto.set(v.produto_id, grupo);
  }
  return produtos
    .flatMap((produto) => {
      const grupo = porProduto.get(produto.id) ?? [];
      const vigentes = grupo.filter((v) => v.inicio && v.inicio <= data && (!v.fim || v.fim >= data));
      if (vigentes.some((v) => v.estado === "validado")) return [];
      const rascunho = vigentes.find((v) => v.estado === "pendente");
      const motivo = rascunho
        ? "Em revisão"
        : !grupo.length
          ? "Sem cadastro"
          : grupo.some((v) => v.inicio && v.inicio > data)
            ? "Vigência futura"
            : "Vigência encerrada";
      return [{ produto, motivo, rascunho }];
    })
    .sort((a, b) => (a.produto.nome ?? "").localeCompare(b.produto.nome ?? "", "pt-BR"));
}
