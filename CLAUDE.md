# CajaPOS

Punto de venta (POS) genérico para negocios pequeños de Costa Rica: pulperías, panaderías y similares.
Funciona 100 % sin internet en una sola PC con Windows. Nació como copia de un sistema anterior
(PanPOS, hecho para una panadería específica) y ahora es un producto independiente y genérico.

> Este archivo es la fuente de verdad del proyecto. Si una tarea contradice algo de aquí, pregunta antes.

## Stack

- **Backend:** Laravel 13 (PHP 8.3) como API REST en `backend/` · Sanctum para autenticación.
- **Frontend:** React 19 + TypeScript + Vite + Bootstrap 5 + Bootstrap Icons en `frontend/`.
- **Base de datos:** SQLite local (`backend/database/database.sqlite`).
- **Ejecución en el cliente:** PHP portable con `php -S 127.0.0.1:8000` (un solo hilo) y la interfaz en
  una ventana de Edge/Chrome en modo `--app`. Lanzador VBS en `windows/`.
- **Instalador:** Inno Setup 6 (`windows/CajaPOS_Setup.iss`), armado con `empaquetar_windows.sh`.

## Comandos

```sh
# Backend
cd backend && composer install && php artisan migrate && php artisan test
php artisan serve            # desarrollo

# Frontend
cd frontend && npm install && npm run dev    # desarrollo
npm run build && npm run lint

# Instalador para Windows (desde Linux)
./empaquetar_windows.sh
```

Antes de dar una tarea por terminada: `php artisan test`, `npm run lint` y `npm run build` sin errores.

## Restricciones (no negociables)

1. **Sin internet.** Nada de CDNs, fuentes remotas, APIs externas ni telemetría. Todo recurso va empaquetado.
2. **Hardware modesto.** Windows 11, desde 4 GB de RAM. No agregar dependencias pesadas sin preguntar.
3. **Velocidad de respuesta máxima.** Un botón de caja debe responder al instante:
   - El catálogo vive en memoria en el frontend (`PosContext`); buscar o agregar productos no llama al servidor.
   - `php -S` atiende **una petición a la vez**. Ninguna tarea pesada (respaldos, CSV) puede correr dentro
     de una petición: se lanzan como proceso `artisan` aparte, en segundo plano.
4. **Una sola caja por negocio.** No diseñar para red ni múltiples terminales.
5. **Genérico.** Nada en el código puede referirse a un negocio o rubro en particular (panadería, Don Paco,
   etc.). Todo lo propio de cada negocio sale de la configuración.
6. **Fuera de alcance:** IVA o cualquier impuesto, facturación electrónica de Hacienda, cantidades decimales
   o venta por peso, múltiples cajas, sincronización en la nube. No agregarlos.

## Reglas de negocio

- **Cantidades y existencias son enteras.** Si un negocio vende "1,5 kg de arroz", lo registra como un producto.
- **El tiquete es un comprobante interno**, no fiscal. Debe decir "Comprobante interno - no válido como factura".
- **Roles:** solo `admin` y `cajero`.
- **Arranque vacío:** sin productos, clientes ni datos de ejemplo. Solo existe:
  - el departamento **"General"** (para poder vender de inmediato);
  - el usuario `admin` con contraseña temporal, que el asistente obliga a cambiar.
- **Asistente de primer arranque** (se muestra mientras no esté completado): nombre del negocio, logo, tema,
  ancho de papel (58/80 mm) y nueva contraseña de admin.
- **Personalización desde Configuración:**
  - 8 temas de color predefinidos (sin selector libre). Por defecto: **azul neutro**.
  - Logo del negocio subido por el usuario: se muestra en la barra superior y pantallas, **nunca en el tiquete**.
  - El ícono de accesos directos e instalador es siempre el logo genérico de CajaPOS (`assets/cajapos.ico`).
- **Botones rápidos:** se llaman "Botones rápidos" (texto genérico).

## Identidad visual propia

CajaPOS **no debe verse igual a PanPOS**. Se hace una reestructuración visual completa (no solo cambiar
colores): un usuario de PanPOS no debería reconocer las pantallas a simple vista.

