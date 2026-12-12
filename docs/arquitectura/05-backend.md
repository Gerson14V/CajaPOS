# 05 · Backend (Laravel 13, API REST)

El backend vive en `backend/`. Es una **API JSON**: no genera pantallas, salvo entregar el HTML de la
interfaz ya compilada (`routes/web.php`). La lógica de negocio está en `app/Services/`, y los controladores
de `app/Http/Controllers/Api/` solo validan la entrada, llaman al servicio y devuelven JSON.

```mermaid
flowchart LR
    R[routes/api.php] --> M{Middleware}
    M -->|throttle:10,1| L[login]
    M -->|auth:sanctum| C[Controladores Api/*]
    M -->|auth:sanctum + EnsureAdmin| CA[Controladores solo admin]
    C --> S[Services]
    CA --> S
    S --> E[(Modelos Eloquent / DB::table)]
    E --> DB[(SQLite)]
    S --> P[ProcesoSegundoPlano]
    P -->|php artisan ...| CMD[routes/console.php]
    CMD --> S
```

## Arranque y manejo de errores

- `bootstrap/app.php` registra las rutas `web`, `api` y `console`, más la ruta de salud `/up`.
  `shouldRenderJsonWhen` hace que **toda excepción bajo `api/*` (o con `Accept: application/json`) se
  responda en JSON**, nunca con una página HTML de error.
- `bootstrap/providers.php` solo carga `AppServiceProvider`, que aplica los PRAGMA de SQLite en cada
  conexión (ver [04](04-base-de-datos.md)).
- `public/index.php` es el punto de entrada estándar de Laravel.
- `server.php` es el **enrutador de `php -S`**: si la URL apunta a un archivo real dentro de `public/`
  (comprobado con `realpath` para impedir `../`), lo sirve directo; si no, pasa la petición a Laravel.

**Errores de negocio:** los servicios lanzan `ValidationException::withMessages([...])` con mensajes en
español pensados para el cajero ("Sin existencias suficientes de …"). Laravel los convierte en **HTTP 422**
con `{ message, errors }`, y el frontend los muestra con `mensajeError()`. Los mensajes de validación
genéricos están traducidos en `lang/es/validation.php` (con nombres de campos legibles en `attributes`) y
`lang/es.json`. La configuración regional es `APP_LOCALE=es` y la zona horaria por defecto
`America/Costa_Rica` (`config/app.php`).

| Código | Cuándo |
|---|---|
| 200 / 201 | Éxito (201 al crear). |
| 202 | Tarea lanzada en segundo plano (respaldo manual, productos CSV). |
| 401 | Sin token o token vencido (Sanctum). |
| 403 | `EnsureAdmin`: la acción requiere administrador. |
| 404 | Modelo no encontrado (route model binding) o logo inexistente. |
| 422 | Validación o regla de negocio. |
| 429 | Más de 10 intentos de login por minuto. |

## Autenticación (Sanctum)

- Solo **tokens Bearer**: `config/sanctum.php` deja `guard => []`, así no se consulta la sesión web en cada
  petición.
- `expiration => 1200` minutos (**20 h**): una sesión olvidada no queda abierta para siempre, pero alcanza
  para un turno largo.
- `last_used_at => false`: no se escribe la fecha de uso en cada petición, porque con `synchronous=FULL`
  cada escritura obliga a sincronizar el disco.
- Al iniciar sesión se **revocan los tokens anteriores** del usuario (`tokens()->delete()`) y se emite uno
  nuevo llamado `cajapos-terminal`.
- `config/cors.php` solo permite los orígenes de desarrollo (`127.0.0.1/localhost` en los puertos 5173 y
  8170) y las rutas `api/*`. En producción la interfaz y la API comparten origen, así que CORS no interviene.

## Middleware

| Middleware | Dónde | Qué hace |
|---|---|---|
| `throttle:10,1` | `POST auth/login` | Máximo 10 intentos por minuto. |
| `auth:sanctum` | Todas las rutas menos las 3 públicas | Exige un token válido. |
| `EnsureAdmin` (`app/Http/Middleware/EnsureAdmin.php`) | Grupo de administración | Responde 403 si el usuario no existe, está inactivo o no es `admin`. |

## Rutas de la API

Prefijo `/api` (`routes/api.php`). "Auth" = `auth:sanctum`; "Admin" = `auth:sanctum` + `EnsureAdmin`.

### Públicas (pantalla de ingreso)

