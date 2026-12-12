# 11 · Pruebas

## Cómo correrlas

```sh
cd backend && php artisan test          # 228 pruebas de feature
./vendor/bin/pint --test                # formato del código PHP

cd frontend && npm run lint             # ESLint
npm run build                           # tsc -b (TypeScript estricto) + vite build
npm run e2e                             # 125 pruebas punta a punta (Playwright, unos 4 minutos)
```

La regla del proyecto: antes de dar una tarea por terminada deben pasar `php artisan test`, `npm run lint` y
`npm run build`; para cambios que tocan la caja, también `npm run e2e`. `empaquetar_actualizacion.sh` corre
las pruebas del backend antes de armar el paquete.

El inventario de cada pantalla, botón, atajo, ruta, proceso y clave de configuración, con la prueba que cubre
cada situación, está en [`docs/PRUEBAS_FUNCIONALES.md`](../PRUEBAS_FUNCIONALES.md); el resultado de la
verificación de la 1.0.9, en [`docs/INFORME_VERIFICACION.md`](../INFORME_VERIFICACION.md).

## Configuración

- `backend/phpunit.xml`: una sola suite, **`Feature`** (`tests/Feature`). La base es **SQLite en memoria**
  (`DB_DATABASE=:memory:`), con `BCRYPT_ROUNDS=4` para que sea rápido, `APP_LOCALE=es` (los mensajes se
  prueban en español) y caché, sesión y correo en memoria.
- `tests/TestCase.php`: en **todas** las pruebas se reemplaza `ProcesoSegundoPlano` por un mock. Así nunca se
  lanzan procesos reales: el proceso hijo usaría la base del `.env`, no la de prueba. Las pruebas verifican
  que el proceso **se lance** y, aparte, ejecutan lo que ese proceso haría.
- Casi todas usan `RefreshDatabase`. `RespaldoTest` usa `DatabaseMigrations`, porque SQLite no permite
  `VACUUM INTO` dentro de una transacción.
- Son pruebas de feature (peticiones HTTP a la API con Sanctum), no unitarias: prueban el comportamiento
  que ve la caja.
- **Punta a punta** (`frontend/playwright.config.ts`, carpeta `frontend/e2e`): Playwright es solo dependencia
  de desarrollo; no entra al build ni al instalador. `npm run e2e` levanta el backend real con `php -S` en
  `127.0.0.1:8181` (un hilo, como en la caja), con una base SQLite de prueba y su propio `storage`
  (`LARAVEL_STORAGE_PATH`) que `e2e/preparar_base.php` recrea en cada archivo; compila la interfaz y la sirve
  con `vite preview` en `127.0.0.1:4181` (`/api` al mismo origen, como en producción). Aquí **sí** corren los
  procesos reales de respaldo, Excel y CSV, en carpetas de `frontend/e2e/.tmp` (fuera de git). Usa el Chromium
  de `CAJAPOS_E2E_CHROMIUM`, `/snap/bin/chromium` o el de Playwright.

## Qué cubre cada archivo

