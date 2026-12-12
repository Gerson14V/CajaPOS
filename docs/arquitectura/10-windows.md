# 10 · Windows: empaquetado, instalador, lanzador y actualizador

CajaPOS se desarrolla en Linux y se ejecuta en Windows 11. Fuentes: `empaquetar_windows.sh`,
`empaquetar_actualizacion.sh`, `scripts/preparar_app.sh`, `iniciar.sh` y la carpeta `windows/`.

> Los scripts de Windows no se pueden ejecutar desde Linux; lo descrito aquí sale de leer su código. Lo
> que depende del comportamiento real de Windows se indica como tal.

## Vista general

```mermaid
flowchart LR
    subgraph Linux["PC de desarrollo (Linux)"]
        A[empaquetar_windows.sh] --> P[scripts/preparar_app.sh]
        B[empaquetar_actualizacion.sh] --> P
        P --> F[npm run build]
        P --> C["composer install --no-dev"]
    end
    A --> Z1["CajaPOS X.Y.Z Instalador.zip<br/>CajaPOS_Setup.iss + CajaPOS_Windows/"]
    B --> Z2["CajaPOS X.Y.Z Actualizacion.zip"]
    Z1 -->|Inno Setup 6, Ctrl+F9| EXE[Instalar_CajaPOS_X.Y.Z.exe]
    EXE --> INS["C:\CajaPOS"]
    Z2 -->|Actualizar_CajaPOS.bat| INS
    INS --> L[Iniciar_CajaPOS.vbs]
    L --> S["supervisor + php -S 127.0.0.1:8170"]
    L --> N["Edge/Chrome --app"]
```

## Carpeta instalada (`C:\CajaPOS`)

```
C:\CajaPOS\
├── app\                         Laravel de producción + frontend compilado en public\
│   ├── .env                     generado al empaquetar (solo se copia si no existe)
│   ├── database\database.sqlite base de datos (solo se copia si no existe)
│   ├── storage\app\backups\     respaldos (los últimos 30)
│   └── VERSION_CAJAPOS.txt      versión, commit y fecha del paquete
├── php\                         PHP 8.x portable (Win32 x64) + php-cajapos.ini
├── Iniciar_CajaPOS.vbs          lanzador (acceso directo del Escritorio)
├── Detener_CajaPOS.bat
├── Instalar_Acceso_Directo.bat
├── cajapos.ico
│   — se crean al usar —
├── browser_profile\             perfil propio de Edge/Chrome
├── respaldos_actualizacion\     copias previas a migrar o actualizar
├── php_error.log(.old)
├── cajapos_supervisor.cmd, servidor_activo.flag, iniciando.lock, abriendo_ventana.lock
└── impresion_silenciosa.activar (si se activó en Configuración)
```

## Empaquetado (desde Linux)

### `scripts/preparar_app.sh <destino>`
Lo usan los dos empaquetadores.
1. `npm run build` del frontend.
2. `rsync` de `backend/` sin `.git`, `node_modules`, `tests`, `.env*`, `storage`, la base de datos, las
   cachés, `phpunit.xml`, `CLAUDE.md` ni `AGENTS.md`. **Nunca viajan datos de una caja dentro de un paquete.**
3. `composer install --no-dev --classmap-authoritative`: sin dependencias de desarrollo, y PHP no busca
   clases en disco (en Windows cada búsqueda de archivo es lenta).
4. Copia `frontend/dist` a `public/`, renombra `index.html` a `pos.html` y copia los íconos.
5. Escribe `VERSION_CAJAPOS.txt` con la versión de `CajaPOS_Setup.iss` y el commit.

### `empaquetar_windows.sh [php.zip]` → instalador
1. **Control de versión:** lee `#define MyAppVersion` de `windows/CajaPOS_Setup.iss` y exige que
   `backend/`, `frontend/` y `windows/` coincidan con la etiqueta git `vX.Y.Z` y no tengan cambios sin
   commit. Así un ZIP ya entregado nunca se sobrescribe con otro código.
