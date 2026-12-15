$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$logDir = Join-Path $root 'logs'
$log = Join-Path $logDir 'desktop-launch.log'
$exe = Join-Path $root 'src-tauri\target\debug\veyra-studio.exe'
$cargoToml = Join-Path $root 'src-tauri\Cargo.toml'
$buildStdout = Join-Path $logDir 'cargo-build.stdout.log'
$buildStderr = Join-Path $logDir 'cargo-build.stderr.log'

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
Add-Content -LiteralPath $log -Value "`r`n==== Inicio Veyra 4.9.3 $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===="

try {
    $cargoCommand = Get-Command cargo.exe -ErrorAction SilentlyContinue
    if (-not $cargoCommand) { throw 'Rust/Cargo no está instalado o no está en PATH.' }
    if (-not (Get-Command deno.exe -ErrorAction SilentlyContinue)) { throw 'Deno 2.x no está instalado o no está en PATH.' }
    if (-not (Test-Path -LiteralPath $cargoToml)) { throw 'No se encontró src-tauri\Cargo.toml.' }

    if (-not (Test-Path -LiteralPath (Join-Path $root '.env')) -and (Test-Path -LiteralPath (Join-Path $root '.env.example'))) {
        Copy-Item -LiteralPath (Join-Path $root '.env.example') -Destination (Join-Path $root '.env')
    }

    $inputPaths = @(
        (Join-Path $root 'src-tauri\src'),
        (Join-Path $root 'src-tauri\capabilities'),
        (Join-Path $root 'src-tauri\permissions'),
        (Join-Path $root 'src-tauri\Cargo.toml'),
        (Join-Path $root 'src-tauri\Cargo.lock'),
        (Join-Path $root 'src-tauri\tauri.conf.json'),
        (Join-Path $root 'src-tauri\build.rs'),
        (Join-Path $root 'public\startup.html'),
        (Join-Path $root 'public\startup.css'),
        (Join-Path $root 'public\startup.js')
    )
    $inputs = foreach ($path in $inputPaths) {
        if (Test-Path -LiteralPath $path) {
            $item = Get-Item -LiteralPath $path
            if ($item.PSIsContainer) { Get-ChildItem -LiteralPath $path -Recurse -File }
            else { $item }
        }
    }
    $latestInput = ($inputs | Measure-Object -Property LastWriteTime -Maximum).Maximum
    $needsBuild = -not (Test-Path -LiteralPath $exe)
    if (-not $needsBuild -and $latestInput) {
        $needsBuild = $latestInput -gt (Get-Item -LiteralPath $exe).LastWriteTime
    }

    if ($needsBuild) {
        Add-Content -LiteralPath $log -Value 'Compilando la parte nativa de Veyra. La salida se captura completa para no confundir mensajes de stderr con errores de PowerShell.'
        Remove-Item -LiteralPath $buildStdout, $buildStderr -Force -ErrorAction SilentlyContinue

        # No canalizar directamente cargo a Tee-Object: en Windows PowerShell 5.1
        # el texto normal de stderr puede convertirse en NativeCommandError y cortar
        # la compilación al primer mensaje "Compiling".
        $argumentLine = 'build --manifest-path "{0}"' -f $cargoToml
        $process = Start-Process -FilePath $cargoCommand.Source `
            -ArgumentList $argumentLine `
            -WorkingDirectory $root `
            -Wait -PassThru `
            -RedirectStandardOutput $buildStdout `
            -RedirectStandardError $buildStderr

        Add-Content -LiteralPath $log -Value "Cargo exit code: $($process.ExitCode)"
        if (Test-Path -LiteralPath $buildStdout) {
            Add-Content -LiteralPath $log -Value '----- CARGO STDOUT -----'
            $stdoutText = Get-Content -LiteralPath $buildStdout -Raw -ErrorAction SilentlyContinue
            if ($stdoutText) { Add-Content -LiteralPath $log -Value $stdoutText }
        }
        if (Test-Path -LiteralPath $buildStderr) {
            Add-Content -LiteralPath $log -Value '----- CARGO STDERR -----'
            $stderrText = Get-Content -LiteralPath $buildStderr -Raw -ErrorAction SilentlyContinue
            if ($stderrText) { Add-Content -LiteralPath $log -Value $stderrText }
        }

        if ($process.ExitCode -ne 0) {
            throw "Cargo terminó con código $($process.ExitCode). Consulta logs\cargo-build.stderr.log y logs\desktop-launch.log."
        }
        if (-not (Test-Path -LiteralPath $exe)) {
            throw 'La compilación terminó sin error, pero no se encontró src-tauri\target\debug\veyra-studio.exe.'
        }
    }
    else {
        Add-Content -LiteralPath $log -Value 'Código nativo sin cambios: se omite la compilación.'
    }

    Add-Content -LiteralPath $log -Value 'Abriendo la aplicación de escritorio directamente (sin watcher de Cargo).'
    Start-Process -FilePath $exe -WorkingDirectory $root | Out-Null
    Add-Content -LiteralPath $log -Value 'Proceso de Veyra iniciado correctamente.'
    exit 0
}
catch {
    $message = $_.Exception.Message
    Add-Content -LiteralPath $log -Value ("ERROR: " + $message)
    exit 1
}