| Método | Ruta | Middleware | Controlador@método | Qué hace |
|---|---|---|---|---|
| GET | `sistema/publico` | — | `UsuarioConfigController@estadoPublico` | `"app": "CajaPOS"` (el lanzador lo exige), nombre del negocio, fondo sugerido, tema, logo, si el asistente está pendiente, turno abierto y último cierre. |
| GET | `sistema/logo` | — | `UsuarioConfigController@verLogo` | Devuelve el archivo del logo, con caché de un año (el nombre cambia en cada subida). |
| POST | `auth/login` | `throttle:10,1` | `UsuarioConfigController@login` | Valida usuario y contraseña y devuelve `{usuario, token}`. |

### Operadores (admin y cajero)

| Método | Ruta | Controlador@método | Qué hace |
|---|---|---|---|
| GET | `auth/me` | `UsuarioConfigController@me` | Usuario del token. |
| POST | `auth/logout` | `UsuarioConfigController@logout` | Borra el token actual. |
| PUT | `auth/preferencias` | `UsuarioConfigController@actualizarPreferencias` | Guarda `tema_preferido` (`light`/`dark`). |
| GET | `configuracion` | `UsuarioConfigController@obtenerConfiguracion` | Todas las claves de configuración. |
| POST | `sistema/respaldo-diario` | `UsuarioConfigController@respaldoDiario` | Lanza el respaldo diario si hoy aún no se hizo. |
| GET | `departamentos` | `DepartamentoController@index` | Departamentos activos. |
| POST | `departamentos` | `DepartamentoController@store` | Crea uno, o reactiva uno inactivo con el mismo nombre. |
| PUT | `departamentos/{id}` | `DepartamentoController@update` | Renombra o activa/desactiva. |
| DELETE | `departamentos/{id}` | `DepartamentoController@destroy` | Lo borra, o lo desactiva si tuvo productos; rechaza si tiene productos activos. |
| GET | `productos/sugerir-codigo-corto` | `ProductoController@sugerirCodigoCorto` | Primer código libre de `01` a `99`. |
| POST | `productos/{id}/stock` | `ProductoController@ajustarStock` | Entrada, ajuste o merma con su movimiento de kardex. |
| GET | `productos` | `ProductoController@index` | Catálogo activo (consulta directa, sin Eloquent, por velocidad). |
| POST | `productos` | `ProductoController@store` | Crea el producto; el stock inicial entra como movimiento `entrada`. |
| PUT | `productos/{id}` | `ProductoController@update` | Edita los datos (las existencias no se editan aquí). |
| DELETE | `productos/{id}` | `ProductoController@destroy` | Con ventas: lo desactiva y libera el código. Sin ventas: lo borra junto con su kardex. |
| GET | `clientes` | `ClienteController@index` | Clientes activos con su último movimiento (`?con_deuda=1` filtra a los que deben). |
| POST | `clientes` | `ClienteController@store` | Crea un cliente. |
| PUT | `clientes/{id}` | `ClienteController@update` | Edita; no deja desactivar a un cliente con deuda. |
| DELETE | `clientes/{id}` | `ClienteController@destroy` | Rechaza si debe; con historial lo desactiva, sin historial lo borra. |
| GET | `clientes/{id}/estado-cuenta` | `ClienteController@estadoCuenta` | Ventas fiadas, préstamos y abonos del cliente. |
| POST | `clientes/{id}/operacion-credito` | `ClienteController@registrarOperacionCredito` | Préstamo o abono (usa `TurnoCajaService::registrarMovimientoCaja`). |
| GET | `turnos` | `TurnoCajaController@index` | Últimos 90 turnos (`?fecha=` filtra por día de apertura). |
| GET | `turnos/activo` | `TurnoCajaController@turnoActivo` | Turno abierto, si hay; sin turno abierto, `efectivo_dejado_anterior` para prellenar la apertura. |
| GET | `turnos/fechas-disponibles` | `TurnoCajaController@fechasDisponibles` | Días con ventas o turnos de los últimos 120 días (máximo 90). |
| GET | `turnos/corte-dia` | `TurnoCajaController@resumenDia` | Corte de un día calendario (`?fecha=`). |
| POST | `turnos/abrir` | `TurnoCajaController@abrir` | Abre un turno con `monto_inicial`. |
| GET | `turnos/{id}/resumen` | `TurnoCajaController@resumen` | Corte de un turno. |
| GET | `turnos/{id}/efectivo` | `TurnoCajaController@efectivoDisponible` | Efectivo esperado en la gaveta (consulta liviana para F8). |
| POST | `turnos/{id}/movimientos` | `TurnoCajaController@registrarMovimiento` | Entrada, salida, préstamo o abono. |
| POST | `turnos/{id}/cerrar` | `TurnoCajaController@cerrar` | Cierra con arqueo (`efectivo_dejado_caja` opcional, no mayor que lo contado) y lanza el respaldo y el Excel diario en segundo plano. |
| GET | `ventas` | `VentaController@index` | Ventas filtradas por `fecha`, `turno_id` y `estado`. |
| POST | `ventas` | `VentaController@store` | Cobra o deja en espera un ticket. |
| POST | `ventas/{id}/anular` | `VentaController@anular` | Anula con motivo. |
| GET | `reportes/ventas-periodo` | `ReporteBackupController@ventasPorPeriodo` | Reporte entre `desde` y `hasta`. |

