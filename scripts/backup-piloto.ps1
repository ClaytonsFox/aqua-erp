# Executar com PowerShell 7. Sem credenciais no repositório ou nos argumentos.
$ErrorActionPreference = 'Stop'
$cfg = @{}
foreach ($linha in Get-Content -LiteralPath (Join-Path $PSScriptRoot '../.env.local')) {
    if ($linha -match '^AQUA_BACKUP_(\w+)=(.*)$') {
        $cfg[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
    }
}
foreach ($chave in 'HOST','USER','DIR','PG_DUMP','PG_RESTORE','PGPASS','CA') {
    if (!$cfg[$chave]) { throw "Falta AQUA_BACKUP_$chave" }
}
$dir = [IO.Path]::GetFullPath($cfg.DIR)
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ($dir.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) { throw 'Escolha uma pasta fora do repositório.' }
[void][IO.Directory]::CreateDirectory($dir)
$env:PGPASSFILE=$cfg.PGPASS
$env:PGSSLROOTCERT=$cfg.CA
$env:PGSSLMODE='verify-full'
$env:PGCONNECT_TIMEOUT='15'
$env:PGPASSWORD=$null
$env:PGHOSTADDR=$null
$env:PGSERVICE=$null
$nome = 'aqua-erp-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8) + '.dump'
$final = Join-Path $dir $nome
$parcial = "$final.partial"
& $cfg.PG_DUMP --no-password --format=custom --lock-wait-timeout=20s --host $cfg.HOST --username $cfg.USER --port ($cfg.PORT ?? '5432') --dbname ($cfg.DB ?? 'postgres') --file $parcial
if ($LASTEXITCODE -ne 0) { throw 'Falha ao gerar backup.' }
$lista = & $cfg.PG_RESTORE --list $parcial
if ($LASTEXITCODE -ne 0) { throw 'Catálogo ilegível.' }
foreach ($tabela in 'public vendas','public produtos','public financeiro','public financeiro_baixas','public movimentacoes_estoque','private compras_revenda','public compras_codigos','private pagamentos_cartao_confirmados','private dre_venda_itens') {
    if (!($lista -match "TABLE DATA $tabela ")) { throw "Tabela ausente no backup: $tabela" }
}
& $cfg.PG_RESTORE --exit-on-error --file NUL $parcial
if ($LASTEXITCODE -ne 0) { throw 'Falha ao ler o conteúdo do backup.' }
$hash = (Get-FileHash -LiteralPath $parcial -Algorithm SHA256).Hash
Move-Item -LiteralPath $parcial -Destination $final
Set-Content -LiteralPath "$final.sha256" -Value "$hash  $nome" -Encoding ascii
[pscustomobject]@{Arquivo=$final;Bytes=(Get-Item -LiteralPath $final).Length;SHA256=$hash;Tabelas=($lista -match ' TABLE DATA ').Count} | Format-List
