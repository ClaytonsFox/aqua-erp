export function exemplo(
  numero = 1,
  nome = "Ração fictícia",
  proc = true,
  serie = 1,
  codigo = "100000001",
) {
  const chave =
    "4126120000000000000055" +
    String(serie).padStart(3, "0") +
    String(numero).padStart(9, "0") +
    codigo;
  let soma = 0;
  for (let i = 0; i < 43; i++) soma += Number(chave[i]) * (2 + ((42 - i) % 8));
  const dv = 11 - (soma % 11);
  const k = chave + (dv >= 10 ? 0 : dv);
  const ns = 'xmlns="http://www.portalfiscal.inf.br/nfe"';
  const nfe = `<NFe ${ns}><infNFe versao="4.00" Id="NFe${k}">
<ide><cUF>41</cUF><mod>55</mod><serie>${serie}</serie><nNF>${numero}</nNF><dhEmi>2026-12-22T10:20:00-03:00</dhEmi><tpNF>1</tpNF><tpAmb>2</tpAmb></ide>
<emit><CNPJ>00000000000000</CNPJ><xNome>Alimentos Fictícios &amp; Cia</xNome></emit>
<dest><CNPJ>11111111111111</CNPJ><xNome>Empresa de Teste</xNome></dest>
<det nItem="1"><prod><cProd>HML-01</cProd><xProd>${nome}</xProd><uCom>KG</uCom><qCom>2.5000</qCom><vUnCom>10.00</vUnCom><vProd>25.00</vProd><vFrete>1.00</vFrete><indTot>1</indTot></prod>
<imposto><IBSCBS><gIBSCBS><vBC>24.00</vBC><gCBS><vCBS>0.00</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>
<total><ICMSTot><vProd>25.00</vProd><vFrete>1.00</vFrete><vNF>26.00</vNF></ICMSTot></total>
<infAdic><infCpl>AMOSTRA SEM VALOR FISCAL</infCpl></infAdic></infNFe></NFe>`;
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\\r\\n'
      .replaceAll("\\r", "\r")
      .replaceAll("\\n", "\n") +
    (proc
      ? `<nfeProc ${ns} versao="4.00">${nfe}<protNFe versao="4.00"><infProt><chNFe>${k}</chNFe><nProt>FICTICIO</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>`
      : nfe)
  );
}
