Option Explicit
Dim fso, shell, root, batchPath, logPath, command, result
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
batchPath = fso.BuildPath(root, "iniciar-tauri.bat")
logPath = fso.BuildPath(root, "logs\desktop-launch.log")
command = "cmd.exe /c """ & batchPath & """"
result = shell.Run(command, 0, True)
If result <> 0 Then
  MsgBox "Veyra no pudo iniciarse. No se abrió ninguna consola. Revisa logs\desktop-launch.log para ver el detalle." & vbCrLf & vbCrLf & "Código: " & result, 48, "Veyra · Inicio"
  If fso.FileExists(logPath) Then shell.Run "notepad.exe " & Chr(34) & logPath & Chr(34), 1, False
End If