2. Toma el ZIP de PHP para Windows (argumento, o el más reciente `php-8*-Win32-*-x64.zip` de `~/Descargas`)
   y verifica que traiga `php.exe`, OPcache, `pdo_sqlite`, `sqlite3`, `mbstring` y `openssl`.
3. Prepara `app/` y las carpetas de `storage`.
4. Genera el `.env` de producción: `APP_ENV=production`, `APP_DEBUG=false`, `LOG_CHANNEL=single`,
   `LOG_LEVEL=error`, SQLite, caché y sesión en archivos.
5. Crea la base inicial: `key:generate`, `migrate`, `db:seed` y `optimize:clear`. Las cachés se generan en
   Windows al primer arranque, porque guardan rutas absolutas.
6. Copia lanzadores, `php-cajapos.ini` y el ícono, y convierte `.bat`, `.vbs`, `.ini` e `.iss` a fin de
   línea CRLF.
7. Escribe `LEEME_INSTALADOR.txt` y comprime `~/Escritorio/CajaPOS X.Y.Z Instalador.zip`.

> `key:generate` corre una vez por empaquetado: **todas las cajas instaladas con el mismo ZIP comparten
> `APP_KEY`**. Es un límite conocido (ver [12](12-glosario-y-limites.md)).

### `empaquetar_actualizacion.sh` → actualizador
Mismo control de versión; además **corre `php artisan test`** antes de empaquetar. Prepara `app/`, verifica
que no haya `.env`, `database.sqlite*` ni `storage/` dentro del paquete, agrega los archivos de
`windows/actualizacion/`, el lanzador, `Detener` y `php-cajapos.ini`, y comprime
`~/Escritorio/CajaPOS X.Y.Z Actualizacion.zip`.

### `iniciar.sh` (solo desarrollo)
Levanta `php artisan serve` en `127.0.0.1:8170` y `npm run dev`, y los detiene juntos con Ctrl+C.

## Instalador (`windows/CajaPOS_Setup.iss`, Inno Setup 6)

- `AppId` fijo (Windows lo usa para reconocer actualizaciones), carpeta por defecto `C:\CajaPOS`
  (reutiliza la anterior), idioma español, ícono `cajapos.ico`, compresión `lzma2/ultra64` y
  `PrivilegesRequired=lowest` (no exige administrador).
- **Protección de datos:**
  - `database.sqlite` y `.env` llevan `onlyifdoesntexist uninsneveruninstall`: **instalar encima de una
    caja en uso nunca reemplaza sus datos**, y desinstalar no los borra.
  - Las carpetas de `storage` y `bootstrap\cache` se marcan `uninsneveruninstall`.
  - El resto del código se copia excluyendo `browser_profile`, logs, la base de datos, `.env`, `storage` y
    las cachés.
- `[InstallDelete]` borra las cachés de Laravel y `cajapos_ruta.txt`: el lanzador las regenera, con
  respaldo previo y migraciones.
- `[Code] PrepareToInstall` ejecuta `Detener_CajaPOS.bat` antes de copiar, porque PHP mantiene abiertos los
  archivos.
- Accesos directos (menú Inicio y, opcionalmente, Escritorio) a `wscript.exe Iniciar_CajaPOS.vbs`, más
  "Detener CajaPOS" y "Desinstalar". Al desinstalar se detiene el servidor y se borran el perfil del
  navegador, los logs y los archivos de control, **no los datos**.
