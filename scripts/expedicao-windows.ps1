# Execute no Windows PowerShell no computador da impressora.
[CmdletBinding(DefaultParameterSetName = 'Teste')]
param(
    [string] $Impressora = 'Bematech MP-4200 HS',
    [Parameter(ParameterSetName = 'Teste')]
    [switch] $ImprimirTeste,
    [Parameter(Mandatory, ParameterSetName = 'OrdemLocal')]
    [switch] $OrdemLocal,
    [ValidateRange(1,3)][int] $Vias = 1,
    [ValidateSet('caixa','expedicao')][string] $Setor,
    [Parameter(ParameterSetName = 'OrdemLocal')]
    [ValidateNotNullOrEmpty()][string] $Previa,
    [Parameter(ParameterSetName = 'Fila')]
    [string] $EmpresaHml,
    [Parameter(Mandatory, ParameterSetName = 'Fila')]
    [uri] $SupabaseUrl,
    [Parameter(Mandatory, ParameterSetName = 'Fila')]
    [string] $ChavePublicavel,
    [Parameter(Mandatory, ParameterSetName = 'Fila')]
    [pscredential] $Credencial
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Invoke-DocumentoExpedicao($doc) {
        if ($Previa) { $doc.PrintController = [Drawing.Printing.PreviewPrintController]::new() }
        $doc.Print()
        if ($Previa) {
            $paginas = $doc.PrintController.GetPreviewPageInfo()
            if ($paginas.Count -ne 1) { throw 'A prévia do teste exige uma página.' }
            $papel = $paginas[0].PhysicalSize
            $img = [Drawing.Bitmap]::new($papel.Width, $papel.Height)
            $canvas = [Drawing.Graphics]::FromImage($img)
            try {
                $canvas.Clear([Drawing.Color]::White)
                $canvas.DrawImage($paginas[0].Image, 0, 0, $img.Width, $img.Height)
            } finally { $canvas.Dispose() }
            try { $img.Save($Previa, [Drawing.Imaging.ImageFormat]::Png) }
            finally { $img.Dispose(); $paginas[0].Image.Dispose() }
        }
}

function Add-CabecalhoEmpresa($empresa, [scriptblock] $adicionar) {
    $br = [cultureinfo]'pt-BR'
    $nome = ([string]$empresa.nome).Trim()
    if (!$nome) { $nome = 'AquaERP' }
    & $adicionar @($nome.ToUpper($br)) 'central-negrito'
    $documento = ([string]$empresa.documento).Trim()
    if ($documento) { & $adicionar @("CPF/CNPJ: $documento") 'central' }
    foreach ($campo in @($empresa.endereco, $empresa.cidade)) {
        $texto = ([string]$campo).Trim()
        if ($texto) { & $adicionar @($texto.ToUpper($br)) 'central' }
    }
    $fone = ([string]$empresa.fone).Trim()
    $email = ([string]$empresa.email).Trim()
    if ($fone) { & $adicionar @("Fone: $fone") 'central' }
    if ($email) { & $adicionar @("E-mail: $email") 'central' }
}

function Send-CaixaTermico($Ordem) {
    $v = $Ordem.comprovante
    if ($Ordem.tipo -ne 'liberar' -or !$v.numero -or !$v.itens.Count -or $null -eq $v.total) {
        throw 'Confira a venda antes de liberar a entrega.'
    }
    $br = [cultureinfo]'pt-BR'
    $linhas = [Collections.Generic.List[object]]::new()
    $linha = {
        param([string[]] $Campos, [string] $Formato = 'normal', [double[]] $Colunas = @(1))
        $linhas.Add(@{ campos = $Campos; formato = $Formato; colunas = $Colunas })
    }
    $formas = @{
        pix='Pix'; dinheiro='Dinheiro'; cartao_debito='Cartão de débito'
        cartao_credito_vencimento='Crédito à vista'
        cartao_credito_parcelado="Crédito em $($v.parcelas)x"
    }
    $forma = $formas[$v.condicao]
    if (!$forma) { throw 'Confira a forma de pagamento.' }
    $instante = if ($v.criado_em -is [datetime]) { [DateTimeOffset] $v.criado_em }
        else { [DateTimeOffset]::Parse($v.criado_em,[cultureinfo]::InvariantCulture) }
    $hora = [TimeZoneInfo]::ConvertTime($instante,[TimeZoneInfo]::FindSystemTimeZoneById('E. South America Standard Time')).ToString('HH:mm')
    $dia = [datetime]::ParseExact($v.data,'yyyy-MM-dd',$br).ToString('dd/MM/yyyy',$br)
    & $linha @('') 'divisor'
    Add-CabecalhoEmpresa $v.empresa $linha
    & $linha @('') 'divisor'
    & $linha @('CAIXA') 'central-titulo'
    & $linha @('HOMOLOGAÇÃO - SEM VALOR FISCAL') 'titulo'
    & $linha @("Data: $dia","Hora: $hora") 'normal' @(0.54,0.46)
    $pedido = $Ordem.dados.pedido
    if (!$pedido -and $v.observacoes -match '^Pré-venda #(\d+)') { $pedido = $Matches[1] }
    if ($pedido) { & $linha @("Pedido: #$pedido","Venda: #$($v.numero)") 'normal' @(0.54,0.46) }
    else { & $linha @("Venda: #$($v.numero)") }
    & $linha @("Vendedor: $($v.vendedor)")
    & $linha @("Cliente: $($v.cliente)")
    & $linha @('') 'divisor'
    $col = @(0.30,0.42,0.28)
    & $linha @('Qtd.','Unit. (R$)','Líq. (R$)') 'grade-negrito' $col
    [decimal]$bruto = 0
    foreach ($item in $v.itens) {
        $qtd = ([decimal]$item.quantidade).ToString('0.###',$br)
        $preco = [decimal]$item.preco
        $bruto += [decimal]::Round([decimal]$item.quantidade * $preco,2,[MidpointRounding]::AwayFromZero)
        & $linha @("$($item.codigo)  $($item.produto)") 'itens-negrito'
        & $linha @("$qtd $($item.unidade)",$preco.ToString('N2',$br),([decimal]$item.total).ToString('N2',$br)) 'grade-valor' $col
    }
    & $linha @('') 'divisor'
    $frete = [decimal]$v.frete
    $total = [decimal]$v.total
    $desconto = $bruto + $frete - $total
    if ($desconto -lt 0) { throw 'Confira o total do comprovante.' }
    & $linha @('Subtotal bruto:',"R$ $($bruto.ToString('N2',$br))") 'valores' @(0.5,0.5)
    & $linha @('Desconto:',"R$ $($desconto.ToString('N2',$br))") 'valores' @(0.5,0.5)
    if ($frete -gt 0) { & $linha @('Frete:',"R$ $($frete.ToString('N2',$br))") 'valores' @(0.5,0.5) }
    & $linha @('TOTAL:',"R$ $($total.ToString('N2',$br))") 'valores-negrito' @(0.4,0.6)
    & $linha @('Pagamento:',$forma) 'valores' @(0.39,0.61)
    & $linha @('') 'divisor'
    & $linha @('PAGAMENTO CONFIRMADO') 'central-negrito'
    & $linha @('LIBERAR ENTREGA') 'central-titulo'
    & $linha @('') 'divisor'
    Send-LinhasTermicas $linhas "AquaERP Caixa $($v.numero)"
}

function Send-ComprovanteToPrinter($Comprovante) {
    $cultura = [cultureinfo] 'pt-BR'
    $dinheiro = { param($valor) ([decimal] $valor).ToString('N2', $cultura) }
    $linhas = [Collections.Generic.List[object]]::new()
    $linha = {
        param([string[]] $Campos, [string] $Formato = 'normal', [double[]] $Colunas = @(1))
        $linhas.Add(@{ campos = $Campos; formato = $Formato; colunas = $Colunas })
    }
    Add-CabecalhoEmpresa $Comprovante.empresa $linha
    & $linha @('') 'divisor'
    & $linha @('CUPOM DE COMPRA / COMPROVANTE DE VENDA') 'titulo'
    & $linha @('COMPROVANTE NÃO FISCAL') 'central-negrito'
    & $linha @('') 'divisor'
    $data = [datetime]::ParseExact($Comprovante.data, 'yyyy-MM-dd', $cultura).ToString('dd/MM/yyyy', $cultura)
    $instante = if ($Comprovante.criado_em -is [datetime]) {
        [DateTimeOffset] $Comprovante.criado_em
    } else {
        [DateTimeOffset]::Parse($Comprovante.criado_em, [cultureinfo]::InvariantCulture)
    }
    $hora = [TimeZoneInfo]::ConvertTime($instante, [TimeZoneInfo]::FindSystemTimeZoneById('E. South America Standard Time')).ToString('HH:mm:ss')
    & $linha @("Data: $data", "Hora: $hora") 'normal' @(0.55, 0.45)
    & $linha @("Pedido/Venda: #$($Comprovante.numero)")
    if ($Comprovante.vendedor) { & $linha @("Vendedor: $($Comprovante.vendedor)") }
    if ($Comprovante.cliente) { & $linha @("Cliente: $($Comprovante.cliente)") }
    if ($Comprovante.documento_cliente) { & $linha @("CPF/CNPJ: $($Comprovante.documento_cliente)") }
    if ($Comprovante.observacoes) { & $linha @("Obs.: $($Comprovante.observacoes)") }
    & $linha @('') 'divisor'
    $larguras = @(0.15, 0.32, 0.13, 0.19, 0.21)
    & $linha @('Cód.', 'Descrição', 'Qtd.', 'Vl. un.', 'Total') 'itens-negrito' $larguras
    $unidades = @($Comprovante.itens | Select-Object -ExpandProperty unidade -Unique)
    foreach ($item in $Comprovante.itens) {
        $quantidade = ([decimal] $item.quantidade).ToString('0.###', $cultura)
        & $linha @($item.codigo, $item.produto, $quantidade, (& $dinheiro $item.preco), (& $dinheiro $item.total)) 'itens' $larguras
    }
    & $linha @('') 'divisor'
    if ($unidades.Count -eq 1) {
        $qtdTotal = ($Comprovante.itens | Measure-Object -Property quantidade -Sum).Sum
        & $linha @('Qtd. total de itens:', ([decimal] $qtdTotal).ToString('0.###', $cultura)) 'valores' @(0.59,0.41)
    } else {
        & $linha @('Itens listados:', [string] @($Comprovante.itens).Count) 'valores' @(0.59,0.41)
    }
    $desconto = [Math]::Max([decimal] 0, [decimal] $Comprovante.subtotal + [decimal] $Comprovante.frete - [decimal] $Comprovante.total)
    & $linha @('Subtotal:', "R$ $(& $dinheiro $Comprovante.subtotal)") 'valores' @(0.59,0.41)
    & $linha @('Desconto:', "R$ $(& $dinheiro $desconto)") 'valores' @(0.59,0.41)
    if ($Comprovante.frete -gt 0) { & $linha @('Frete:', "R$ $(& $dinheiro $Comprovante.frete)") 'valores' @(0.59,0.41) }
    $rotuloTotal = 'Total a pagar:'
    & $linha @($rotuloTotal, "R$ $(& $dinheiro $Comprovante.total)") 'valores-negrito' @(0.59,0.41)
    & $linha @('') 'divisor'
    $condicoes = @{
        pix='PIX'; dinheiro='Dinheiro'; cartao_debito='Cartão de débito'
        cartao_credito_vencimento='Cartão de crédito à vista'
        cartao_credito_parcelado="Cartão de crédito parcelado ($($Comprovante.parcelas)x)"
    }
    & $linha @('Condição de pagamento:', $condicoes[$Comprovante.condicao]) 'valores' @(0.53,0.47)
    & $linha @('') 'divisor'
    & $linha @('OBRIGADO PELA PREFERÊNCIA!') 'central'
    & $linha @('VOLTE SEMPRE!') 'central'
    & $linha @('') 'divisor'

    Send-LinhasTermicas $linhas "AquaERP Comprovante $($Comprovante.numero)"
}

function Send-ExpedicaoTermica($Ordem) {
    $d = $Ordem.dados
    $linhas = [Collections.Generic.List[object]]::new()
    $linha = {
        param([string[]] $Campos, [string] $Formato = 'normal', [double[]] $Colunas = @(1))
        $linhas.Add(@{ campos = $Campos; formato = $Formato; colunas = $Colunas })
    }
    $instante = if ($Ordem.criada_em -is [datetime]) { [DateTimeOffset] $Ordem.criada_em }
        elseif ($Ordem.criada_em) { [DateTimeOffset]::Parse($Ordem.criada_em,[cultureinfo]::InvariantCulture) }
    $dia = $hora = '-'
    if ($instante) {
        $local = [TimeZoneInfo]::ConvertTime($instante,[TimeZoneInfo]::FindSystemTimeZoneById('E. South America Standard Time'))
        $dia = $local.ToString('dd/MM/yyyy',[cultureinfo]::InvariantCulture)
        $hora = $local.ToString('HH:mm')
    }
    $nome = if ($d.empresa_nome) { $d.empresa_nome } else { 'AquaERP' }
    & $linha @('') 'divisor'
    & $linha @($nome.ToUpper([cultureinfo]'pt-BR')) 'central-negrito'
    & $linha @('') 'divisor'
    & $linha @('EXPEDIÇÃO') 'central-titulo'
    if ($EmpresaHml) { & $linha @('HOMOLOGAÇÃO - SEM VALOR FISCAL') 'titulo' }
    if ($Ordem.tipo -eq 'revisar') { & $linha @("REVISAR - REVISÃO $($Ordem.revisao)") 'central-negrito' }
    if ($Ordem.tipo -eq 'cancelar') { & $linha @('CANCELAR SEPARAÇÃO') 'central-negrito' }
    & $linha @("Data: $dia","Hora: $hora") 'normal' @(0.54,0.46)
    & $linha @("Pedido: #$($d.pedido)")
    & $linha @("Vendedor: $($d.vendedor)")
    & $linha @("Cliente: $($d.cliente)")
    & $linha @('') 'divisor'
    if ([decimal]$d.frete_valor -gt 0) {
        & $linha @('DELIVERY') 'central-titulo'
        & $linha @("Rua: $($d.endereco_entrega)")
        & $linha @("Nº: $($d.numero_endereco)","Telefone: $($d.telefone)") 'normal' @(0.3,0.7)
        & $linha @("Transportadora: $($d.frete_empresa)")
        & $linha @("Obs.: $($d.observacoes)")
        & $linha @('') 'divisor'
    }
    if ($Ordem.tipo -ne 'cancelar') {
        $col = @(0.29,0.47,0.24)
        & $linha @('Cód.','Descrição','Qtd.') 'grade-negrito' $col
        foreach ($item in $d.itens) {
            $qtd = ([decimal]$item.quantidade).ToString('0.###',[cultureinfo]'pt-BR')
            & $linha @($item.codigo,$item.produto,"$qtd $($item.unidade)") 'grade' $col
        }
        & $linha @('') 'divisor'
        if ($d.mensagem) {
            & $linha @($d.mensagem) 'central'
            & $linha @('') 'divisor'
        }
    }
    Send-LinhasTermicas $linhas "AquaERP Expedição $($Ordem.id)"
}

function Send-LinhasTermicas($linhas, $nomeDocumento) {
    $doc = [Drawing.Printing.PrintDocument]::new()
    $fonts = @{
        normal = [Drawing.Font]::new('Arial', 9); negrito = [Drawing.Font]::new('Arial', 9, [Drawing.FontStyle]::Bold)
        sublinhado = [Drawing.Font]::new('Arial',9,([Drawing.FontStyle]::Bold -bor [Drawing.FontStyle]::Underline))
        grade = [Drawing.Font]::new('Arial',7.5)
        titulo = [Drawing.Font]::new('Arial', 6.5, [Drawing.FontStyle]::Bold)
        itens = [Drawing.Font]::new('Arial', 8); 'itens-negrito' = [Drawing.Font]::new('Arial', 8, [Drawing.FontStyle]::Bold)
    }
    $formatos = @{
        esquerda = [Drawing.StringFormat]::new(); centro = [Drawing.StringFormat]::new(); direita = [Drawing.StringFormat]::new()
    }
    $formatos.centro.Alignment = 'Center'
    $formatos.direita.Alignment = 'Far'
    try {
        $doc.PrinterSettings.PrinterName = $Impressora
        if (!$doc.PrinterSettings.IsValid) { throw 'A impressora configurada não está disponível neste Windows.' }
        $doc.DocumentName = $nomeDocumento
        $doc.PrinterSettings.Copies = $Vias
        $doc.PrintController = [Drawing.Printing.StandardPrintController]::new()
        $margem = if ($doc.DefaultPageSettings.PaperSize.Width -gt 500) { 50 } else { 8 }
        $doc.DefaultPageSettings.Margins = [Drawing.Printing.Margins]::new($margem, $margem, $margem, $margem)
        $estado = @{ linha = 0 }
        $doc.add_PrintPage({
            param($Origem, $Pagina)
            $limites = $Pagina.MarginBounds
            $largura = if ($limites.Width -gt 500) { $limites.Width } else { [Math]::Min($limites.Width, 252) }
            $y = [single] $limites.Top
            while ($estado.linha -lt $linhas.Count) {
                $r = $linhas[$estado.linha]
                if ($r.formato -eq 'divisor') {
                    $Pagina.Graphics.DrawLine([Drawing.Pens]::Black, [single] $limites.Left, ($y + 3), [single] ($limites.Left + $largura), ($y + 3))
                    $y += 7
                    $estado.linha++
                    continue
                }
                $fonte = if ($r.formato -eq 'central-titulo') { $fonts.sublinhado } elseif ($r.formato -eq 'grade') { $fonts.grade } elseif ($r.formato -eq 'titulo') { $fonts.titulo } elseif ($r.formato -like 'itens*') { $fonts[$r.formato] }
                    elseif ($r.formato -like '*negrito') { $fonts.negrito } else { $fonts.normal }
                $altura = 0
                for ($i = 0; $i -lt $r.campos.Count; $i++) {
                    $altura = [Math]::Max($altura, [Math]::Ceiling($Pagina.Graphics.MeasureString($r.campos[$i] + ' ', $fonte, [int] ($largura * $r.colunas[$i])).Height))
                }
                if ($r.formato -eq 'grade') { $altura = [Math]::Max([double]32,[double]$altura) }
                if ($y + $altura -gt $limites.Bottom -and $y -gt $limites.Top) { $Pagina.HasMorePages = $true; return }
                $x = [single] $limites.Left
                for ($i = 0; $i -lt $r.campos.Count; $i++) {
                    $w = [single] ($largura * $r.colunas[$i])
                    if ($r.formato -like 'grade*' -and $i -gt 0) {
                        $Pagina.Graphics.DrawLine([Drawing.Pens]::Black,$x,$y,$x,($y+$altura))
                    }
                    $alinhamento = if ($r.formato -eq 'grade-negrito' -or ($r.formato -eq 'grade' -and $i -eq 2) -or $r.formato -like 'central*' -or $r.formato -eq 'titulo') { $formatos.centro }
                        elseif (($r.formato -eq 'grade-valor' -and $i -gt 0) -or ($r.formato -like 'itens*' -and $i -ge 2) -or ($r.formato -like 'valores*' -and $i -eq 1)) { $formatos.direita }
                        else { $formatos.esquerda }
                    $caixa = [Drawing.RectangleF]::new($x, $y, $w, $altura)
                    $Pagina.Graphics.DrawString([string] $r.campos[$i], $fonte, [Drawing.Brushes]::Black, $caixa, $alinhamento)
                    $x += $w
                }
                $y += $altura
                if ($r.formato -eq 'grade-negrito') {
                    $Pagina.Graphics.DrawLine([Drawing.Pens]::Black,[single]$limites.Left,$y,[single]($limites.Left+$largura),$y)
                }
                $estado.linha++
            }
            $Pagina.HasMorePages = $false
        })
        Invoke-DocumentoExpedicao $doc
    } finally {
        $doc.Dispose()
        foreach ($fonte in $fonts.Values) { $fonte.Dispose() }
        foreach ($formato in $formatos.Values) { $formato.Dispose() }
    }
}

function Send-OrdemToPrinter($Ordem) {
    if ($Setor -eq 'caixa' -and !$Ordem.teste) { Send-CaixaTermico $Ordem; return }
    if ($Ordem.comprovante) { Send-ComprovanteToPrinter $Ordem.comprovante; return }
    if (!$Ordem.teste -and $Ordem.tipo -in 'separar','revisar','cancelar' -and ($Setor -eq 'expedicao' -or $Ordem.dados.empresa_nome)) {
        Send-ExpedicaoTermica $Ordem
        return
    }
    $orientacao = @{
        separar = 'SEPARAR - AGUARDANDO PAGAMENTO'
        revisar = 'REVISAR - AGUARDANDO PAGAMENTO'
        cancelar = 'CANCELAR SEPARAÇÃO'
        liberar = 'PAGAMENTO CONFIRMADO - LIBERAR ENTREGA'
    }[$Ordem.tipo]
    if (!$orientacao) { throw 'Tipo de ordem desconhecido.' }

    $linhas = [System.Collections.Generic.List[string]]::new()
    if ($EmpresaHml) { $linhas.Add("HOMOLOGAÇÃO - $EmpresaHml - SEM VALOR FISCAL") }
    if (!$Ordem.teste) { $linhas.Add('ORDEM DE EXPEDIÇÃO') }
    if ($Ordem.teste) { $linhas.Add("TESTE - $Setor - SEM VALOR FISCAL") }
    if (!$Ordem.teste) { $linhas.Add($orientacao) }
    $linhas.Add("Pedido #$($Ordem.dados.pedido) | Revisão $($Ordem.revisao)")
    $linhas.Add("Cliente: $($Ordem.dados.cliente)")
    if ($Ordem.dados.entrega -and $Ordem.dados.endereco_entrega) {
        $linhas.Add("Entrega: $($Ordem.dados.endereco_entrega)")
    }
    if ($Ordem.dados.frete_empresa) { $linhas.Add("Transportadora: $($Ordem.dados.frete_empresa)") }
    if ($Ordem.dados.observacoes) { $linhas.Add("Observações: $($Ordem.dados.observacoes)") }
    if ($Ordem.tipo -in 'separar', 'revisar') {
        $linhas.Add('')
        foreach ($item in $Ordem.dados.itens) {
            $qtd = ([decimal] $item.quantidade).ToString('0.###', [cultureinfo] 'pt-BR')
            $linhas.Add("$qtd $($item.unidade) - $($item.produto)")
        }
    }

    $doc = [System.Drawing.Printing.PrintDocument]::new()
    $fonte = [System.Drawing.Font]::new('Arial', 9)
    try {
        $doc.PrinterSettings.PrinterName = $Impressora
        if (!$doc.PrinterSettings.IsValid) { throw 'A impressora configurada não está disponível neste Windows.' }
        $doc.DocumentName = "AquaERP Expedição $($Ordem.id)"
        $doc.PrintController = [System.Drawing.Printing.StandardPrintController]::new()
        $doc.PrinterSettings.Copies = $Vias
        $margem = if ($doc.DefaultPageSettings.PaperSize.Width -gt 500) { 50 } else { 8 }
        $doc.DefaultPageSettings.Margins = [Drawing.Printing.Margins]::new($margem, $margem, $margem, $margem)
        $estado = @{ linha = 0 }
        $doc.add_PrintPage({
            param($Origem, $Pagina)
            $limites = $Pagina.MarginBounds
            $largura = [Math]::Min($limites.Width, 252)
            $y = [single] $limites.Top
            while ($estado.linha -lt $linhas.Count) {
                $linha = $linhas[$estado.linha]
                $altura = [Math]::Ceiling($Pagina.Graphics.MeasureString($linha + ' ', $fonte, [int] $largura).Height)
                if ($y + $altura -gt $limites.Bottom -and $y -gt $limites.Top) {
                    $Pagina.HasMorePages = $true
                    return
                }
                $caixa = [System.Drawing.RectangleF]::new($limites.Left, $y, $largura, $altura)
                $Pagina.Graphics.DrawString($linha, $fonte, [System.Drawing.Brushes]::Black, $caixa)
                $y += $altura
                $estado.linha++
            }
            $Pagina.HasMorePages = $false
        })
        Invoke-DocumentoExpedicao $doc
    } finally {
        $doc.Dispose()
        $fonte.Dispose()
    }
}

if ($OrdemLocal) {
    [Console]::InputEncoding = [System.Text.Encoding]::UTF8
    $pedidoLocal = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
    if ($Setor) {
        $EmpresaHml = 'TESTE'
        if ($pedidoLocal.teste) {
            $pedidoLocal = @{teste=$true;id='TESTE';tipo='separar';revisao=1;dados=@{pedido='TESTE';cliente='FICTÍCIO'}}
        } elseif ($Setor -eq 'caixa') {
            if ($pedidoLocal.tipo -ne 'liberar' -or !$pedidoLocal.comprovante.numero) { throw 'Comprovante inválido.' }
            # O cabeçalho preserva a empresa e identifica a homologação separadamente.
        } elseif ($pedidoLocal.tipo -notin 'separar','revisar','cancelar' -or $pedidoLocal.comprovante) { throw 'Ordem inválida.' }
    }
    if ($Previa) { $EmpresaHml = 'TESTE LOCAL' }
    if ($Previa -and !$Setor -and $pedidoLocal.comprovante) { $pedidoLocal.comprovante.empresa.nome = 'HOMOLOGAÇÃO - TESTE LOCAL' }
    Send-OrdemToPrinter $pedidoLocal
    return
}

if ($PSCmdlet.ParameterSetName -eq 'Teste') {
    if ($ImprimirTeste) {
        Send-OrdemToPrinter @{
            id = 'TESTE'; revisao = 1; tipo = 'separar'; dados = @{
                pedido = 'TESTE'; cliente = 'Teste de impressão - sem pedido real';
                itens = @(@{ unidade = 'unidade'; quantidade = 1; produto = 'Amostra de ordem de expedição' })
            }
        }
        Write-Output 'Ordem de teste enviada à fila do Windows.'
    } else {
        $config = [System.Drawing.Printing.PrinterSettings]::new()
        $config.PrinterName = $Impressora
        [pscustomobject] @{ Impressora = $Impressora; Disponivel = $config.IsValid }
        if (!$config.IsValid) { exit 1 }
    }
    return
}

if (!$SupabaseUrl.IsAbsoluteUri -or $SupabaseUrl.Scheme -ne 'https') {
    throw 'Informe o endereço HTTPS do Supabase.'
}
$baseUrl = $SupabaseUrl.AbsoluteUri.TrimEnd('/')
if ($baseUrl -eq 'https://ahhzlqpihwxacmlgughe.supabase.co' -and $EmpresaHml -notmatch '^EMP-[0-9]{6,}$') { throw 'Informe a empresa de homologação.' }
if ($EmpresaHml -and $baseUrl -ne 'https://ahhzlqpihwxacmlgughe.supabase.co') { throw 'Projeto de homologação inválido.' }
$headers = @{ apikey = $ChavePublicavel }
$login = @{
    email = $Credencial.UserName
    password = $Credencial.GetNetworkCredential().Password
} | ConvertTo-Json -Compress
try {
    $sessao = Invoke-RestMethod -Method Post -Uri "$baseUrl/auth/v1/token?grant_type=password" `
        -Headers $headers -ContentType 'application/json' -Body $login -TimeoutSec 20
} finally {
    $login = $null
    $Credencial = $null
}
$renovarEm = [DateTimeOffset]::UtcNow.AddSeconds($sessao.expires_in - 30)
if ($EmpresaHml) {
    $headers.Authorization = "Bearer $($sessao.access_token)"
    $empresas = Invoke-RestMethod -Method Post -Uri "$baseUrl/rest/v1/rpc/empresas_da_sessao" -Headers $headers -Body '{}' -ContentType 'application/json' -TimeoutSec 20
    $destino = @($empresas | Where-Object { $_.codigo -eq $EmpresaHml })
    if ($destino.Count -ne 1) { throw 'Empresa indisponível para esta estação.' }
    $dados = @{ p_empresa = $destino[0].id } | ConvertTo-Json -Compress
    $escolhida = Invoke-RestMethod -Method Post -Uri "$baseUrl/rest/v1/rpc/selecionar_empresa" -Headers $headers -Body $dados -ContentType 'application/json' -TimeoutSec 20
    if ($escolhida -ne $destino[0].id) { throw 'Empresa não confirmada.' }
}
$conexaoConfirmada = $false

while ($true) {
    if ([DateTimeOffset]::UtcNow -ge $renovarEm) {
        $renovacao = @{ refresh_token = $sessao.refresh_token } | ConvertTo-Json -Compress
        $sessao = Invoke-RestMethod -Method Post -Uri "$baseUrl/auth/v1/token?grant_type=refresh_token" `
            -Headers @{ apikey = $ChavePublicavel } -ContentType 'application/json' -Body $renovacao -TimeoutSec 20
        $renovarEm = [DateTimeOffset]::UtcNow.AddSeconds($sessao.expires_in - 30)
    }
    $headers.Authorization = "Bearer $($sessao.access_token)"
    $ordem = Invoke-RestMethod -Method Post -Uri "$baseUrl/rest/v1/rpc/tomar_ordem_expedicao" `
        -Headers $headers -Body '{}' -ContentType 'application/json' -TimeoutSec 20
    if (!$conexaoConfirmada) {
        Write-Output 'Serviço conectado à fila da expedição.'
        $conexaoConfirmada = $true
    }
    if (!$ordem.id) {
        Start-Sleep -Seconds 4
        continue
    }
    # Em falha, a ordem fica bloqueada para conferência, evitando reimpressão automática.
    if ($EmpresaHml -and $ordem.tipo -eq 'liberar') {
        $dados = @{ p_id = $ordem.id; p_tentativa = $ordem.tentativa_id } | ConvertTo-Json -Compress
        $cupom = Invoke-RestMethod -Method Post -Uri "$baseUrl/rest/v1/rpc/comprovante_para_impressao" -Headers $headers -Body $dados -ContentType 'application/json' -TimeoutSec 20
        if (!$cupom.numero) { throw 'Confira o comprovante antes de liberar.' }
        $cupom.empresa.nome = "HOMOLOGAÇÃO · $EmpresaHml"
        $ordem | Add-Member -NotePropertyName comprovante -NotePropertyValue $cupom
    }
    Send-OrdemToPrinter $ordem
    $confirma = @{ p_id = $ordem.id; p_tentativa = $ordem.tentativa_id } | ConvertTo-Json -Compress
    for ($tentativa = 1; $tentativa -le 3; $tentativa++) {
        try {
            Invoke-RestMethod -Method Post -Uri "$baseUrl/rest/v1/rpc/confirmar_envio_expedicao" `
                -Headers $headers -Body $confirma -ContentType 'application/json' -TimeoutSec 20
            break
        } catch {
            if ($tentativa -eq 3) { throw }
            Start-Sleep -Seconds 2
        }
    }
    Write-Output "Ordem $($ordem.id) enviada à fila do Windows."
}