- Rediseñar distribución y jerarquía de **todas** las pantallas: barra de navegación, pantalla de ventas,
  login/turno, clientes, productos, proveedores, corte y reportes, configuración, modales y avisos.
- Cambiar estilo de componentes: botones, tarjetas, tablas, formularios, espaciados, bordes, sombras,
  tipografía (fuente empaquetada localmente) e íconos donde aporte.
- **Se conserva el flujo de trabajo:** mismas funciones, atajos de teclado (F1–F12, Enter, Esc) y cantidad de
  pasos para cobrar. El rediseño nunca puede volver más lenta la operación de caja.
- Se mantiene legible y usable en pantallas de 1366×768 y con los 8 temas en modo claro y oscuro.
- Sin librerías de UI pesadas nuevas ni animaciones costosas (hardware modesto); preferir CSS propio sobre Bootstrap.
- Antes de rediseñar una pantalla, proponer el diseño (descripción o boceto) y esperar aprobación.

## Datos y respaldos

- SQLite en modo seguro: `PRAGMA journal_mode=WAL` y `PRAGMA synchronous=FULL`.
- El carrito en proceso se guarda en `localStorage` (con debounce de ~500 ms) y se ofrece recuperarlo al
  volver a abrir; se borra al cobrar o cancelar la venta.
- **Respaldos** (copia completa de `database.sqlite`, nombre con fecha y hora):
  - automático al **cerrar cada turno** (proceso en segundo plano);
  - automático **al iniciar** el sistema, antes de migraciones (lo hace el lanzador);
  - **botón manual** en Configuración;
  - destino: carpeta local y, si está configurada y conectada, la USB;
  - se conservan los **últimos 30**; los más viejos se borran.
- **CSV del reporte de turno:** se genera **automáticamente al cerrar el turno** en la carpeta de reportes
  configurada.
- **Productos CSV** (desde Configuración, manual):
  - Exportar todo el catálogo con precios.
  - Importar desde el mismo formato: actualiza por `codigo_barras`, crea departamentos que falten,
    muestra una vista previa con errores antes de aplicar.
- **Formato de todos los CSV:** UTF-8 con BOM, separador `;`, encabezados en español.
  Columnas de productos: `codigo_barras;nombre;departamento;precio_compra;precio_venta;controlar_stock;stock_actual;stock_minimo;mostrar_boton_rapido;activo`.

## Convenciones

- Código, nombres de tablas, variables, comentarios, commits e interfaz **en español** (como el código existente).
- Lógica de negocio en `backend/app/Services/`; controladores delgados en `app/Http/Controllers/Api/`.
- Cambios de base de datos siempre con **migraciones nuevas**; nunca editar una migración ya publicada.
- Cada funcionalidad nueva lleva pruebas de feature en `backend/tests/Feature/`.
- Colores solo mediante variables CSS del tema (`--color-primario`, `--color-fondo`, …); nada de colores fijos.
- Commits pequeños y descriptivos, uno por tarea, con formato
  [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/) (el repositorio lo revisan
  entrevistadores):
  - Asunto: `tipo(alcance): resumen` en imperativo, minúscula inicial, sin punto final, máx. 72 caracteres.
  - Tipos: `feat`, `fix`, `refactor`, `perf`, `test`, `build`, `docs`, `chore`.
  - Alcances habituales: `backend`, `frontend`, `tema`, `seeder`, `windows`, `instalador`.
  - Cuerpo (si el cambio no es obvio): qué cambia y **por qué**, líneas de máx. 72 caracteres; listas con `-`
    cuando son varios cambios. Sin detalles de clientes reales.

## Repositorio

- Público en GitHub como portafolio, **sin licencia de código abierto** (todos los derechos reservados).
- **Nunca** subir: `.env`, `*.sqlite`, respaldos, reportes, `vendor/`, `node_modules/`, `dist/`, binarios de
  PHP portable, instaladores `.exe`, carpetas de empaquetado ni logos de clientes.
- Versión inicial: **1.0.0** (se define en `windows/CajaPOS_Setup.iss` y lleva etiqueta git `vX.Y.Z`).

## Plan de trabajo

Ver `PLAN.md`. Trabajar una tarea a la vez y marcarla al terminar.
