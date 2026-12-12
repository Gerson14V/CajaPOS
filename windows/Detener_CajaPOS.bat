@echo off
rem Detiene el supervisor y el servidor PHP de ESTA instalacion de CajaPOS: solo el php.exe de su
rem carpeta php\ que corre como servidor (-S), sea del puerto viejo 8000 o del 8170. Nunca cierra
rem otros programas PHP (por ejemplo PanPOS) ni los respaldos que esten copiandose en segundo plano.
set "DIR=%~dp0"
if exist "%DIR%servidor_activo.flag" del /F /Q "%DIR%servidor_activo.flag" >nul 2>&1
set "CAJAPOS_PHP=%DIR%php\php.exe"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$php = [IO.Path]::GetFullPath($env:CAJAPOS_PHP); Get-CimInstance Win32_Process -Filter \"Name='php.exe'\" -ErrorAction Stop | Where-Object { $_.ExecutablePath -and ([IO.Path]::GetFullPath($_.ExecutablePath) -ieq $php) -and $_.CommandLine -like '* -S *' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
if errorlevel 1 (
  echo No se pudo detener el servidor de CajaPOS. Cierre CajaPOS y vuelva a intentar.
  timeout /t 5 >nul
  exit /b 1
)
echo Servidor CajaPOS detenido.
timeout /t 2 >nul
