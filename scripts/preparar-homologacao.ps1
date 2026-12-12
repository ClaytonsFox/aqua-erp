param(
  [Parameter(Mandatory)][string]$Arquivo,
  [string]$PgRestore='pg_restore'
)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if(Test-Path .env.local){throw 'Use uma cópia independente sem .env.local.'}
$arquivo=(Resolve-Path -LiteralPath $Arquivo).Path
$hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $arquivo).Hash
if(((Get-Content -LiteralPath "$arquivo.sha256" -Raw).Trim() -split '\s+')[0] -ne $hash){throw 'Backup com hash divergente.'}
[void][System.IO.Directory]::CreateDirectory((Join-Path (Get-Location) '.homologacao'))
& $PgRestore --exit-on-error --schema-only --no-owner --no-privileges -n public -n private --file .homologacao/base.sql $arquivo
if($LASTEXITCODE -ne 0){throw 'Falha ao extrair a estrutura.'}
node scripts/homologacao.mjs
if($LASTEXITCODE -ne 0){throw 'Falha na validação da estrutura.'}
