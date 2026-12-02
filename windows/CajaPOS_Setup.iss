; =====================================================================
;  Instalador de CajaPOS (Inno Setup 6)
;
;  Compilar en Windows: abrir este archivo con Inno Setup y presionar
;  Ctrl+F9 (o ejecutar: ISCC.exe CajaPOS_Setup.iss). La carpeta
;  "CajaPOS_Windows" debe estar junto a este archivo.
;
;  PROTECCION DE DATOS
;  - La base de datos y el .env se copian SOLO si no existen: instalar
;    encima de una caja en uso nunca reemplaza las ventas reales.
;  - Desinstalar NUNCA borra la base de datos, storage\ (respaldos) ni
;    respaldos_actualizacion\.
;  - Al reinstalar/actualizar se borran las caches de Laravel; el primer
;    arranque respalda la base de datos y aplica migraciones pendientes.
; =====================================================================

#define MyAppName "CajaPOS - Panaderia Don Paco"
#define MyAppShortName "CajaPOS"
#define MyAppVersion "1.1.7"
#define MyAppPublisher "Panaderia Don Paco"
#define SourceFolder "CajaPOS_Windows"

[Setup]
; Mismo AppId que la version 1.0.0: Windows lo reconoce como actualizacion
AppId={{8E4C9B12-4F3A-4D7E-9A1B-6C2E8F0D3B51}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppShortName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName=C:\CajaPOS
DisableDirPage=no
UsePreviousAppDir=yes
DefaultGroupName={#MyAppShortName}
AllowNoIcons=yes
OutputDir=.
OutputBaseFilename=Instalar_CajaPOS_{#MyAppVersion}
SetupIconFile={#SourceFolder}\cajapos.ico
UninstallDisplayIcon={app}\cajapos.ico
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Dirs]
; Datos de la caja: nunca se eliminan al desinstalar
Name: "{app}\app\storage\app\backups"; Flags: uninsneveruninstall
Name: "{app}\app\storage\logs"; Flags: uninsneveruninstall
Name: "{app}\app\storage\framework\cache\data"; Flags: uninsneveruninstall
Name: "{app}\app\storage\framework\sessions"; Flags: uninsneveruninstall
Name: "{app}\app\storage\framework\views"; Flags: uninsneveruninstall
Name: "{app}\app\bootstrap\cache"; Flags: uninsneveruninstall

[InstallDelete]
; Caches de la version anterior: el lanzador las regenera (con respaldo y migraciones)
Type: files; Name: "{app}\app\bootstrap\cache\*.php"
Type: files; Name: "{app}\app\bootstrap\cache\cajapos_ruta.txt"

[Files]
; Codigo, PHP y lanzadores (sin datos de la caja)
Source: "{#SourceFolder}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "browser_profile\*,php_error.log*,\app\database\database.sqlite*,\app\.env,\app\storage\*,\app\bootstrap\cache\*.php"
; Base de datos inicial y configuracion: SOLO en instalaciones nuevas
Source: "{#SourceFolder}\app\database\database.sqlite"; DestDir: "{app}\app\database"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "{#SourceFolder}\app\.env"; DestDir: "{app}\app"; Flags: onlyifdoesntexist uninsneveruninstall

[Icons]
Name: "{group}\{#MyAppShortName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\Iniciar_CajaPOS.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\cajapos.ico"
Name: "{group}\Detener {#MyAppShortName}"; Filename: "{app}\Detener_CajaPOS.bat"; WorkingDir: "{app}"
Name: "{group}\Desinstalar {#MyAppShortName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppShortName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\Iniciar_CajaPOS.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\cajapos.ico"; Tasks: desktopicon

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\Iniciar_CajaPOS.vbs"""; WorkingDir: "{app}"; Description: "Iniciar CajaPOS ahora"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; Detiene solo el servidor de CajaPOS (puerto 8000)
Filename: "{app}\Detener_CajaPOS.bat"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "DetenerCajaPOS"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\browser_profile"
Type: files; Name: "{app}\php_error.log"
Type: files; Name: "{app}\php_error.log.old"
Type: files; Name: "{app}\iniciando.lock"
Type: files; Name: "{app}\abriendo_ventana.lock"
Type: files; Name: "{app}\servidor_activo.flag"
Type: files; Name: "{app}\cajapos_supervisor.cmd"

[Code]
// Si CajaPOS ya esta instalado y abierto, se detiene su servidor antes de copiar
// archivos (PHP mantiene abiertos los archivos del codigo y de la base de datos).
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Detener: String;
  Codigo: Integer;
begin
  Result := '';
  Detener := ExpandConstant('{app}\Detener_CajaPOS.bat');
  if FileExists(Detener) then
    Exec(Detener, '', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Codigo);
end;