### Solo administrador

| Método | Ruta | Controlador@método | Qué hace |
|---|---|---|---|
| GET | `usuarios` | `UsuarioConfigController@listarUsuarios` | Usuarios activos. |
| POST | `usuarios` | `UsuarioConfigController@crearUsuario` | Crea un usuario (username único sin distinguir mayúsculas). |
| PUT | `usuarios/{id}` | `UsuarioConfigController@actualizarUsuario` | Edita, cambia contraseña o rol, desactiva. |
| DELETE | `usuarios/{id}` | `UsuarioConfigController@eliminarUsuario` | Elimina, o desactiva si tiene historial. |
| PUT | `configuracion` | `UsuarioConfigController@actualizarConfiguracion` | Guarda claves de la lista blanca en una transacción. |
| POST | `configuracion/logo` | `UsuarioConfigController@subirLogo` | Sube el logo (PNG/JPG/WEBP, máx. 1 MB). |
| DELETE | `configuracion/logo` | `UsuarioConfigController@eliminarLogo` | Quita el logo. |
| POST | `sistema/asistente` | `UsuarioConfigController@completarAsistente` | Completa el asistente de primer arranque. |
| GET | `inventario/movimientos` | `ProductoController@historialMovimientos` | Últimos 200 movimientos de kardex. |
| POST | `sistema/excel-diario` | `ReporteBackupController@regenerarExcelDiario` | Lanza `cajapos:excel-diario` (202). |
| POST | `sistema/backup` | `ReporteBackupController@ejecutarBackupManual` | Lanza un respaldo manual (202). |
| GET | `productos-csv/tarea` | `ProductoCsvController@tarea` | Estado de la tarea CSV en curso o terminada. |
| POST | `productos-csv/exportar` | `ProductoCsvController@exportar` | Lanza la exportación (202). |
| POST | `productos-csv/subir` | `ProductoCsvController@subir` | Guarda el archivo, olvida la asignación anterior y lanza el análisis (202). |
| POST | `productos-csv/analizar` | `ProductoCsvController@analizar` | Paso "Asignar columnas": guarda `{encabezado, asignacion}` y vuelve a analizar (202). |
| POST | `productos-csv/aplicar` | `ProductoCsvController@aplicar` | Lanza la importación ya analizada (202). |

### Web y consola

- `routes/web.php`: cualquier ruta que no empiece con `api` devuelve `public/pos.html` (la app React
  compilada por el empaquetado). Si no existe responde 404 con "CajaPOS frontend no encontrado".
- `routes/console.php` define los tres comandos de segundo plano:

| Comando | Lo lanza | Qué hace |
|---|---|---|
| `cajapos:respaldo {motivo=manual}` | Cierre de turno, botón de Configuración, respaldo diario y lanzador de Windows | `BackupService::ejecutar`. El motivo debe cumplir `^[a-z_]{1,20}$` porque va en el nombre del archivo. |
| `cajapos:excel-diario` | Cierre de turno y botón de Configuración | `ExcelDiarioService::generar`: regenera el Excel diario completo. Sale con 1 si quedó pendiente o falló. |
| `cajapos:productos-csv {accion} {usuario?}` | Configuración › Productos CSV | `ProductosCsvService::ejecutar` (`exportar`, `analizar` o `aplicar`). |

## Controladores

### `UsuarioConfigController`
Usuarios, sesión, configuración, logo y asistente.

- **`estadoPublico()`**: datos mínimos para la pantalla de ingreso, sin autenticación, y `"app": "CajaPOS"`
  para que el lanzador de Windows sepa que quien responde en el puerto es CajaPOS.
- **`login()`**: busca primero el username exacto (sin espacios a los lados) y, si no está, sin distinguir
  mayúsculas. Los mensajes distinguen "no existe el usuario" de "contraseña incorrecta" (es una caja de un
  solo negocio, no un sitio público). Si el hash usa un costo viejo, lo actualiza (`Hash::needsRehash`).
  Rechaza usuarios inactivos.
