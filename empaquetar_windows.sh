#!/usr/bin/env bash
# Genera el INSTALADOR de CajaPOS para Windows: carpeta lista para compilar
# con Inno Setup (CajaPOS_Setup.iss + CajaPOS_Windows/ con PHP incluido).
# La base de datos incluida es nueva (usuario admin inicial), pero el
# instalador NUNCA reemplaza una base de datos existente.
# Para actualizar una caja con datos también sirve ./empaquetar_actualizacion.sh
#
# Uso: ./empaquetar_windows.sh [ruta/a/php-8.x-Win32-vs17-x64.zip]
# Resultado: solo el zip ~/Escritorio/"CajaPOS <versión> Instalador.zip"
# (la versión sale de windows/CajaPOS_Setup.iss y debe tener su etiqueta git vX.Y.Z).
set -euo pipefail

PROY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VERSION="$(sed -n 's/^#define MyAppVersion "\([^"]*\)".*/\1/p' "$PROY/windows/CajaPOS_Setup.iss")"
# Evita sobrescribir el zip de una versión ya entregada con otro código
if ! git -C "$PROY" diff --quiet "v$VERSION" -- backend frontend windows 2>/dev/null \
   || [ -n "$(git -C "$PROY" status --porcelain -- backend frontend windows)" ]; then
  echo "ERROR: backend/, frontend/ o windows/ no coinciden con la etiqueta v$VERSION." >&2
  echo "       Suba la versión en windows/CajaPOS_Setup.iss, haga commit y 'git tag -a v$VERSION'." >&2
  exit 1
fi
command -v zip >/dev/null || { echo "ERROR: falta el programa zip." >&2; exit 1; }
NOMBRE="CajaPOS $VERSION Instalador"
ZIP="$HOME/Escritorio/$NOMBRE.zip"
TRABAJO="$(mktemp -d)"
trap 'rm -rf "$TRABAJO"' EXIT
SALIDA="$TRABAJO/$NOMBRE"
DEST="$SALIDA/CajaPOS_Windows"

# PHP portable para Windows (x64 Thread Safe): argumento o el más reciente en Descargas
PHP_ZIP="${1:-$(ls -t "$HOME"/Descargas/php-8*-Win32-*-x64.zip 2>/dev/null | head -1 || true)}"
if [ -z "$PHP_ZIP" ] || [ ! -f "$PHP_ZIP" ]; then
  echo "ERROR: falta el ZIP de PHP para Windows (php-8.x-Win32-vs17-x64.zip de windows.php.net)." >&2
  echo "       Descárguelo en ~/Descargas o páselo como argumento." >&2
  exit 1
fi
for requerido in php.exe ext/php_opcache.dll ext/php_pdo_sqlite.dll ext/php_sqlite3.dll ext/php_mbstring.dll ext/php_openssl.dll; do
  unzip -l "$PHP_ZIP" "$requerido" >/dev/null || { echo "ERROR: $PHP_ZIP no contiene $requerido" >&2; exit 1; }
done

echo "==> 1. Preparando carpeta temporal $SALIDA..."
mkdir -p "$DEST/app" "$DEST/php"
echo "    PHP: $(basename "$PHP_ZIP")"
unzip -q "$PHP_ZIP" -d "$DEST/php"

echo "==> 2. Preparando app/ de producción..."
"$PROY/scripts/preparar_app.sh" "$DEST/app"

mkdir -p \
  "$DEST/app/storage/app/backups" \
  "$DEST/app/storage/logs" \
  "$DEST/app/storage/framework/cache/data" \
  "$DEST/app/storage/framework/sessions" \
  "$DEST/app/storage/framework/views" \
  "$DEST/app/bootstrap/cache"

echo "==> 3. Configurando .env de producción portable para Windows..."
cat << 'EOF' > "$DEST/app/.env"
APP_NAME="CajaPOS"
APP_ENV=production
APP_KEY=
APP_DEBUG=false
APP_URL=http://127.0.0.1:8170

APP_LOCALE=es
APP_FALLBACK_LOCALE=es

LOG_CHANNEL=single
LOG_LEVEL=error

DB_CONNECTION=sqlite
DB_DATABASE=database/database.sqlite

SESSION_DRIVER=file
CACHE_STORE=file
QUEUE_CONNECTION=sync
EOF

echo "==> 4. Creando base de datos inicial..."
touch "$DEST/app/database/database.sqlite"
(
  cd "$DEST/app"
  php artisan key:generate --force
  php artisan migrate --force
  php artisan db:seed --force
  # Las cachés se generan en Windows al primer arranque (contienen rutas absolutas)
  php artisan optimize:clear
)
rm -f "$DEST"/app/bootstrap/cache/*.php

echo "==> 5. Copiando lanzadores, configuración de PHP e íconos..."
cp -f "$PROY/windows/php-cajapos.ini" "$DEST/php/php-cajapos.ini"
cp -f "$PROY/windows/Iniciar_CajaPOS.vbs" "$DEST/Iniciar_CajaPOS.vbs"
cp -f "$PROY/windows/Detener_CajaPOS.bat" "$DEST/Detener_CajaPOS.bat"
cp -f "$PROY/windows/Instalar_Acceso_Directo.bat" "$DEST/Instalar_Acceso_Directo.bat"
cp -f "$PROY/assets/cajapos.ico" "$DEST/cajapos.ico"
# Los .bat necesitan finales de línea de Windows (CRLF)
sed -i 's/\r\?$/\r/' "$DEST"/*.bat "$DEST/php/php-cajapos.ini" "$DEST/Iniciar_CajaPOS.vbs"

echo "==> 6. Copiando script del instalador e instrucciones..."
cp -f "$PROY/windows/CajaPOS_Setup.iss" "$SALIDA/CajaPOS_Setup.iss"
sed -i 's/\r\?$/\r/' "$SALIDA/CajaPOS_Setup.iss"
cat << EOF | sed 's/$/\r/' > "$SALIDA/LEEME_INSTALADOR.txt"
CAJAPOS - INSTALADOR PARA WINDOWS (CajaPOS $VERSION)
==========================================

COMPILAR EL .EXE (una sola vez, en cualquier PC con Windows)
1. Instale Inno Setup 6 (gratuito): https://jrsoftware.org/isdl.php
2. Abra CajaPOS_Setup.iss con Inno Setup y presione Ctrl+F9 (Compilar).
3. Se crea Instalar_CajaPOS_$VERSION.exe en esta misma carpeta.

INSTALAR
- Ejecute Instalar_CajaPOS_$VERSION.exe y siga los pasos (carpeta C:\CajaPOS).
- Usuario inicial: admin / admin123. Al primer ingreso el asistente pide el
  nombre del negocio y obliga a cambiar esa contrasena.

SEGURIDAD DE LOS DATOS
- Si se instala encima de una caja que ya tiene datos, la base de datos,
  el .env y los respaldos NO se reemplazan. Al primer arranque CajaPOS
  respalda la base de datos en C:\CajaPOS\respaldos_actualizacion\ y
  aplica las actualizaciones pendientes.
- Desinstalar CajaPOS no borra la base de datos ni los respaldos.

SIN INNO SETUP
La carpeta CajaPOS_Windows funciona sola: copiela a C:\CajaPOS y ejecute
Instalar_Acceso_Directo.bat para crear el icono del Escritorio.
EOF

echo "==> 7. Comprimiendo..."
rm -f "$ZIP"
(cd "$TRABAJO" && zip -qr "$ZIP" "$NOMBRE")

echo ""
echo "============================================================"
echo "LISTO: $ZIP"
echo "       Descomprímalo en Windows y abra CajaPOS_Setup.iss con Inno Setup 6 (Ctrl+F9)."
echo "============================================================"
du -sh "$ZIP"