| Archivo | Pruebas | Qué cubre |
|---|---|---|
| `ArqueoTurnosTest` | 14 | Turnos seguidos sin contar dos veces la apertura (Corte del día y Excel): dos y cuatro turnos el mismo día, primer turno del sistema, faltante, sobrante, céntimos, apertura en cero, turno sin ventas y con solo anuladas, salida F8 y montos grandes, medianoche, día con un turno abierto; dejar en caja (por defecto todo lo contado, no más de lo contado ni negativo, no es salida F8); tres turnos con retiros a caja fuerte y diferencias al abrir que cuadran con la suma de los turnos; apertura prellenada con lo dejado (primer turno, turno abierto, turno viejo sin dato, medianoche) y alerta entre turnos aparte; Corte del día igual al Excel; turno cerrado no se cierra de nuevo ni recibe movimientos. |
| `AsistenteTest` | 4 | Sin completar el asistente nadie abre turno; solo el admin lo completa; la contraseña temporal deja de servir; no se puede repetir; validación sin guardar nada a medias; la base sembrada no trae rutas del equipo donde se armó. |
| `CajaPosCoreTest` | 23 | API protegida por Sanctum y roles; la venta usa el precio de la base, es idempotente y recalcula el crédito; anulación devuelve existencias y saldo; existencias actualizadas en la respuesta; movimiento de caja reintentado no se duplica; salida mayor al efectivo rechazada; corte con estadísticas, top de productos y abonos por SINPE y tarjeta; respaldo diario una sola vez y fuera del login; errores de turno cerrado o duplicado; eliminar cajero con historial lo desactiva; cambiar contraseña cierra las otras sesiones; proveedor eliminado se puede volver a crear; validaciones en español; turno de varios días (numeración y corte por día); tickets en espera de otro día (número y fecha); estabilidad de productos, clientes, fechas y autoeliminación; ingreso que tolera mayúsculas y espacios; rehash de contraseñas; sesión que vence a las 20 h; número de turno que reinicia cada día; reporte de proveedores con eliminados; desactivar por PUT con las validaciones de borrar; usuarios sin duplicados por mayúsculas. |
| `ClientesTest` | 1 | Lista de clientes con su último movimiento y el filtro de deuda. |
| `FlujosCajaTest` | 9 | Anular devuelve existencias y deuda, y no se anula dos veces; ticket en espera no descuenta hasta cobrarse y conserva su número; el mismo producto en dos líneas no supera las existencias; pagos que no cuadran o fiado sin cliente no guardan nada; préstamo y abono mueven deuda y gaveta; no se vende ni anula con el turno cerrado; tickets en espera descartados no cuentan como anulaciones; no se anula un fiado con abonos; entradas mal formadas responden 422 y no 500. |
| `PersonalizacionTest` | 8 | Tema predefinido (visible antes del ingreso) y rechazo de uno inventado sin guardar nada; rutas de configuración (permite `C:\Users\Public`, rechaza relativas y dentro de `public/`, guardado atómico); modo claro u oscuro por usuario; el cajero no cambia el tema; subir, reemplazar, validar y quitar el logo. |
| `ProductosCsvTareaTest` | 4 | Subir, analizar y aplicar en procesos aparte; no se inicia otra tarea mientras una corre; no se aplica una vista previa con errores; exportar a la carpeta de reportes; el cajero no tiene acceso. |
| `ProductosCsvTest` | 8 | Exportar e importar ida y vuelta sin perder datos (ceros a la izquierda incluidos); importar actualiza por código, crea departamentos y no toca existencias de productos existentes; no revierte una venta concurrente; errores por fila sin aplicar nada; columnas faltantes; reactiva un departamento eliminado; neutraliza fórmulas de Excel; lee números con punto o coma de miles. |
| `ProductosCsvImportarTest` | 34 | Exportar (catálogo vacío, uno, 3000 productos, tildes, ñ, comillas, `;`, saltos de línea, fórmulas, inactivos, departamentos raros) e ida y vuelta idéntica; formatos (`;` `,` tabulación, coma decimal, UTF-8 con y sin BOM, Windows-1252, UTF-16, con y sin encabezado, columnas en otro orden y de más, filas vacías, espacios, finales de línea Windows/Linux/Mac, celdas con saltos de línea); asignación sugerida por nombres comunes, formato de PanPOS, valores por defecto, asignación inválida; datos (códigos vacíos, repetidos y existentes, precios en todos los formatos, existencias con decimales, negativas y vacías, departamentos con mayúsculas y tildes, archivo vacío, solo encabezado, binario, `.xlsx`, una columna, 5000 filas, más de 5 MB); integridad (una fila mala no aplica nada, un fallo a mitad deshace todo, existentes sin ajustes de existencias, respaldo antes de aplicar, aviso si el respaldo falla); flujo con asignación por HTTP y permisos del cajero en todas las rutas. |
| `ProductosCsvRespaldoTest` | 1 | Respaldo real (`VACUUM INTO`) antes de aplicar: el archivo existe y tiene la base como estaba antes de importar. |
| `RespaldoTest` | 7 | Copia local y USB conservando 30; rotación con corchetes en la ruta; error registrado en `ultimo_respaldo`; cierre y botón manual lanzan el respaldo en segundo plano; respaldo diario una vez al día; dos respaldos en el mismo segundo no se pisan; crea la subcarpeta de la USB si la unidad está montada y no crea nada si no lo está. |
| `ExcelDiarioTest` | 23 | Contenido (día exacto, con faltante y con sobrante en orden; dos y tres turnos el mismo día; medianoche; día sin ventas; turno abierto que no cuenta; anuladas y en espera; pagos mixtos, tarjeta, SINPE y fiado; entradas, salidas, abonos y préstamos; montos grandes, céntimos y diferencias de redondeo); formato leído del `.xlsx` (hoja, título, actualización, encabezados, ₡, fechas, combinaciones, colores y contraste, total, anchos); alerta entre turnos en la columna F en amarillo sin cambiar el estado de caja; sin turnos cerrados; regenerar dos veces; archivo abierto en Excel; carpeta inexistente, imposible o sin permiso; ruta vacía; errores del comando; cierre rápido y que un fallo no afecte el cierre; permisos de admin y cajero; instalación nueva de punta a punta; claves de la migración. |
| `PermisosRutasTest` | 56 | Cada una de las 53 rutas de la API sin sesión (401 salvo las públicas), como cajero (403 en las de admin) y como admin, sin ningún 500 con datos vacíos; falla si se agrega una ruta sin decidir quién la usa; usuario desactivado y sesión cerrada pierden el acceso. |
| `ReglasNegocioTest` | 24 | Ingreso (contraseña incorrecta, desactivado, 429 tras muchos intentos); clientes con textos raros, abono por cada medio, abonos inválidos, préstamo a desactivado, eliminar según deuda e historial; productos (código repetido con espacios, negativos, decimales, largos), desactivado o eliminado, código corto; entrada, merma y ajuste; proveedores; ventas en efectivo con vuelto, tarjeta, SINPE, mixto, fiado, sin y con control de existencias, artículo común, precio cambiado, ticket en espera con producto eliminado, anular; apertura inválida; reporte por período; claves de configuración inventadas; usuarios inválidos. |
| `LimitesTest` | 7 | Límites por campo de proveedores, caja, ventas (montos y cantidades enormes, ticket de otro turno), clientes, usuarios y configuración (textos largos, `..`, límite de crédito y fondo negativos o con letras); registros eliminados mientras se usan responden 404/422, nunca 500. |
| `WindowsTest` | 4 | `/api/sistema/publico` devuelve `"app": "CajaPOS"` y el lanzador lo exige; ningún script usa el puerto 8000 de PanPOS; Detener, instalador y actualizador no cierran otros PHP; Impresión silenciosa crea y borra la marca del lanzador. Son revisiones estáticas: los scripts solo corren en Windows. |
| `ExampleTest` | 1 | La app responde en `/` (plantilla de Laravel). |

