# Veyra 4.3.2

## Correcciones
- Evita que Windows PowerShell 5.1 trate el texto normal de stderr de Cargo como un error terminante durante la compilación.
- Captura stdout y stderr de Cargo por separado y conserva el diagnóstico completo.
- Verifica el código de salida real de Cargo antes de intentar abrir Veyra.
- El mensaje de error del lanzador ahora señala los archivos de registro pertinentes.
- El lanzador mantiene la compilación incremental y omite Cargo cuando no han cambiado los archivos nativos.

## Archivos
- `iniciar-tauri.ps1`
- `iniciar-tauri.bat`
- `iniciar-veyra.vbs`
- `LEEME-4.3.2.txt`
- `CHANGELOG-4.3.2.md`
