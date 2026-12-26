#requires -Version 7.0
# Verificação à parte. Não grava uma aprovação de negócio.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$Pasta,
 [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ShaManifesto,
 [Parameter(Mandatory)][string]$Xml,
 [switch]$PacoteNFe
)
$ErrorActionPreference='Stop'
function Read-Local52([string]$Path,[int]$Max) {
 if ($Path -notmatch '^[A-Za-z]:[\\/]' -or $Path.Substring(2).Contains(':')) {throw 'Use arquivo local em disco.'}
 $file=[IO.FileInfo]::new($Path)
 if ([IO.DriveInfo]::new($file.Directory.Root.FullName).DriveType -ne 'Fixed') {throw 'Disco local obrigatório'}
 for($node=$file.Directory;$node;$node=$node.Parent){
  if($node.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Sem redirecionamento'}
 }
 if(!$file.Exists -or $file.Length -gt $Max -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Arquivo ausente, redirecionado ou excessivo'}
 return ,([IO.File]::ReadAllBytes($file.FullName))
}
function Get-Digest52([byte[]]$Bytes) {
 [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Bytes))
}
$raw=Read-Local52 ([IO.Path]::Combine($Pasta,'manifesto.json')) 65536
if ((Get-Digest52 $raw) -ne $ShaManifesto) {throw 'Checksum do manifesto divergente'}
$m=[Text.Encoding]::UTF8.GetString($raw) | ConvertFrom-Json -AsHashtable
if (!$m.versao -or !$m.fonte -or !$m.arquivos -or $m.arquivos.Count -gt 150){throw 'Manifesto incompleto'}
if($PacoteNFe){
 if($m.fonte -cnotmatch '^https://www[.]nfe[.]fazenda[.]gov[.]br/' -or !$m.revisao -or !$m.responsavel -or $m.shaZip -notmatch '^[a-fA-F0-9]{64}$'){throw 'Procedência do pacote incompleta'}
 foreach($entryPoint in 'nfe_v4.00.xsd','procNFe_v4.00.xsd','leiauteNFe_v4.00.xsd'){
  if($m.arquivos.Keys -cnotcontains $entryPoint){throw 'Entrada NF-e ausente'}
 }
}
$acumulado=0
# Sem resolvedor de fallback. Somente as URIs sintéticas carregadas em memória.
$resolver=[Xml.Resolvers.XmlPreloadedResolver]::new([Xml.Resolvers.XmlKnownDtds]::None)
foreach($name in $m.arquivos.Keys){
 if ($name -cnotmatch '^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*[.]xsd$'){throw 'Nome XSD inválido'}
 $bytes=Read-Local52 ([IO.Path]::Combine($Pasta,$name)) 8388608
 if ((Get-Digest52 $bytes) -ne $m.arquivos[$name]) {throw 'Checksum XSD divergente'}
 $acumulado+=$bytes.Length
 if($acumulado -gt 33554432){throw 'Pacote excede 32 MiB'}
 $xs=[Xml.XmlReaderSettings]::new()
 $xs.DtdProcessing='Prohibit'
 $xs.XmlResolver=$null
 $xs.MaxCharactersInDocument=8388608
 $rx=[Xml.XmlReader]::Create([IO.MemoryStream]::new($bytes),$xs)
 try {
  while($rx.Read()){
   if($rx.NodeType -eq 'Element' -and $rx.NamespaceURI -ceq 'http://www.w3.org/2001/XMLSchema' -and $rx.LocalName -cin @('include','import','redefine','override')){
    $dep=$rx.GetAttribute('schemaLocation')
    if(!$dep -or $m.arquivos.Keys -cnotcontains $dep){throw 'Dependência ausente ou externa'}
   }
  }
 }finally{$rx.Dispose()}
 $resolver.Add([uri]("https://pacote.invalid/"+$name),$bytes)
}
$b=Read-Local52 $Xml 1048576
$s=[Xml.XmlReaderSettings]::new()
$s.DtdProcessing='Prohibit'
$s.XmlResolver=$null
$s.MaxCharactersInDocument=1048576
$reader=[Xml.XmlReader]::Create([IO.MemoryStream]::new($b),$s)
try{
 $d=[Xml.XmlDocument]::new()
 $d.XmlResolver=$null
 $d.Load($reader)
}finally{$reader.Dispose()}
$ns='http://www.portalfiscal.inf.br/nfe'
$mgr=[Xml.XmlNamespaceManager]::new($d.NameTable)
$mgr.AddNamespace('n',$ns)
$amb=$d.SelectNodes('//n:infNFe/n:ide/n:tpAmb',$mgr)
if ($amb.Count -ne 1 -or $amb[0].InnerText -cne '2' -or $d.DocumentElement.NamespaceURI -cne $ns){throw 'Somente XML fictício de homologação'}
if($PacoteNFe){
 $info=$d.SelectNodes('/n:NFe/n:infNFe | /n:nfeProc/n:NFe/n:infNFe',$mgr)
 if($info.Count -ne 1 -or $info[0].GetAttribute('versao') -cne '4.00' -or $info[0].SelectSingleNode('n:ide/n:mod',$mgr).InnerText -cne '55'){throw 'Perfil NF-e 4.00 modelo 55 obrigatório'}
}
$entry=switch -CaseSensitive ($d.DocumentElement.LocalName){
 'NFe' {'nfe_v4.00.xsd'}
 'nfeProc' {'procNFe_v4.00.xsd'}
 default {throw 'Envelope não suportado'}
}
$set=[Xml.Schema.XmlSchemaSet]::new()
$set.XmlResolver=$resolver
$handler=[Xml.Schema.ValidationEventHandler]{param($sender,$eventArgs) throw $eventArgs.Message}
$set.add_ValidationEventHandler($handler)
[void]$set.Add($ns,('https://pacote.invalid/'+$entry))
$set.Compile()
if(!$set.IsCompiled){throw 'Compilação incompleta'}
$s.Schemas=$set
$s.ValidationType='Schema'
$s.ValidationFlags='ReportValidationWarnings,ProcessIdentityConstraints'
$s.add_ValidationEventHandler($handler)
$reader=[Xml.XmlReader]::Create([IO.MemoryStream]::new($b),$s)
try{while($reader.Read()){} }finally{$reader.Dispose()}
[pscustomobject]@{Fonte=$m.fonte;Entrada=$entry;Revisao=$m.revisao;Autenticidade='Não verificada';Versao=$m.versao;Manifesto=$ShaManifesto;Documento=(Get-Digest52 $b);XSD='Conforme ao pacote fornecido';AptoReal=$false}
