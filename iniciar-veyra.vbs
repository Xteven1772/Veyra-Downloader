Option Explicit
Dim shell, fso, root, wmi, processes, process, result, launcher, logPath
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
logPath = fso.BuildPath(root, "logs\desktop-launch.log")

' La instancia única se administra desde el núcleo nativo de Tauri.
' Si Veyra ya está abierta, el segundo proceso envía una señal para restaurar la ventana.

launcher = fso.BuildPath(root, "iniciar-tauri.bat")
If Not fso.FileExists(launcher) Then
  MsgBox "No se encontró iniciar-tauri.bat en la carpeta de Veyra.", vbCritical, "Veyra"
  WScript.Quit 1
End If

' La consola permanece oculta. La compilación y sus errores quedan registrados.
result = shell.Run("""" & launcher & """", 0, True)
If result <> 0 Then
  MsgBox "Veyra no pudo iniciarse." & vbCrLf & vbCrLf & _
         "Abre este archivo para ver el diagnóstico completo:" & vbCrLf & _
         logPath & vbCrLf & vbCrLf & _
         "También se guardan los detalles de Cargo en logs\cargo-build.stderr.log.", _
         vbExclamation, "Veyra · Inicio"
End If
WScript.Quit result