- Límite conocido: al reinstalar encima no se borran los bundles viejos de `app\public\assets\` (el
  actualizador sí los reemplaza con `/MIR`).

## Lanzador (`windows/Iniciar_CajaPOS.vbs`)

```mermaid
flowchart TD
    A[Doble clic en CajaPOS] --> B{¿El servidor ya responde?<br/>GET /api/sistema/publico}
    B -- sí --> V
    B -- no --> C{¿Candado iniciando.lock?}
    C -- otro lanzador lo tiene --> W[Espera hasta 30 s a que responda y sale]
    C -- lo toma --> D{¿Hay php.exe en 127.0.0.1:8170?}
    D -- sí --> E["Le da hasta ~35 s, y si sigue sin responder lo mata"]
    D -- no --> F
    E --> F[IniciarServidor]
    F --> F1[Rota php_error.log si pasa de 2 MB]
    F1 --> F2{¿Faltan cachés o se movió la carpeta?}
    F2 -- sí --> F3[Copia database.sqlite -wal -shm a respaldos_actualizacion<br/>migrate · optimize:clear · optimize]
    F2 -- no --> F4["cajapos:respaldo inicio (en segundo plano)"]
    F3 --> G
    F4 --> G[Crea servidor_activo.flag y el supervisor]
    G --> H[Espera hasta 15 s a que responda]
    H --> V{¿Ventana ya abierta?<br/>candado abriendo_ventana.lock}
    V -- sí --> T[La trae al frente]
    V -- no --> N["msedge/chrome --app=http://127.0.0.1:8170<br/>--user-data-dir=browser_profile"]
```

- **Un solo servidor:** busca los `php.exe` cuya línea de comandos contiene `127.0.0.1:8170` (WMI) y usa el
  candado `iniciando.lock` contra el doble clic (un candado con más de 90 s se da por abandonado).
- **Respaldo al iniciar:** en un arranque normal lanza `cajapos:respaldo inicio`. Si hay que regenerar
  cachés (instalación nueva, actualización o carpeta movida), antes de migrar copia los archivos de la base
  a `respaldos_actualizacion\antes_de_iniciar_<fecha>.sqlite`, sin usar artisan porque las cachés pueden
  tener rutas viejas. `cajapos_ruta.txt` recuerda la carpeta y solo se escribe si migrar y optimizar
  salieron bien.
- **Supervisor** (`cajapos_supervisor.cmd`, generado por el lanzador): un bucle que corre
  `php -S 127.0.0.1:8170 -t app\public app\server.php`. Si PHP termina y `servidor_activo.flag` sigue
  existiendo, lo reinicia al segundo y lo anota en `php_error.log`. Después de 5 fallos se detiene.
  Límite conocido: el contador `FALLOS` no se reinicia, así que cuenta caídas totales y no consecutivas.
- **Navegador:** busca Edge (dos rutas) y luego Chrome; abre `--app=http://127.0.0.1:8170` maximizado,
  con un **perfil propio** (`browser_profile`) y opciones de bajo consumo: sin GPU, sin extensiones, sin
  sincronización ni procesos de fondo, caché de disco de 32 MB, montón de JavaScript de 256 MB y funciones
  de Edge apagadas (barra lateral, compras, traductor…). Si existe `impresion_silenciosa.activar` agrega
  `--kiosk-printing`, y los tiquetes salen sin diálogo hacia la impresora predeterminada.
- **Una sola ventana:** el candado `abriendo_ventana.lock` y `AppActivate("CajaPOS - Punto de venta")`
  traen al frente la ventana existente en lugar de abrir otra. Dos ventanas con el mismo usuario se
  cerrarían la sesión una a la otra, porque cada ingreso revoca los tokens anteriores.
- Si no hay navegador conocido, abre la URL con el navegador predeterminado.

**Puerto:** `127.0.0.1:8170`, solo la interfaz local; ningún otro equipo de la red puede conectarse.

## `windows/php-cajapos.ini`

Extensiones: `pdo_sqlite`, `sqlite3`, `mbstring`, `openssl`, `fileinfo`, `gd`, `curl` y `zip`. Zona
`America/Costa_Rica`, `memory_limit = 128M`, `max_execution_time = 120`, subidas de hasta 16 MB, errores al
log y no a pantalla, y caché de rutas reales grande. **OPcache** activo con 48 MB,
`validate_timestamps = 0` (el código no cambia entre actualizaciones) y JIT apagado. Los comandos cortos de
artisan lo apagan con `-d opcache.enable_cli=0`.

## Detener (`windows/Detener_CajaPOS.bat`)

