param(
  [switch]$OnlyIfMissing
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$envPath = Join-Path $root '.env'
$examplePath = Join-Path $root '.env.example'

if (-not (Test-Path $envPath)) {
  if (Test-Path $examplePath) {
    Copy-Item $examplePath $envPath
  } else {
    [System.IO.File]::WriteAllText($envPath, "TELEGRAM_BOT_TOKEN=`r`nTELEGRAM_ALLOWED_IDS=`r`nGIPHY_API_KEY=`r`nPORT=8765`r`n")
  }
}

$values = @{}
foreach ($line in (Get-Content -LiteralPath $envPath -ErrorAction SilentlyContinue)) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
    $values[$matches[1]] = $matches[2].Trim().Trim('"').Trim("'")
  }
}

$existingToken = [string]$values['TELEGRAM_BOT_TOKEN']
$existingIds = [string]$values['TELEGRAM_ALLOWED_IDS']
$existingGiphy = [string]$values['GIPHY_API_KEY']
if ($OnlyIfMissing -and $existingToken -match '^\d{5,}:[A-Za-z0-9_-]+$' -and $existingIds -match '^\d+(?:[,;]\s*\d+)*$') {
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Veyra Studio · Configuración inicial'
$form.StartPosition = 'CenterScreen'
$form.Size = New-Object System.Drawing.Size(590, 490)
$form.MinimumSize = $form.Size
$form.MaximizeBox = $false
$form.FormBorderStyle = 'FixedDialog'
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::FromArgb(21, 18, 29)
$form.ForeColor = [System.Drawing.Color]::FromArgb(238, 232, 248)
$form.Font = New-Object System.Drawing.Font('Segoe UI', 9)

$title = New-Object System.Windows.Forms.Label
$title.Text = 'Conecta tus servicios'
$title.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 18)
$title.ForeColor = [System.Drawing.Color]::FromArgb(206, 174, 255)
$title.Location = New-Object System.Drawing.Point(28, 22)
$title.Size = New-Object System.Drawing.Size(510, 34)
$form.Controls.Add($title)

$subtitle = New-Object System.Windows.Forms.Label
$subtitle.Text = 'Introduce las credenciales locales para habilitar Telegram. GIPHY es opcional. Los datos se guardan en .env y no se incluyen en los paquetes.'
$subtitle.Location = New-Object System.Drawing.Point(30, 62)
$subtitle.Size = New-Object System.Drawing.Size(510, 42)
$subtitle.ForeColor = [System.Drawing.Color]::FromArgb(177, 166, 194)
$form.Controls.Add($subtitle)

function Add-Field([string]$caption, [int]$y, [string]$value, [bool]$masked) {
  $label = New-Object System.Windows.Forms.Label
  $label.Text = $caption
  $label.Location = New-Object System.Drawing.Point(32, $y)
  $label.Size = New-Object System.Drawing.Size(500, 20)
  $label.ForeColor = [System.Drawing.Color]::FromArgb(221, 211, 235)
  $form.Controls.Add($label)

  $box = New-Object System.Windows.Forms.TextBox
  $box.Location = New-Object System.Drawing.Point(32, ($y + 23))
  $box.Size = New-Object System.Drawing.Size(505, 28)
  $box.Text = $value
  $box.UseSystemPasswordChar = $masked
  $box.BackColor = [System.Drawing.Color]::FromArgb(37, 31, 49)
  $box.ForeColor = [System.Drawing.Color]::White
  $box.BorderStyle = 'FixedSingle'
  $form.Controls.Add($box)
  return $box
}

$tokenBox = Add-Field 'Token del bot de Telegram (obligatorio)' 118 $existingToken $true
$idBox = Add-Field 'Tu Telegram user ID (obligatorio; admite varios separados por coma)' 190 $existingIds $false
$giphyBox = Add-Field 'GIPHY API key (opcional)' 262 $existingGiphy $true

$note = New-Object System.Windows.Forms.Label
$note.Text = 'Obtén o renueva el token con @BotFather. No reutilices un token que hayas compartido en chats o capturas.'
$note.Location = New-Object System.Drawing.Point(32, 338)
$note.Size = New-Object System.Drawing.Size(505, 36)
$note.ForeColor = [System.Drawing.Color]::FromArgb(177, 166, 194)
$form.Controls.Add($note)

$errorLabel = New-Object System.Windows.Forms.Label
$errorLabel.Location = New-Object System.Drawing.Point(32, 376)
$errorLabel.Size = New-Object System.Drawing.Size(505, 25)
$errorLabel.ForeColor = [System.Drawing.Color]::FromArgb(255, 135, 151)
$form.Controls.Add($errorLabel)

$save = New-Object System.Windows.Forms.Button
$save.Text = 'Guardar y continuar'
$save.Location = New-Object System.Drawing.Point(325, 410)
$save.Size = New-Object System.Drawing.Size(212, 34)
$save.BackColor = [System.Drawing.Color]::FromArgb(133, 88, 190)
$save.ForeColor = [System.Drawing.Color]::White
$save.FlatStyle = 'Flat'
$save.FlatAppearance.BorderSize = 0
$form.Controls.Add($save)

$cancel = New-Object System.Windows.Forms.Button
$cancel.Text = 'Cancelar'
$cancel.Location = New-Object System.Drawing.Point(215, 410)
$cancel.Size = New-Object System.Drawing.Size(100, 34)
$cancel.BackColor = [System.Drawing.Color]::FromArgb(48, 41, 60)
$cancel.ForeColor = [System.Drawing.Color]::White
$cancel.FlatStyle = 'Flat'
$form.Controls.Add($cancel)

$cancel.Add_Click({ $form.DialogResult = [System.Windows.Forms.DialogResult]::Cancel; $form.Close() })
$save.Add_Click({
  $token = $tokenBox.Text.Trim()
  $ids = ($idBox.Text.Trim() -replace ';', ',') -replace '\s', ''
  $giphy = $giphyBox.Text.Trim()
  if ($token -notmatch '^\d{5,}:[A-Za-z0-9_-]+$') {
    $errorLabel.Text = 'El token no parece válido. Revisa el valor entregado por @BotFather.'
    return
  }
  if ($ids -notmatch '^\d+(?:,\d+)*$') {
    $errorLabel.Text = 'El user ID debe contener solo números; separa varios IDs con comas.'
    return
  }
  $content = @(
    '# Credenciales privadas de Veyra Studio. No compartas este archivo.',
    "TELEGRAM_BOT_TOKEN=$token",
    "TELEGRAM_ALLOWED_IDS=$ids",
    "GIPHY_API_KEY=$giphy",
    'PORT=8765'
  ) -join "`r`n"
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($envPath, $content + "`r`n", $utf8NoBom)
  $form.DialogResult = [System.Windows.Forms.DialogResult]::OK
  $form.Close()
})

$result = $form.ShowDialog()
if ($result -ne [System.Windows.Forms.DialogResult]::OK) {
  exit 1
}
exit 0
