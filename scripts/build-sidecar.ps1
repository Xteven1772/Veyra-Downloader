param([switch]$Force)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$binaries = Join-Path $root 'src-tauri\binaries'
New-Item -ItemType Directory -Force -Path $binaries | Out-Null

$deno = Get-Command deno.exe -ErrorAction SilentlyContinue
if (-not $deno) { throw 'No se encontró Deno 2.x. Instálalo para compilar el backend nativo.' }
$rustc = Get-Command rustc.exe -ErrorAction SilentlyContinue
if (-not $rustc) { throw 'No se encontró Rust/rustc. Instala la cadena estable de Rust.' }

$hostLine = (& rustc.exe -vV | Select-String '^host:')
if (-not $hostLine) { throw 'No se pudo identificar el destino de compilación de Rust.' }
$target = ($hostLine.ToString() -replace '^host:\s*', '').Trim()
if ($target -notmatch '^x86_64-pc-windows-msvc$') {
  throw "Esta configuración inicial de Veyra está preparada para Windows x64 MSVC. Destino detectado: $target"
}
$output = Join-Path $binaries "veyra-backend-$target.exe"

$inputs = @((Join-Path $root 'deno.json'))
$inputs += Get-ChildItem (Join-Path $root 'src') -Recurse -File -Include *.ts | ForEach-Object FullName
$inputs += Get-ChildItem (Join-Path $root 'public') -Recurse -File | ForEach-Object FullName
$newestInput = ($inputs | Where-Object { Test-Path $_ } | ForEach-Object { (Get-Item $_).LastWriteTimeUtc } | Measure-Object -Maximum).Maximum
if (-not $Force -and (Test-Path $output) -and ((Get-Item $output).LastWriteTimeUtc -ge $newestInput)) {
  Write-Host 'Backend sidecar actualizado; no hace falta recompilar.'
  exit 0
}

Push-Location $root
try {
  Write-Host "Compilando backend Veyra para $target..."
  & deno.exe compile --no-prompt --target $target --allow-net --allow-run --allow-read --allow-write --allow-env --include public --output $output src/server.ts
  if ($LASTEXITCODE -ne 0) { throw 'Deno no pudo compilar el backend de Veyra.' }
  Write-Host "Backend compilado: $output"
} finally { Pop-Location }
