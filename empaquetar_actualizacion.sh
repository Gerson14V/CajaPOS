#!/usr/bin/env bash
# Genera el paquete de ACTUALIZACIÓN de CajaPOS para una caja que ya tiene datos.
# El paquete NO contiene base de datos, .env ni storage/: el actualizador de
# Windows respalda, migra y verifica la base de datos existente.
#
# Resultado: solo el zip ~/Escritorio/"CajaPOS <versión> Actualizacion.zip"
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
NOMBRE="CajaPOS $VERSION Actualizacion"
ZIP="$HOME/Escritorio/$NOMBRE.zip"
TRABAJO="$(mktemp -d)"
trap 'rm -rf "$TRABAJO"' EXIT
DEST="$TRABAJO/$NOMBRE"

echo "==> 1. Ejecutando pruebas del backend..."
(cd "$PROY/backend" && php artisan test)

echo "==> 2. Preparando carpeta temporal $DEST..."
mkdir -p "$DEST/app"

echo "==> 3. Preparando app/ de producción..."
"$PROY/scripts/preparar_app.sh" "$DEST/app"

# Verificación: nada de datos de la caja dentro del paquete
if find "$DEST/app" \( -name 'database.sqlite*' -o -name '.env' \) | grep -q . || [ -d "$DEST/app/storage" ]; then
  echo "ERROR: el paquete contiene datos locales (.env, database.sqlite o storage/)." >&2
  exit 1
fi

echo "==> 4. Copiando actualizador, lanzador y configuración de PHP..."
cp -f "$PROY/windows/actualizacion/Actualizar_CajaPOS.bat" "$DEST/"
cp -f "$PROY/windows/actualizacion/actualizar_cajapos.ps1" "$DEST/"
cp -f "$PROY/windows/actualizacion/verificar_bd.php" "$DEST/"
cp -f "$PROY/windows/actualizacion/LEEME_ACTUALIZACION.txt" "$DEST/"
cp -f "$PROY/windows/Iniciar_CajaPOS.vbs" "$DEST/"
cp -f "$PROY/windows/Detener_CajaPOS.bat" "$DEST/"
cp -f "$PROY/windows/php-cajapos.ini" "$DEST/"
# Finales de línea de Windows (CRLF) para los scripts
sed -i 's/\r\?$/\r/' "$DEST"/*.bat "$DEST"/*.ps1 "$DEST"/*.vbs "$DEST"/*.ini "$DEST"/*.txt

echo "==> 5. Comprimiendo..."
rm -f "$ZIP"
(cd "$TRABAJO" && zip -qr "$ZIP" "$NOMBRE")

echo ""
echo "============================================================"
echo "LISTO: $ZIP"
echo "Copie el zip a la caja, descomprímalo y ejecute Actualizar_CajaPOS.bat"
echo "============================================================"
du -sh "$ZIP"
