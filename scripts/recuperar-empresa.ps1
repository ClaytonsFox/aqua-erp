param(
 [Parameter(Mandatory)][string]$Arquivo,
 [Parameter(Mandatory)][string]$Destino
)
$ErrorActionPreference='Stop'
$senha=Read-Host 'Senha da cópia' -AsSecureString
$credencial=[System.Net.NetworkCredential]::new('', $senha)
try {
 $OutputEncoding=[System.Text.UTF8Encoding]::new($false)
 $credencial.Password | & node (Join-Path $PSScriptRoot 'recuperar-empresa.mjs') $Arquivo $Destino
 if ($LASTEXITCODE -ne 0) {throw 'Recuperação não concluída.'}
} finally { $senha.Dispose(); $credencial=$null }