**Total: 228 pruebas.**

## Pruebas punta a punta (`frontend/e2e`)

| Archivo | Pruebas | Qué cubre |
|---|---|---|
| `asistente` | 2 | Asistente completo (logo inválido, contraseñas que no coinciden, corta, igual a la temporal) y cancelado a mitad. |
| `ventas` | 11 | Lector con Enter inmediato, `3*código`, búsqueda con flechas; efectivo con y sin vuelto, tarjeta, SINPE, mixto, fiado con límite; existencias; artículo común; botones rápidos; doble Enter; servidor caído al cobrar. |
| `espera-anulacion` | 7 | Poner en espera y recuperar (precio cambiado, producto eliminado, venta en curso); anular normal, fiado y fiado con abonos; lo escaneado mientras se guarda no se pierde. |
| `caja-cierre` | 4 | F7, F8 y salida rechazada; cierre exacto con conteo y tiquete de cierre, con faltante desde Salir y con sobrante desde el ingreso; dos turnos el mismo día. |
| `clientes` | 5 | Crear con textos raros, abonos por cada medio, abono de más, préstamo, eliminar con y sin deuda. |
| `productos-proveedores` | 5 | Crear, código repetido, código corto, editar precio, ajustes de existencias, eliminar con ventas, proveedores. |
| `configuracion` / `configuracion-secciones` | 8 / 4 | Datos, cambios sin guardar y Ctrl+S, rutas, 8 temas en claro y oscuro, logo, cajeros, respaldos con USB conectada y desconectada, Excel; cada sección, módulos, tiquete (leyenda, 58 mm, datos del negocio, sin logo), SINPE y fondo sugerido. |
| `csv-reportes-excel` | 5 | Exportar e importar CSV propio y ajeno, reportes y proveedores, Excel diario al cerrar. |
| `sesion-carrito-permisos` | 6 | Ingreso, cambio de usuario, sesión vencida, carrito recuperado, recarga en cada pantalla, permisos del cajero. |
| `elementos` | 20 | Cada elemento de pantalla que no recorren los flujos (Vaciar tiquete, sugerencias, Ventas del día, apertura, venta sin terminar, turno de ayer, filtros, Saldar Total, kardex, Corte, reportes por rango, Ajustes). |
| `servidor-caido` | 34 | Servidor sin respuesta en cada acción (y un 500): avisa, no se cuelga y no pierde lo hecho. |
| `doble-envio` / `desactivados` / `permisos-pantallas` | 6 / 4 / 3 | Doble clic o doble Enter; producto, cliente, cajero o turno que cambian mientras se usan; permisos por pantalla y sin sesión. |
| `humo` | 1 | Ingresar, abrir turno y llegar a Ventas. |

**Total: 125 pruebas.**

## Lo que no está cubierto

- **Frontend sin pruebas unitarias.** Se prueba de punta a punta con Playwright (ver arriba), no componente
  por componente.
- **Scripts de Windows** (`.vbs`, `.bat`, `.ps1`, `.iss`): solo revisiones estáticas (`WindowsTest`); se
  comprueban en un equipo con Windows con la lista de `docs/INFORME_VERIFICACION.md`.
- **Empaquetado** (`empaquetar_*.sh`, `preparar_app.sh`): sin pruebas; se verifica revisando el ZIP generado.
- **Impresión** de tiquetes y corte: las pruebas punta a punta revisan el HTML que se manda a imprimir
  (leyenda, montos, sin logo); la impresión real depende del navegador y de la impresora térmica.
- **Hardware y vista:** lector físico, cajón, USB real, sonidos, avisos de Bloq Mayús/Num y legibilidad de
  los temas se prueban a mano.
- **Concurrencia real:** las pruebas simulan una venta durante una importación, pero no ejecutan procesos
  en paralelo contra un archivo SQLite real.
- **Rendimiento con volumen:** no hay pruebas automáticas de carga. Las optimizaciones (consultas sin
  Eloquent, catálogo en memoria) se midieron a mano durante el desarrollo; las cifras y los datos usados
  no quedaron registrados en el repositorio (no determinado).
- **Migraciones con datos viejos:** las migraciones que renumeran (`numero_dia`) no tienen una prueba
  propia con datos previos.
