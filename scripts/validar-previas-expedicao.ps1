# Execute com PowerShell 7. Gera somente arquivos PNG.
param([Parameter(Mandatory)][string] $Impressora)
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Text.UTF8Encoding]::new($false)
$dir = Join-Path (Split-Path -Parent $PSScriptRoot) '.homologacao'
$fila = Get-Content (Join-Path $dir 'fila13.json') -Raw -Encoding utf8 | ConvertFrom-Json
if (($fila.ordens.tipo -join ',') -ne 'separar,liberar' -or
    !$fila.cupom.numero -or $fila.ordens[0].pre_venda_id -ne $fila.ordens[1].pre_venda_id) {
    throw 'Sequência de teste inválida.'
}
foreach ($ordem in $fila.ordens) {
    if ($ordem.tipo -eq 'liberar') {
        $ordem | Add-Member -NotePropertyName comprovante -NotePropertyValue $fila.cupom
    }
    $setor = if ($ordem.tipo -eq 'liberar') { 'caixa' } else { 'expedicao' }
    $destino = Join-Path $dir "$($ordem.tipo)13.png"
    $ordem | ConvertTo-Json -Depth 15 -Compress | pwsh.exe -NoProfile -File (Join-Path $PSScriptRoot 'expedicao-windows.ps1') -OrdemLocal -Setor $setor -Previa $destino -Impressora $Impressora
    if ($LASTEXITCODE) { throw 'Falha na geração de prévia.' }
    Get-Item $destino | Select-Object Name, Length
}