Borra `servidor_activo.flag` (así el supervisor no reinicia PHP) y cierra con PowerShell solo el servidor de
esta instalación: el `php.exe` de su carpeta `php\` (ruta completa) que corre con `-S`, sea del puerto viejo
8000 o del 8170. Nunca cierra otros PHP del equipo (PanPOS) ni los respaldos en segundo plano; si PowerShell
falla, avisa en vez de cerrar todo. El instalador y el actualizador usan el mismo criterio.

**Puerto:** 8170, propio de CajaPOS (PanPOS usa el 8000). El lanzador solo abre la ventana si
`/api/sistema/publico` responde `"app": "CajaPOS"`; si el puerto lo usa otro programa, lo avisa.

## Acceso directo (`windows/Instalar_Acceso_Directo.bat`)

Para usar la carpeta sin Inno Setup: crea `CajaPOS.lnk` en el Escritorio apuntando a
`wscript.exe Iniciar_CajaPOS.vbs`, con el ícono de CajaPOS, y refresca la caché de íconos (`ie4uinit -show`).

## Actualizador (`windows/actualizacion/`)

`Actualizar_CajaPOS.bat` ejecuta `actualizar_cajapos.ps1` con `ExecutionPolicy Bypass` solo para ese
proceso. El script:

- Busca la instalación en `C:\CajaPOS` o la pide. Si no puede escribir, se vuelve a abrir como
  administrador. Detecta si se ejecutó desde dentro del ZIP sin extraer.
- Muestra la versión actual y la nueva (`VERSION_CAJAPOS.txt`) y pide escribir **SI**.

| Paso | Qué hace |
|---|---|
| 1/7 | Detiene el supervisor, el PHP del puerto 8170 y solo la ventana con el perfil `browser_profile`. |
| 2/7 | `verificar_bd.php`: `PRAGMA quick_check` y conteo de registros de 11 tablas (solo lectura). |
| 3/7 | Respalda `app\` completa (sin `storage\framework`), lanzador, `Detener` y `php-cajapos.ini` en `respaldos_actualizacion\<fecha>\`, y comprueba que la base copiada tenga el mismo tamaño. |
| 4/7 | Copia el código nuevo con `robocopy` **sin** `.env`, `database.sqlite*` ni `storage`; `vendor` y `public\assets` se reemplazan con `/MIR`; borra cachés. |
| 5/7 | `artisan migrate --force`. |
| 6/7 | `optimize:clear` + `optimize`, escribe `cajapos_ruta.txt`, actualiza lanzador, `Detener` e `.ini`, quita la marca de "descargado de internet" (`Unblock-File`) y confirma que OPcache carga. |
| 7/7 | Vuelve a verificar: si **cualquier tabla tiene menos registros que antes**, falla. |

Si algo falla después de respaldar, **restaura `app\` con `/MIR`** desde el respaldo y lo informa. El
registro queda en `respaldos_actualizacion\actualizacion_<fecha>.log`. PHP se ejecuta desde la carpeta
`php\` porque el `.ini` usa rutas relativas para las extensiones. Al terminar abre CajaPOS.

`verificar_bd.php` imprime una línea `CAJAPOS_JSON=…` que el script busca entre cualquier aviso de PHP, y
sale con 0 solo si la integridad es `ok`. `LEEME_ACTUALIZACION.txt` explica los pasos al usuario y lista las
novedades.

Límite conocido: el paso 1 no espera a procesos `artisan` de fondo (respaldo o CSV) que pudieran seguir
corriendo si se acaba de cerrar un turno.

## Protección de datos, en resumen

| Situación | Qué protege los datos |
|---|---|
| Instalar encima de una caja en uso | `onlyifdoesntexist` en la base y el `.env`. |
| Desinstalar | `uninsneveruninstall` en la base, el `.env` y `storage`. |
| Primer arranque tras instalar o actualizar | Copia de la base a `respaldos_actualizacion` antes de migrar. |
| Actualizar | Respaldo completo, verificación de integridad y conteos, y restauración automática. |
| Uso diario | Respaldos al iniciar, una vez al día, al cerrar cada turno y manuales (ver [09](09-confiabilidad.md)). |
| Paquetes | `preparar_app.sh` y la verificación de `empaquetar_actualizacion.sh` impiden que viajen datos de una caja. |