- **`respaldoDiario()`**: si `BackupService::respaldoDiarioPendiente()`, lanza el respaldo `diario`.
- **`me()`**, **`logout()`**, **`actualizarPreferencias()`**: lo que dicen sus nombres.
- **`completarAsistente()`**: valida nombre (máx. 100), tema (uno de `TEMAS_COLOR`), papel (58/80) y
  contraseña (mínimo 6, confirmada y **distinta de la temporal**), y delega en `AsistenteService::completar`.
- **`subirLogo()`**, **`eliminarLogo()`**, **`verLogo()`**: delegan en `LogoService`. SVG no se acepta
  porque puede llevar scripts.
- **`listarUsuarios()`**, **`crearUsuario()`**: el username se recorta y se compara en minúsculas para
  evitar duplicados como `Admin`/`admin`. La contraseña de un usuario nuevo pide mínimo 4 caracteres.
- **`actualizarUsuario()`**: impide desactivarse a sí mismo, desactivar a quien tiene el turno abierto y
  dejar el sistema sin ningún administrador activo. Al desactivar revoca todos sus tokens; al cambiar la
  contraseña revoca los demás tokens del usuario.
- **`eliminarUsuario()`**: mismas protecciones. Con historial (turnos, ventas, anulaciones o movimientos)
  lo desactiva y renombra el username; sin historial lo borra.
- **`obtenerConfiguracion()`**: todas las claves.
- **`actualizarConfiguracion()`**: ignora claves fuera de `CLAVES_CONFIG_PERMITIDAS`, rechaza valores que
  sean listas, **valida todas las claves antes de guardar** y guarda en una sola transacción.
  `limite_credito_default` y `fondo_inicial_sugerido` deben ser números de 0 en adelante (vacío permitido). Las rutas
  (`ruta_respaldo_local`, `ruta_respaldo_usb`, `ruta_reportes_csv`) pasan por `validarRutaSegura`: deben ser
  absolutas, sin `..` y fuera de `public/`, siguiendo también enlaces simbólicos del ancestro existente. Si
  cambia `impresion_silenciosa`, crea o borra el archivo `impresion_silenciosa.activar` junto a `app/`,
  que el lanzador de Windows lee para abrir el navegador con `--kiosk-printing`.

### `ProductoController`
`index`, `sugerirCodigoCorto`, `store`, `update`, `destroy`, `ajustarStock` y `historialMovimientos`, ya
descritos en la tabla. Detalles:

- `index()` usa `DB::table` y convierte los tipos a mano: con miles de productos, armar modelos Eloquent
  tardaba cientos de milisegundos y `php -S` no atiende nada más mientras tanto.
- `store()` crea el producto con `stock_actual = 0` y registra el stock inicial como movimiento `entrada`
  ("Inventario inicial al crear producto"), así el kardex cuadra desde el primer día.
- `update()` no acepta `stock_actual`: las existencias solo cambian por movimientos.

### `ClienteController`
`index`, `store`, `update`, `destroy`, `estadoCuenta` y `registrarOperacionCredito` (ver tabla).

### `DepartamentoController`
`index`, `store`, `update` y `destroy` (ver tabla). El nombre debe ser único entre los activos.

### `TurnoCajaController`
`index`, `fechasDisponibles`, `resumenDia`, `turnoActivo`, `abrir`, `resumen`, `efectivoDisponible`,
`registrarMovimiento` y `cerrar`. Tras `cerrarTurno` lanza dos procesos aparte, `cajapos:respaldo cierre_turno`
y `cajapos:excel-diario`, y responde sin esperarlos. Si el Excel no se puede lanzar, lo anota en el log: el turno ya
quedó cerrado.

### `VentaController`
- **`index()`**: ventas con detalles, pagos, cliente, usuario y quién anuló. `fecha` filtra por día
  calendario aunque el turno venga de un día anterior.
- **`store()`**: valida el ticket (`items` de al menos 1, cantidades enteras mayores a 0, pagos obligatorios
  si `estado = completada`) y llama a `VentaService::procesarVenta`.
- **`anular()`**: exige `motivo_anulacion` y llama a `VentaService::anularVenta`.
- **`conStockActualizado()`** (privado): agrega a la respuesta `productos_actualizados` (id y existencia) y
  `cliente_actualizado` (saldo). Así la caja actualiza su catálogo en memoria **sin volver a descargarlo**.

### `ReporteBackupController`
- **`ventasPorPeriodo()`**: con consultas agregadas (sin Eloquent) arma totales, desglose por método de
  pago, ventas por día y por hora (`strftime('%H')`), por departamento, ranking de proveedores con sus
  productos (incluye productos y departamentos desactivados que vendieron en el periodo, para no
  descuadrar totales), "Artículo Común (Sin Código)", top 10 de productos y anulaciones (sin los tickets en
  espera descartados). Si `desde > hasta`, las invierte.
