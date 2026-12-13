param([string] $EmpresaHml, [string] $Impressora = 'Bematech MP-4200 HS')
# O formulário recebe a senha em memória. Nenhuma credencial é gravada.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$mutex = [System.Threading.Mutex]::new($false, 'Local\AquaERP_Expedicao_Piloto')
if (!$mutex.WaitOne(0)) { $mutex.Dispose(); exit 0 }
try {
    $etapa = 'configuração local'
    $raiz = Split-Path -Parent $PSScriptRoot
    $config = & node "--env-file=$raiz/.env.local" -e 'console.log(JSON.stringify([process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY]))'
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao ler a configuração local.' }
    $valores = ConvertFrom-Json -InputObject $config
    $url = $valores[0]
    $chave = $valores[1]
    if (!$url -or !$chave) { throw 'Configuração do Supabase indisponível.' }

    $etapa = 'janela de autenticação'
    $form = [Windows.Forms.Form]::new()
    $form.Text = 'AquaERP - Impressão da expedição'
    $form.StartPosition = 'CenterScreen'
    $form.ClientSize = [Drawing.Size]::new(420, 218)
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true

    $descricao = [Windows.Forms.Label]::new()
    $descricao.SetBounds(16, 12, 390, 38)
    $descricao.Text = 'Entre com sua conta do AquaERP para conectar a Bematech do caixa.'
    $form.Controls.Add($descricao)

    $rotuloEmail = [Windows.Forms.Label]::new()
    $rotuloEmail.SetBounds(16, 58, 390, 18)
    $rotuloEmail.Text = 'E-mail'
    $form.Controls.Add($rotuloEmail)
    $email = [Windows.Forms.TextBox]::new()
    $email.SetBounds(16, 79, 388, 23)
    $form.Controls.Add($email)

    $rotuloSenha = [Windows.Forms.Label]::new()
    $rotuloSenha.SetBounds(16, 110, 390, 18)
    $rotuloSenha.Text = 'Senha'
    $form.Controls.Add($rotuloSenha)
    $senha = [Windows.Forms.TextBox]::new()
    $senha.UseSystemPasswordChar = $true
    $senha.SetBounds(16, 131, 388, 23)
    $form.Controls.Add($senha)

    $conectar = [Windows.Forms.Button]::new()
    $conectar.Text = 'Conectar'
    $conectar.SetBounds(226, 174, 84, 28)
    $conectar.DialogResult = 'OK'
    $form.AcceptButton = $conectar
    $form.Controls.Add($conectar)
    $cancelar = [Windows.Forms.Button]::new()
    $cancelar.Text = 'Cancelar'
    $cancelar.SetBounds(320, 174, 84, 28)
    $cancelar.DialogResult = 'Cancel'
    $form.CancelButton = $cancelar
    $form.Controls.Add($cancelar)

    try {
        if ($form.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { exit 0 }
        if (!$email.Text.Trim() -or !$senha.Text) { throw 'Informe e-mail e senha do AquaERP.' }
        $credencial = [pscredential]::new($email.Text.Trim(), (ConvertTo-SecureString $senha.Text -AsPlainText -Force))
    } finally {
        $senha.Clear()
        $form.Dispose()
    }

    $etapa = 'conexão com a fila'
    & (Join-Path $PSScriptRoot 'expedicao-windows.ps1') -SupabaseUrl $url -ChavePublicavel $chave -Credencial $credencial -EmpresaHml $EmpresaHml -Impressora $Impressora
} catch {
    Write-Error "O serviço da expedição parou na etapa '$etapa' ($($_.Exception.GetType().Name), linha $($_.InvocationInfo.ScriptLineNumber))."
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
