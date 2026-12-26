#requires -Version 7.0
$ErrorActionPreference='Stop'
$dir=(New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('fiscal52-'+[guid]::NewGuid()))).FullName
$xml=Join-Path $dir 'teste.xml'
$file=Join-Path $dir 'nfe_v4.00.xsd'
$manifest=Join-Path $dir 'manifesto.json'
$ns='http://www.portalfiscal.inf.br/nfe'
function Test-Pacote52 {
 @{versao='TESTE';fonte='Sintético';arquivos=@{'nfe_v4.00.xsd'=(Get-FileHash $file).Hash}}|ConvertTo-Json|Set-Content $manifest
 (Get-FileHash $manifest).Hash
}
function Assert-Bloqueio52([string]$Hash) {
 try {& "$PSScriptRoot/validar-xsd52.ps1" $dir $Hash $xml |Out-Null}
 catch {return}
 throw 'Validação deveria falhar'
}
try {
 $schema="<xs:schema xmlns:xs='http://www.w3.org/2001/XMLSchema' targetNamespace='$ns'><xs:element name='NFe' ><xs:complexType><xs:sequence><xs:any processContents='skip'/></xs:sequence></xs:complexType></xs:element></xs:schema>"
 $schema|Set-Content $file
 "<NFe xmlns='$ns'><infNFe><ide><tpAmb>2</tpAmb></ide></infNFe></NFe>"|Set-Content $xml
 $hash=Test-Pacote52
 $v=& "$PSScriptRoot/validar-xsd52.ps1" $dir $hash $xml
 if(!$v.XSD -or $v.AptoReal){throw 'Resultado inesperado'}
 Assert-Bloqueio52 ('0'*64)
 $schema.Replace("name='NFe'","name='outra'")|Set-Content $file
 Assert-Bloqueio52 $hash
 Assert-Bloqueio52 (Test-Pacote52)
 $schema.Replace('<xs:element',"<xs:include schemaLocation='ausente.xsd'/><xs:element")|Set-Content $file
 Assert-Bloqueio52 (Test-Pacote52)
 $schema.Replace('<xs:element',"<xs:include schemaLocation='https://externo.invalid/x.xsd'/><xs:element")|Set-Content $file
 Assert-Bloqueio52 (Test-Pacote52)
 ("<!DOCTYPE schema>"+$schema)|Set-Content $file
 Assert-Bloqueio52 (Test-Pacote52)
 $schema|Set-Content $file
 $hash=Test-Pacote52
 $negado=$false
 try{& "$PSScriptRoot/validar-xsd52.ps1" $dir $hash $xml -PacoteNFe|Out-Null}catch{$negado=$true}
 if(!$negado){throw 'Pacote sintético indevidamente aceito'}
 '8 verificações XSD sintético OK'
} finally {
 foreach ($p in @($xml,$file,$manifest)){if(Test-Path -LiteralPath $p){Remove-Item -LiteralPath $p}}
 Remove-Item -LiteralPath $dir
}