- **`ejecutarBackupManual()`**: lanza `cajapos:respaldo manual` y responde 202. El resultado queda en
  `ultimo_respaldo`.

### `ProductoCsvController`
`tarea`, `exportar`, `subir` (CSV o TXT, máx. 5 MB), `analizar` (asignación de columnas: `encabezado`
booleano y `asignacion` con un índice de columna o `null` por campo) y `aplicar`. Todas responden 202 y la
pantalla consulta `tarea` hasta que termine.

## Servicios (`app/Services/`)

### `VentaService`
- **`procesarVenta(array $datos): Venta`**: el cobro. Todo ocurre en una transacción con hasta 3 reintentos.
  1. **Idempotencia:** si ya existe una venta con esa `idempotency_key`, la devuelve (se revisa fuera y
     dentro de la transacción).
  2. El turno debe estar abierto.
  3. Si viene `venta_en_espera_id`: el ticket debe seguir en espera y ser del mismo turno; se borran sus
     líneas y pagos viejos y se conserva su `numero_ticket`. Si el ticket es de otro día, toma el
     `numero_dia` de hoy y también la fecha de hoy.
  4. Si no: `numero_ticket = max + 1` (folio global) y `numero_dia` siguiente del día.
  5. Por cada línea: los productos de catálogo toman **precio y nombre de la base** (no los del navegador)
     y deben estar activos; el artículo común usa el precio enviado y la descripción o "Artículo Común".
  6. Si se cobra: total mayor a 0 y existencias suficientes por producto, **sumando las líneas repetidas**
     del mismo producto.
  7. Guarda la venta y las líneas, y descuenta existencias con `InventarioService` (movimiento `venta`).
  8. Si se cobra: guarda los pagos. Un pago `credito` exige un cliente activo. La suma de pagos debe
     coincidir con el total (tolerancia de ₡0,05). Si hubo crédito, recalcula el saldo del cliente.
- **`anularVenta(Venta, int $usuarioId, string $motivo): Venta`**: no anula dos veces ni tickets de un turno
  cerrado. **No anula un fiado si el cliente ya abonó sobre esa deuda** (el saldo quedaría negativo).
  Devuelve las existencias con movimientos `anulacion`, marca la venta y recalcula el saldo del cliente.
- `siguienteNumeroDia()` (privado): `max(numero_dia) + 1` de las ventas de hoy.

### `TurnoCajaService`
- **`MOTIVO_ESPERA_DESCARTADA`** y **`sinEsperasDescartadas($consulta)`**: el motivo fijo con que se anulan
  los tickets en espera al cerrar, y el filtro que los excluye de las anulaciones en los reportes.
- **`abrirTurno(int $usuarioId, float $montoInicial)`**: rechaza si el asistente está pendiente o si ya hay
  un turno abierto; asigna `numero_dia`.
- **`calcularEfectivoDisponible(TurnoCaja, ?Carbon $hasta)`**:
  `fondo + ventas en efectivo + entradas + abonos − salidas − préstamos`, contando solo efectivo. Con
  `$hasta` calcula el efectivo en un momento dado (lo usa el corte del día).
- **`registrarMovimientoCaja(array $datos)`**: idempotente igual que el cobro. Turno abierto. Una salida o
  préstamo en efectivo no puede superar el efectivo disponible. Préstamo y abono exigen cliente; el abono
  exige que el cliente deba y no puede superar la deuda; un cliente inactivo no recibe préstamos. Al final
  recalcula el saldo.
- **`obtenerResumenTurno(TurnoCaja)`**: el corte de un turno.
- **`obtenerFechasConTurnos()`**: días de los últimos 120 con su cantidad de tickets y estado (`cerrado`,
  `abierto` o `sin_cierre`).
- **`obtenerResumenDia(string $fecha)`**: corte de un día calendario. Incluye turnos que venían abiertos de
  días anteriores; el efectivo inicial de esos turnos es el que tenían al empezar el día. Devuelve el
  detalle por turno para ver qué cajero tuvo sobrante o faltante.
- `filtrarAlcance()` y `construirBloquesResumen()` (privados): calculan las secciones comunes del corte
  (pagos, gaveta, abonos por SINPE y tarjeta, departamentos con ganancia bruta, top 8, estadísticas,
  movimientos y anulaciones), por turno o por rango de fechas.
- **`cerrarTurno(TurnoCaja, float $contado, ?string $obs)`**: anula los tickets en espera con el motivo
  fijo, calcula esperado y diferencia (`contado − esperado`) y cierra.

