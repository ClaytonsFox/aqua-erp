export type ContaGerencial = {
  codigo: string;
  pai_codigo: string | null;
  nome: string;
  analitica: boolean;
};

export type ContaDre = ContaGerencial & { valor: number };
export type DadosDre = {
  contas: ContaDre[];
  pendente: number;
  custos_ausentes: number;
  itens_sem_classificacao: number;
  titulos_sem_classificacao: number;
};

export function totalizarDre(contas: ContaDre[]) {
  const valores = new Map<string, number>();
  for (const conta of contas) {
    const centavos = Math.round(conta.valor * 100);
    const niveis = conta.codigo.split(".");
    while (niveis.length) {
      const chave = niveis.join(".");
      valores.set(chave, (valores.get(chave) ?? 0) + centavos);
      niveis.pop();
    }
  }
  const valor = (codigo: string) => (valores.get(codigo) ?? 0) / 100;
  const soma = (...codigos: string[]) => codigos.reduce((total, codigo) => total + (valores.get(codigo) ?? 0), 0) / 100;
  return {
    valor,
    receitaLiquida: soma("1", "2"),
    lucroBruto: soma("1", "2", "3"),
    ebit: soma("1", "2", "3", "4"),
    lucroLiquido: soma("1", "2", "3", "4", "5", "6"),
  };
}
