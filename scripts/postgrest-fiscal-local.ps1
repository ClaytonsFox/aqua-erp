# Executar em um processo PowerShell dedicado ao laboratório local.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$PgBin,
  [Parameter(Mandatory)][string]$Postgrest,
  [switch]$Iniciar
)
$ErrorActionPreference = 'Stop'
$bin = (Resolve-Path -LiteralPath $PgBin).Path
$exe = (Resolve-Path -LiteralPath $Postgrest).Path
$dll = Join-Path $bin 'libpq.dll'
$pg = Join-Path $bin 'postgres.exe'
foreach ($arquivo in @($pg, $dll, $exe)) {
  $fluxo = [IO.File]::OpenRead($arquivo)
  try {
    $leitor = [IO.BinaryReader]::new($fluxo)
    $fluxo.Position = 60
    $fluxo.Position = $leitor.ReadInt32()
    if ($leitor.ReadUInt32() -ne 0x4550 -or $leitor.ReadUInt16() -ne 0x8664) {
      throw "O laboratório requer binários Windows x64. Confira $arquivo."
    }
  } finally { $fluxo.Dispose() }
}
if ((Get-Item -LiteralPath $dll).VersionInfo.FileVersion -ne (Get-Item -LiteralPath $pg).VersionInfo.FileVersion) {
  throw 'Use o libpq e o servidor da mesma distribuição PostgreSQL.'
}
$anterior = $env:Path
try {
  $env:Path = "$bin;$anterior"
  & $pg --version
  if ($LASTEXITCODE) { throw 'Falha ao carregar o PostgreSQL.' }
  & $exe --version
  if ($LASTEXITCODE) { throw 'Falha ao carregar o PostgREST.' }
  if ($Iniciar) {
    if (!$env:FISCAL_LAB_REST_PASSWORD -or !$env:FISCAL_LAB_JWT) { throw 'Defina os segredos temporários do laboratório.' }
    $senha = [Uri]::EscapeDataString($env:FISCAL_LAB_REST_PASSWORD)
    $env:PGRST_DB_URI = "postgres://authenticator:$senha@127.0.0.1:55438/fiscal_ui?sslmode=disable"
    $env:PGRST_JWT_SECRET = $env:FISCAL_LAB_JWT
    $env:PGRST_DB_ANON_ROLE = 'anon'
    $env:PGRST_DB_SCHEMAS = 'public'
    $env:PGRST_SERVER_HOST = '127.0.0.1'
    $env:PGRST_SERVER_PORT = '55440'
    & $exe
    if ($LASTEXITCODE) { throw 'O PostgREST local foi interrompido com erro.' }
  }
} finally { $env:Path = $anterior }
