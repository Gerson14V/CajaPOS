#!/usr/bin/env bash
# Desarrollo: levanta el backend (puerto 8170) y el frontend (Vite) desde donde esté el repositorio
trap 'kill $(jobs -p) 2>/dev/null' INT TERM EXIT
PROY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

(cd "$PROY/backend" && exec php artisan serve --host=127.0.0.1 --port=8170) &
(cd "$PROY/frontend" && exec npm run dev) &

wait
