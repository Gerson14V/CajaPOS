# CajaPOS

Punto de venta para negocios pequeños de Costa Rica (pulperías, minisúper, panaderías y similares).
Funciona **100 % sin internet** en una sola PC con Windows, incluso con 4 GB de RAM.

![Pantalla de ventas](docs/capturas/ventas.png)

## Qué hace

- **Ventas rápidas:** lector de código de barras, búsqueda por nombre, botones rápidos, cantidad con `3*`
  y cobro en efectivo, SINPE Móvil, tarjeta, crédito (fiado) o mixto. Toda la operación se hace con teclado
  (F1–F12, Enter, Esc).
- **Turnos de caja:** apertura con fondo, entradas y salidas, tiquetes en espera y corte con conteo de
  billetes y monedas.
- **Clientes y fiados:** saldo, abonos y préstamos, con historial por cliente.
- **Productos e inventario:** existencias con kardex, alertas de producto por agotarse y departamentos.
- **Reportes:** corte por turno o por día, ventas por periodo y por departamento.
- **Personalización:** asistente de primer arranque, logo del negocio y 8 temas de color en modo claro y
  oscuro.
- **Datos seguros:** respaldos automáticos (al iniciar y al cerrar cada turno) en la PC y en una USB, y
  CSV del turno para Excel. El catálogo se exporta e importa en CSV con vista previa de errores.

El tiquete es un comprobante interno: no es factura electrónica ni calcula impuestos.

## Decisiones técnicas

El sistema corre con PHP portable (`php -S`, **un solo hilo**) y la interfaz en una ventana de Edge en
modo aplicación. Eso define casi todo el diseño:

- **El catálogo vive en memoria del navegador.** Buscar o agregar un producto no llama al servidor; solo el
  cobro lo hace. Con un año de datos (3 000 productos, 58 000 ventas), ninguna petición de la pantalla de
  ventas pasa de ~31 ms.
- **Nada pesado dentro de una petición.** Respaldos, CSV del turno e importación de productos se lanzan
  como procesos `artisan` aparte (`ProcesoSegundoPlano`), y la pantalla consulta su estado.
- **SQLite resistente a cortes de luz:** `journal_mode=WAL` y `synchronous=FULL`. El cobro y los
  movimientos de caja usan claves de idempotencia: se reintentan solos sin registrar nada dos veces.
- **El carrito sobrevive a un cierre inesperado:** se guarda en `localStorage` y, al volver, se ofrece
  recuperarlo o descartarlo.
- **Lógica de negocio en servicios** (`backend/app/Services`), controladores delgados y pruebas de feature
  para cada funcionalidad.

## Capturas

| Abrir o continuar el turno | Cobro |
|---|---|
| ![Turno](docs/capturas/turno.png) | ![Cobro](docs/capturas/cobro.png) |
| **Corte de caja** | **Ajustes: tema de color** |
| ![Corte](docs/capturas/corte.png) | ![Ajustes](docs/capturas/ajustes.png) |

## Stack

| Parte | Tecnología |
|---|---|
| Backend | Laravel 13 (PHP 8.3) como API REST, Sanctum |
| Frontend | React 19, TypeScript, Vite, Bootstrap 5 con CSS propio, fuente empaquetada localmente |
| Base de datos | SQLite local |
| Instalador | Inno Setup 6, con PHP portable y lanzador VBS |

## Estructura

```
backend/    API Laravel: Services, Controllers/Api, migraciones y pruebas de feature
frontend/   Interfaz React (módulos de ventas, clientes, productos, corte, ajustes)
windows/    Lanzador, configuración de PHP e instalador (CajaPOS_Setup.iss)
scripts/    Preparación de la app de producción para empaquetar
```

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

Verificación: `php artisan test` en `backend/` y `npm run lint && npm run build` en `frontend/`.

## Instalador para Windows

```sh
./empaquetar_windows.sh   # necesita el ZIP de PHP 8.x para Windows (x64) en ~/Descargas
```

Genera un ZIP con la carpeta lista para compilar en Windows con Inno Setup 6 (`CajaPOS_Setup.iss`, Ctrl+F9).
La versión sale de ese archivo y debe tener su etiqueta git `vX.Y.Z`.

## Licencia

© 2026 Gerson14V. **Todos los derechos reservados.** El código se publica solo como portafolio: no se
concede permiso para usarlo, copiarlo, modificarlo ni distribuirlo.
