# CajaPOS

Punto de venta para negocios pequeños de Costa Rica: pulperías, minisúper, panaderías y similares.
Funciona **100 % sin internet** en una sola PC con Windows, incluso con 4 GB de RAM, y se instala con un
instalador normal de Windows.

![Pantalla de ventas](docs/capturas/ventas.png)

## Qué hace

- **Ventas rápidas:** lector de código de barras, búsqueda por nombre, botones rápidos, cantidad con `3*`
  y cobro en efectivo, SINPE Móvil, tarjeta, crédito (fiado) o mixto. Toda la operación se hace con teclado
  (F1–F12, Enter, Esc).
- **Turnos de caja:** apertura con fondo, entradas y salidas, tiquetes en espera y corte con conteo de
  billetes y monedas.
- **Clientes y fiados:** saldo, abonos y préstamos, con estado de cuenta por cliente.
- **Productos e inventario:** existencias con kardex, alertas de producto por agotarse y departamentos.
- **Reportes:** corte por turno o por día, ventas por periodo, por departamento y por proveedor.
- **Personalización:** asistente de primer arranque, logo del negocio y 8 temas de color en modo claro y
  oscuro.
- **Datos seguros:** respaldos automáticos en la PC y en una USB y un Excel diario con las ventas y el arqueo de caja de cada día.
- **Migrar desde otro sistema:** importa el catálogo desde el CSV de cualquier punto de venta o de Excel
  (detecta el formato, se eligen las columnas y hay vista previa con errores) y lo exporta en CSV.

El tiquete es un comprobante interno: no es factura electrónica ni calcula impuestos.

## Capturas

<!-- Capturas en docs/capturas/ -->

| Abrir o continuar el turno | Cobro |
|---|---|
| ![Turno](docs/capturas/turno.png) | ![Cobro](docs/capturas/cobro.png) |
| **Corte de caja** | **Ajustes: tema de color** |
| ![Corte](docs/capturas/corte.png) | ![Ajustes](docs/capturas/ajustes.png) |

## Stack y arquitectura

| Parte | Tecnología |
|---|---|
| Backend | Laravel 13 (PHP 8.3) como API REST, autenticación con Sanctum |
| Frontend | React 19, TypeScript, Vite, Bootstrap 5 con CSS propio, fuente empaquetada localmente |
| Base de datos | SQLite en un archivo local |
| Ejecución | PHP portable con `php -S 127.0.0.1:8170` y la interfaz en Edge en modo `--app` |
| Instalador | Inno Setup 6, con lanzador VBS que respalda, migra y supervisa el servidor |

```
Edge --app  ──HTTP local──▶  php -S (Laravel API)  ──▶  SQLite (database.sqlite)
  React                          │
  catálogo en memoria            └──▶ procesos artisan aparte: respaldos, CSV
```

```
backend/    API Laravel: Services (lógica), Controllers/Api (delgados), migraciones y pruebas de feature
frontend/   Interfaz React: ventas, clientes, productos, proveedores, corte y ajustes
windows/    Lanzador, configuración de PHP, actualizador e instalador (CajaPOS_Setup.iss)
scripts/    Preparación de la app de producción para empaquetar
docs/       Arquitectura, pruebas funcionales, informes de revisión y verificación, capturas
```

## Decisiones técnicas

- **Sin internet.** Muchos negocios no tienen conexión estable. No hay CDN, fuentes remotas, APIs externas
  ni telemetría: todo va dentro del instalador.
- **Hardware modesto.** La meta es una PC con Windows 11 y 4 GB de RAM. Por eso PHP portable en lugar de
  un servidor web completo, sin dependencias pesadas, y OPcache apagado en los procesos de fondo.
- **Una sola caja.** Una PC por negocio, sin red ni sincronización. Simplifica la base de datos y elimina
  conflictos entre terminales.
- **Servidor de un solo hilo.** `php -S` atiende una petición a la vez, así que:
  - el catálogo vive en memoria del navegador: buscar o agregar un producto no llama al servidor, solo el
    cobro lo hace;
  - nada pesado corre dentro de una petición: respaldos, Excel diario e importación de productos se
    lanzan como procesos `artisan` aparte y la pantalla consulta su estado.
- **SQLite resistente a cortes de luz:** `journal_mode=WAL` (lecturas sin bloquear la escritura) y
  `synchronous=FULL` (lo cobrado queda en disco aunque se vaya la luz). El cobro y los movimientos de caja
  usan claves de idempotencia: se reintentan sin registrar nada dos veces.
- **Respaldos automáticos:** copia completa de la base al iniciar el sistema (antes de migrar), al cerrar
  cada turno y con un botón manual. Se guardan en la PC y en la USB si está conectada, y se conservan los
  últimos 30.
- **El carrito sobrevive a un cierre inesperado:** se guarda en `localStorage` y al volver se ofrece
  recuperarlo.
- **Cantidades enteras y sin impuestos:** a propósito, para mantener el sistema simple para negocios
  pequeños.

## Desarrollo

```sh
# Backend
cd backend
composer install
cp .env.example .env && php artisan key:generate
touch database/database.sqlite && php artisan migrate --seed
php artisan serve

# Frontend (en otra terminal)
cd frontend
npm install
npm run dev
```

La primera vez se entra con el usuario `admin` y la contraseña temporal `admin123`. El asistente pide
cambiarla junto con el nombre del negocio, el logo, el tema y el ancho del papel.

Verificación: `php artisan test` en `backend/` y `npm run lint && npm run build` en `frontend/`. Las pruebas
punta a punta (Playwright, contra el backend real con una base de prueba) se corren con `npm run e2e` en
`frontend/`; ver [docs/arquitectura/11-pruebas.md](docs/arquitectura/11-pruebas.md).

## Instalador para Windows

```sh
./empaquetar_windows.sh   # necesita el ZIP de PHP 8.x para Windows (x64) en ~/Descargas
```

Genera un ZIP con la carpeta lista para compilar en Windows con Inno Setup 6 (`CajaPOS_Setup.iss`, Ctrl+F9).
La versión sale de ese archivo y debe tener su etiqueta git `vX.Y.Z`.

## Licencia

© 2026 Gerson14V. **Todos los derechos reservados. Código publicado solo como portafolio.**
No se concede permiso para usarlo, copiarlo, modificarlo ni distribuirlo.