### `ClienteService`
- **`listarConUltimoMovimiento(bool $soloConDeuda)`**: clientes activos con su último fiado, abono o
  préstamo, en tres consultas (usa `ROW_NUMBER()`, que necesita SQLite 3.25 o superior).
- **`saldoLibro(int $clienteId, ?int $excluirVentaId)`**: `fiados completados + préstamos − abonos`,
  opcionalmente sin una venta (para saber cómo quedaría si se anula).
- **`recalcularSaldo(int $clienteId)`**: la **única** forma de cambiar `saldo_deudor`: lo reconstruye desde
  el libro, con mínimo 0.

### `InventarioService`
- **`sugerirCodigoCorto()`**: delega en `Producto::siguienteCodigoCortoDisponible`.
- **`registrarMovimiento(Producto, int $usuarioId, string $tipo, int $cantidad, ?string $motivo)`**: el
  único camino para cambiar existencias. `entrada` y `anulacion` suman; `merma` y `venta` restan; `ajuste`
  usa el signo recibido. Si el producto controla existencias, no deja que queden negativas. Guarda el
  movimiento con existencia anterior y nueva.

### `BackupService`
- **`lanzarEnSegundoPlano(string $motivo)`**: `cajapos:respaldo {motivo}` como proceso aparte.
- **`ejecutar(string $motivo)`**: genera el respaldo y guarda el resultado (o el error) en `ultimo_respaldo`;
  si es `diario` y salió bien, marca `ultimo_respaldo_diario`.
- **`respaldoDiarioPendiente()`**: si hoy todavía no hay respaldo diario.
- **`generarRespaldo(string $motivo)`**: `VACUUM INTO` en la carpeta local, rotación y copia a la USB.
  Detalle en [09](09-confiabilidad.md).

### `ProductosCsvService`
Importa desde el formato de CajaPOS, la tabla de productos de PanPOS, otro sistema o Excel.
- **`ENCABEZADOS`**, **`OBLIGATORIOS`**: las 10 columnas del formato y las tres que siempre hay que asignar
  (`codigo_barras`, `nombre`, `precio_venta`).
- **`rutaArchivoImportar()`**, **`tarea()`**: `storage/app/importaciones/productos.csv` y `tarea.json`; la
  asignación elegida se guarda en `asignacion.json`.
- **`iniciar(string $accion, ?int $usuarioId, ?Closure $preparar)`**: rechaza si hay otra tarea en proceso
  (salvo que lleve más de 120 s, que se da por caída); `aplicar` exige un análisis listo, sin errores y que
  no esté pidiendo asignar columnas. Escribe `tarea.json` como `en_proceso` y lanza el comando.
- **`subir(string $ruta)`**: copia el archivo, borra la asignación anterior y lanza el análisis.
- **`reanalizar(array $config)`**: guarda la asignación (validada: obligatorios presentes, sin columnas
  repetidas) y vuelve a lanzar el análisis.
- **`ejecutar(string $accion, ?int $usuarioId)`**: lo corre el comando artisan; guarda el resultado o el
  error en `tarea.json` (escritura atómica con `.tmp` + renombrar). En `analizar` sin asignación guardada,
  si el formato no es conocido devuelve `requiere_asignacion: true` con lo detectado. En `aplicar` primero
  **respalda la base** (`BackupService::ejecutar('importacion_csv')`); si el respaldo falla, importa igual
  y devuelve `respaldo_error` para que la pantalla lo avise.
- **`guardarExportacion()`**, **`exportar()`**: el catálogo completo (activos e inactivos) en la carpeta de
  reportes, como archivo o como texto, en el formato propio.
- **`detectar(string $contenido)`**: codificación, separador, si la primera fila son títulos (algún título
  conocido, o texto sobre filas con números), formato (`cajapos`, `panpos` o `null`), columnas con 3
  ejemplos y asignación sugerida: por nombre exacto en los formatos conocidos; si no, por títulos comunes
  ("código", "barcode", "descripción", "artículo", "precio", "costo", "existencia", "cantidad",
  "categoría"…), primero iguales y luego contenidos en títulos largos ("Precio de venta ₡").
- **`analizar(string $contenido, ?array $config)`**: vista previa sin guardar nada. Sin `$config` solo
  acepta los formatos conocidos. Por fila: `crear`, `actualizar` (con los cambios campo por campo),
  `sin_cambios` o `error`, más `avisos` (departamento que se creará, fila sin departamento, existencias del
  archivo que no se aplican a un producto que ya existe). Detecta códigos repetidos. Departamentos iguales
  sin importar mayúsculas, tildes ni espacios. Devuelve también `deteccion` y `con_avisos`.
