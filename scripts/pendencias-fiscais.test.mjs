import test from "node:test";
import assert from "node:assert/strict";
import { pendenciasFiscais } from "../src/app/empresa/fiscal/pendencias.ts";

test("pendências por data, sem duplicar versões e sem ocultar produtos sem cadastro", () => {
  const produtos = ["a", "b", "c", "d", "e"].map((id) => ({ id, nome: id }));
  const versao = (produto_id, inicio, fim, estado = "validado") => ({
    id: crypto.randomUUID(),
    produto_id,
    inicio,
    fim,
    estado,
  });
  const pendente = versao("b", "2026-01-01", null, "pendente");
  const versoes = [
    pendente,
    versao("b", "2025-01-01", "2025-12-31"),
    versao("c", "2027-01-01", null),
    versao("d", "2025-01-01", "2025-12-31"),
    versao("e", "2026-01-01", "2026-12-31"),
    versao("e", "2026-02-01", null, "pendente"),
  ];
  for (const dia of ["2026-01-01", "2026-12-31"]) {
    const lista = pendenciasFiscais(produtos, versoes, dia);
    assert.deepEqual(
      lista.map((p) => p.motivo),
      ["Sem cadastro", "Em revisão", "Vigência futura", "Vigência encerrada"],
    );
    assert.equal(lista[1].rascunho.id, pendente.id);
  }
  assert.deepEqual(
    pendenciasFiscais(produtos, versoes, "2027-01-01").map((p) => p.produto.id),
    ["a", "b", "d", "e"],
  );
});
