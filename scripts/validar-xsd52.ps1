#requires -Version 7.0
# Verificação à parte. Não grava uma aprovação de negócio.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$Pasta,
 [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ShaManifesto,
 [Parameter(Mandatory)][string]$Xml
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
# Sem resolvedor de fallback. Somente as URIs sintéticas carregadas em memória.
$resolver=[Xml.Resolvers.XmlPreloadedResolver]::new([Xml.Resolvers.XmlKnownDtds]::None)
foreach($name in $m.arquivos.Keys){
 if ($name -cnotmatch '^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*[.]xsd$'){throw 'Nome XSD inválido'}
 $bytes=Read-Local52 ([IO.Path]::Combine($Pasta,$name)) 8388608
 if ((Get-Digest52 $bytes) -ne $m.arquivos[$name]) {throw 'Checksum XSD divergente'}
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
[pscustomobject]@{Versao=$m.versao;Manifesto=$ShaManifesto;Documento=(Get-Digest52 $b);XSD='Conforme ao pacote fornecido';AptoReal=$false}