- **`aplicar(string $contenido, int $usuarioId, ?array $config)`**: vuelve a analizar **dentro** de la
  transacción; si hay un solo error no guarda nada. Crea los departamentos que falten y reactiva los
  inactivos que use el archivo. Los productos nuevos se insertan por lotes con sus existencias y un
  movimiento `ajuste` cada uno; a los existentes se les actualizan **solo los campos que cambian** y
  **nunca las existencias** (un CSV exportado horas antes desharía las ventas del día). Así 5000 productos
  tardan alrededor de un segundo y la caja no espera el bloqueo de escritura. Devuelve el resumen más
  `omitidos` y la cantidad de departamentos nuevos.
- `validarFila()` y `cambios()` (privados): reglas por columna y comparación con el producto actual.
  Campos sin asignar: departamento "General" (o el que ya tiene), costo 0, existencias 0, controlar
  existencias solo si el archivo trae esa columna, activo sí.

### `ExcelDiarioService`
Excel diario `Ventas_Diarias_CajaPOS.xlsx`, con el diseño del de PanPOS.
- **`filas()`**: una fila por día, según la **fecha de apertura** de los turnos cerrados: ventas (lo cobrado
  en ventas completadas, mismo criterio que el corte); efectivo esperado = apertura del primer turno + lo
  que movió cada turno (+ las diferencias al abrir de los turnos siguientes); contado = esperado + la suma
  de las diferencias de cada turno; estado `FALTANTE`, `EXACTO` o `SOBRANTE` y `alerta_apertura` (suma de
  `diferencia_apertura` del día). La apertura de un turno no se suma de nuevo: es lo que dejó el anterior.
- **`textoEstado()`**: `FALTANTE (₡X)`, `EXACTO (₡0.00)`, `SOBRANTE (₡X)`. **`textoAlerta()`**: columna F
  "Alerta entre turnos", `FALTÓ AL ABRIR (₡X)` o `SOBRÓ AL ABRIR (₡X)` en amarillo (vacía si no hubo).
- **`carpeta()`**: `ruta_excel_diario` o la carpeta de reportes (`CsvService::carpetaReportes`).
- **`generar()`**: escribe el `.xlsx` (ZipArchive, sin librerías) como `…_pendiente.xlsx` y lo renombra. Si
  no puede reemplazar el definitivo (abierto en Excel) deja el pendiente; si la carpeta no se puede usar,
  guarda en `storage/app/reportes`. Guarda el resultado (`ok`, `aviso`, `pendiente`) en
  `excel_diario_estado`, que Configuración muestra.
- **`registrarError()`**: anota en el log y en `excel_diario_estado` un fallo inesperado.
- Hoja: título combinado (azul oscuro, blanco en negrita), línea "Última actualización automática",
  encabezados, filas con fecha `dd/mm/yyyy` y montos `"₡"#,##0.00`, estado con relleno rojo, verde o
  amarillo, y `TOTAL ACUMULADO`. Fuente Segoe UI, bordes finos.

### `CsvService`
Formato común de todos los CSV: **UTF-8 con BOM** (Excel en español reconoce tildes), separador `;` y coma
decimal.
- **`aTexto()`** y **`escribir()`**: escribir usa un `.tmp` y lo renombra, para que un corte de luz nunca
  deje un CSV a medias. Los textos que empiezan con `= + - @` llevan un apóstrofo delante, para que Excel no
  los ejecute como fórmula.
- **`leerArchivo()`**: lee el CSV de cualquier sistema. Detecta la codificación (UTF-8 con o sin BOM,
  Windows-1252, UTF-16) y el separador (`;`, tabulación o `,`: el que divide las primeras 20 filas en la
  misma cantidad de columnas), normaliza los finales de línea, lee celdas con saltos de línea entre
  comillas (`fgetcsv`), recorta espacios, salta filas en blanco y quita el apóstrofo de protección. Cada
  fila lleva su número como en Excel. Rechaza con un mensaje claro un archivo vacío, binario o un `.xlsx`.
- **`numero()`**, **`leerNumero()`**: acepta `1500`, `1500,50`, `1500.50`, `1.500`, `1.500,50`,
  `1,500.50` y `₡1 500`. Si hay coma y punto, el último es el decimal; `0.500` sigue siendo decimal.
- **`leerBooleano()`**: `si/sí/1/true/verdadero/x` y `no/0/false/falso`.

### `AsistenteService`
- **`pendiente()`**: `asistente_completado === '0'`.
- **`completar(Usuario $admin, array $datos)`**: guarda nombre, tema, papel y contraseña en una transacción
  y marca el asistente como completado. Falla si ya estaba completado.

### `LogoService`
- **`guardar(UploadedFile)`**: guarda en `storage/app/private/logo` con un nombre nuevo en cada subida
  (rompe la caché del navegador) y borra el anterior.
- **`eliminar()`**, **`rutaActual()`**: `basename()` impide que un valor manipulado apunte fuera de la carpeta.

### `ProcesoSegundoPlano`
- **`artisan(string $comando, string ...$argumentos)`**: lanza `php [-c php.ini] -d opcache.enable_cli=0
  artisan …` y vuelve de inmediato. En Windows con `start "" /B`; en Linux con `&`. Los argumentos van
  escapados con `escapeshellarg`. Usa el mismo `php.ini` que el servidor (para tener `pdo_sqlite`) y apaga
  OPcache, que en comandos cortos solo gastaría memoria.

## Modelos (`app/Models/`)

| Modelo | Tabla | Relaciones | Detalles |
|---|---|---|---|
| `Usuario` | `usuarios` | `turnos`, `ventas` | `Authenticatable` + `HasApiTokens`; `password` con cast `hashed` y oculto. |
| `ConfiguracionSistema` | `configuracion_sistema` | — | Clave/valor. |
| `Departamento` | `departamentos` | `productos` | |
| `Producto` | `productos` | `departamento`, `movimientosInventario` | `siguienteCodigoCortoDisponible()`. |
| `MovimientoInventario` | `movimientos_inventario` | `producto`, `usuario` | Sin `updated_at`. |
| `Cliente` | `clientes` | `ventas`, `movimientosCaja` | |
| `TurnoCaja` | `turnos_caja` | `usuario`, `ventas`, `movimientosCaja` | Fechas como `datetime`. |
| `MovimientoCaja` | `movimientos_caja` | `turno`, `usuario`, `cliente` | Sin `updated_at`. |
| `Venta` | `ventas` | `turno`, `usuario`, `cliente`, `anuladaPor`, `detalles`, `pagos` | |
| `DetalleVenta` | `detalle_ventas` | `venta`, `producto` | Sin timestamps. |
| `PagoVenta` | `pagos_venta` | `venta` | Sin timestamps. |

Los montos usan el cast `decimal:2` (llegan al JSON como texto, por ejemplo `"1500.00"`; el frontend los
convierte con `Number()`). Las consultas de alto volumen (catálogo, clientes, reportes) usan `DB::table` en
lugar de modelos, por rendimiento.

## Configuración (`backend/config/`)

Casi todo es la configuración estándar de Laravel 13. Lo propio de CajaPOS:

| Archivo | Cambio |
|---|---|
| `database.php` | SQLite con WAL, `synchronous=FULL`, `busy_timeout` 5000 y `transaction_mode` `IMMEDIATE`. |
| `sanctum.php` | `guard => []`, `expiration => 1200`, `last_used_at => false`. |
| `cors.php` | Solo orígenes locales de desarrollo, solo `api/*`. |
| `app.php` | Zona horaria `America/Costa_Rica` y locale `es` por defecto. |
| `auth.php` | El proveedor de usuarios usa el modelo `Usuario`. |

`cache.php`, `filesystems.php`, `hashing.php`, `logging.php`, `mail.php`, `queue.php`, `services.php` y
`session.php` son los de Laravel sin cambios relevantes (no determinado si alguno tiene ajustes menores
respecto a la plantilla). En la instalación de Windows, el `.env` lo genera el empaquetado (ver
[10](10-windows.md)).

## Otros archivos del backend

| Archivo | Qué es |
|---|---|
| `artisan` | CLI de Laravel. |
| `composer.json` / `composer.lock` | Dependencias: `laravel/framework` ^13, `laravel/sanctum` ^4; desarrollo: `laravel/pint`, `mockery`, `collision` y `phpunit` ^12. |
| `phpunit.xml` | Suite `Feature`, base en memoria (`:memory:`), `BCRYPT_ROUNDS=4`. |
| `pint.json` | Preset `laravel`, excluye las migraciones. |
| `.env.example` | Plantilla de desarrollo (`APP_NAME=CajaPOS`, `DB_CONNECTION=sqlite`, `APP_LOCALE=es`). |
| `.editorconfig`, `.gitattributes`, `.gitignore` | Estándar de Laravel; el `.gitignore` excluye además `*.sqlite*` e `impresion_silenciosa.activar`. |
| `database/.gitignore` | Excluye `*.sqlite*`. |
| `public/.htaccess` | El de Laravel, para Apache (no se usa con `php -S`). |
| `resources/views/.gitkeep` | Mantiene la carpeta, que `view:cache` necesita aunque no haya vistas. |
| `storage/**/.gitignore`, `bootstrap/cache/.gitignore` | Mantienen las carpetas vacías en git. |
