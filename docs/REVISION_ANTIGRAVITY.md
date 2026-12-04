# Auditoría completa de CajaPOS

- **Rama auditada:** `main` (`d772911`, etiqueta `v1.0.3`; incluye el merge de `revision/auditoria-completa`)
- **Alcance:** Auditoría de solo lectura (sin modificar archivos del proyecto ni ejecutar comandos que escriban artefactos).

---

## 1. Resumen del inventario revisado

- **Total de archivos rastreados por `git ls-files`:** 178 archivos.
- **Excluidos por reglas de inventario (imágenes e íconos `.png`, `.ico`, `.svg`):** 18 archivos.
- **Inventario auditable:** **160 archivos**.
- **Revisados completos (línea por línea):** **158 de 160 archivos** (todo el backend: controladores, middleware, servicios, modelos, proveedor, rutas, migraciones, seeder, configuración, idioma y pruebas; todo el frontend: `App.tsx`, `main.tsx`, `api/client.ts`, `PosContext.tsx`, tipos, utilidades, `theme.css`, todos los componentes y archivos de configuración; todos los scripts `.sh` y todos los scripts de `windows/`: `.vbs`, `.bat`, `.ps1`, `.iss`, `.ini`, `.php` y `.txt`; y la documentación raíz).
- **No revisados línea por línea (2 archivos):**
  - `backend/composer.lock` — archivo de bloqueo autogenerado por Composer.
  - `frontend/package-lock.json` — archivo de bloqueo autogenerado por npm.
- **Nota de verificación:** Los scripts de Windows (`windows/*.vbs`, `.bat`, `.ps1`, `.iss`) fueron auditados mediante lectura completa del código y análisis de flujo, sin ejecución en un equipo Windows; los puntos que dependen del entorno Windows se marcan explícitamente como **a confirmar**.

---

## 2. Hallazgos (ordenados de más grave a menos grave)

### 1. Condición de carrera al importar CSV de productos puede sobrescribir existencias de ventas recientes
- **Gravedad:** Alto
- **Archivo(s) y línea(s):** `backend/app/Services/ProductosCsvService.php:211-252` (líneas `213`, `220`, `241-250`)
- **Qué pasa y caso concreto:** `aplicar()` ejecuta `$this->analizar($contenido)` **fuera** de `DB::transaction()` (línea 213). Para productos existentes, `analizar()` guarda el `stock_actual` leído en ese instante dentro de `$valores['stock_actual']` (línea 299). Después, dentro de la transacción (líneas 241-250), vuelve a cargar el producto y calcula `$diferencia = $stock - (int) $producto->stock_actual`, registrando un ajuste en el kardex si es distinto de `0`. Como `cajapos:productos-csv aplicar` corre como proceso en segundo plano mientras el cajero sigue vendiendo:
  1. Un producto tiene `stock_actual = 10` cuando inicia `analizar()` sobre un catálogo grande.
  2. Antes de que comience `DB::transaction()`, el cajero vende 2 unidades (en BD queda `stock_actual = 8`).
  3. Entra la transacción de `aplicar()`: calcula `$diferencia = 10 - 8 = +2` y ejecuta `registrarMovimiento(..., 'ajuste', +2, 'Importación de productos CSV')`, **deshaciendo la venta en el inventario** pese a que el commit `d4d9a6a` buscaba impedir que el CSV toque existencias existentes.
- **Corrección propuesta:** En `ProductosCsvService::aplicar()`, eliminar el ajuste de stock en la rama `else` (`$diferencia = 0` para productos actualizados; solo registrar movimiento inicial en `crear`), y ejecutar el análisis/validación dentro de la transacción para evitar cambios concurrentes de departamentos o códigos.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No directamente una regla explícita, pero rompe la integridad de inventario del diseño concurrente en segundo plano.

---

### 2. Saldo a favor oculto tras anular un fiado abonado silencia deudas futuras y permite eliminar clientes
- **Gravedad:** Alto
- **Archivo(s) y línea(s):** `backend/app/Services/ClienteService.php:71-97` (línea `95`), `backend/app/Services/VentaService.php:271-273`, `backend/app/Http/Controllers/Api/ClienteController.php:47-53`, `frontend/src/components/ModuloClientes.tsx:368-378`
- **Qué pasa y caso concreto:** `ClienteService::recalcularSaldo()` calcula `$saldoReal = max(0, round($totalFiado + $totalPrestamos - $totalAbonos, 2))`. Si el cliente ya abonó una venta fiada y esta luego se anula, el libro queda con `totalFiado + totalPrestamos - totalAbonos < 0`, pero `saldo_deudor` se trunca a `0.00` y en toda la interfaz el cliente figura como **₡0 ("Al día")**, ocultando ese saldo a favor.
  1. Ana fía ₡10 000 y abona ₡10 000 (`saldo_deudor = 0`).
  2. Se anula la venta fiada. Como la pantalla muestra deuda `₡0`, el cajero devuelve los ₡10 000 en efectivo usando Salida (F8) —o simplemente desconoce el saldo a favor—.
  3. La semana siguiente Ana fía ₡10 000 nuevos: `recalcularSaldo()` suma `10 000 - 10 000 = 0`, así que **la nueva deuda de ₡10 000 desaparece silenciosamente** y la pantalla sigue mostrando "Al día".
  4. Además, `ClienteController::destroy()` (línea 49) solo bloquea si `saldo_deudor > 0`, permitiendo eliminar al cliente mientras mantiene saldo a favor en el libro.
- **Corrección propuesta:** Definir una política explícita: (a) impedir anular una venta a crédito si dejaría `totalFiado + totalPrestamos < totalAbonos` (o exigir/generar un movimiento de devolución explícito que salde el abono), o (b) si se desea soportar saldo a favor, almacenarlo y mostrarlo explícitamente en API y UI (`Saldo a favor: ₡X`) e impedir eliminar clientes con saldo distinto de cero.
- **Esfuerzo estimado:** Medio
- **¿Contradice `CLAUDE.md`?** No explícitamente; es un defecto de integridad contable en cuentas por cobrar.

---

### 3. `CsvService::leerNumero()` corrompe silenciosamente precios con formato `1,500.50`, `1,500` y `0.500`
- **Gravedad:** Alto
- **Archivo(s) y línea(s):** `backend/app/Services/CsvService.php:94-106`
- **Qué pasa y caso concreto:** `leerNumero()` aplica primero `preg_match('/^-?\d{1,3}(\.\d{3})+$/', $limpio)` (quita puntos) y luego `if (str_contains($limpio, ','))` (elimina todos los puntos y reemplaza la coma por punto).
  - Un CSV editado en Excel con formato de miles con coma y decimal con punto (muy común en Windows `en-US` y configuraciones regionales de Costa Rica):
    - `"1,500.50"` → `str_replace(['.', ','], ['', '.'], '1,500.50')` → `"1.50050"` → **`1.5005` (₡1,50 en vez de ₡1 500,50)**, sin reportar error en la vista previa.
    - `"1,500"` → **`1.5` (₡1,50 en vez de ₡1 500)**, sin reportar error.
    - `"0.500"` → coincide con `\d{1,3}(\.\d{3})+` → `"0500"` → **`500.0` (1000× mayor)**.
- **Corrección propuesta:**
  1. Cuando el texto contiene tanto `,` como `.`, tomar el **último** separador como decimal y quitar el otro (`1,500.50` → `1500.50`; `1.500,50` → `1500.50`).
  2. Restringir el primer dígito de la regex de miles a `[1-9]` (`/^-?[1-9]\d{0,2}(\.\d{3})+$/`) para que `0.500` no se trate como miles.
  3. Tratar `"1,500"` (coma seguida de exactamente 3 dígitos con parte entera `[1-9]\d{0,2}`) con una regla explícita (o rechazar como ambiguo en vista previa) en lugar de dividirlo entre 1 000 en silencio.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No directamente; afecta la integridad de precios en la importación CSV (sección "Datos y respaldos").

---

### 4. Respaldo en llave USB falla en silencio si la subcarpeta configurada aún no existe en la USB
- **Gravedad:** Alto
- **Archivo(s) y línea(s):** `backend/app/Services/BackupService.php:88-101` (líneas `93-97`), `frontend/src/components/ModuloConfiguracion.tsx:774`
- **Qué pasa y caso concreto:** El campo de ruta USB en Configuración sugiere `Ej: E:\Respaldos_CajaPOS`. Si el usuario conecta su USB (`E:\`) y configura `E:\Respaldos_CajaPOS` sin crear primero esa subcarpeta manualmente, `BackupService::generarRespaldo()` evalúa `File::isDirectory($rutaUsbDir)` (línea 93), obtiene `false` y omite la copia **sin crear la subcarpeta, sin registrar advertencia en `laravel.log` y sin marcar error**. El negocio puede operar meses pensando que hay copias en la USB cuando la unidad está vacía. Además, `File::copy()` (línea 94) escribe directamente al archivo final en la USB: si se desconecta la USB o se va la luz a mitad de copia, queda un `.sqlite` truncado en la llave.
- **Corrección propuesta:** Si `$rutaUsbDir` no existe, verificar si la raíz de la unidad montada (en Windows `substr($rutaUsbDir, 0, 3)`, ej. `E:\`) o el directorio padre montado existe y es escribible; en ese caso crear la subcarpeta con `File::makeDirectory($rutaUsbDir, 0755, true)`. Copiar primero a `.tmp` en la USB y renombrar al nombre definitivo. Registrar aviso en el log o en `ultimo_respaldo` cuando la USB configurada no esté disponible.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Sí — sección "Datos y respaldos": *"destino: carpeta local y, si está configurada y conectada, la USB"*.

---

### 5. Abonos de clientes pagados por SINPE Móvil o Tarjeta son invisibles en el Corte de Caja y en el tiquete de corte
- **Gravedad:** Alto
- **Archivo(s) y línea(s):** `backend/app/Services/TurnoCajaService.php:313-329`, `374-407`, `frontend/src/components/ModuloCorteReportes.tsx:260-265`, `602-644`, `frontend/src/utils/ticket.ts:255-276`
- **Qué pasa y caso concreto:** En `ModuloClientes.tsx:516-520` el cajero puede registrar abonos de clientes en `efectivo`, `sinpe` o `tarjeta`. Sin embargo:
  - `TurnoCajaService::construirBloquesResumen()` solo agrupa los movimientos en efectivo (para `gaveta_efectivo`) y no resume abonos en SINPE ni Tarjeta.
  - `ModuloCorteReportes.tsx:260-265` filtra `entradasLista` con `m.metodo_pago === 'efectivo'`, por lo que los abonos por SINPE o Tarjeta **no aparecen en la tabla "Entradas, salidas y anulaciones", ni en los totales del corte, ni en el tiquete térmico de corte** (aunque sí se guardan en BD y salen en el CSV del turno).
  - Caso concreto: Un cliente abona ₡15 000 por SINPE Móvil. Al revisar el corte del día contra la cuenta bancaria, al dueño le sobran ₡15 000 en SINPE que no figuran en ninguna sección del corte.
- **Corrección propuesta:** Incluir un resumen de abonos por método no-efectivo (`abonos_sinpe`, `abonos_tarjeta`) en `TurnoCajaService::construirBloquesResumen()` y en `generarHtmlCorte()`, y mostrar en `ModuloCorteReportes.tsx` también los movimientos no-efectivo con etiqueta de su método de pago (aclarando que no afectan la gaveta de efectivo).
- **Esfuerzo estimado:** Medio
- **¿Contradice `CLAUDE.md`?** No directamente; afecta la cuadratura del corte de caja.

---

### 6. Reporte de Proveedores descuadra los totales al excluir productos o proveedores eliminados
- **Gravedad:** Alto
- **Archivo(s) y línea(s):** `backend/app/Http/Controllers/Api/ReporteBackupController.php:89-124`, `frontend/src/components/ModuloProveedores.tsx:114-117`
- **Qué pasa y caso concreto:** En `ReporteBackupController::ventasPorPeriodo()`, `$resumenVentas` (línea 34) y `$porDepartamento` (línea 51) suman todas las ventas completadas del período sin filtrar por `activo`. En cambio, `$rankingProveedores` (líneas 89-96) solo carga `productos WHERE activo = true` y `departamentos WHERE activo = true`. Luego `ModuloProveedores.tsx:114-117` calcula los KPIs `Vendido`, `Ganancia` y `Unidades` sumando `rankingProveedores`.
  - Caso concreto: Se venden ₡40 000 de un producto durante la semana y luego se elimina ese producto del catálogo (pasa a `activo = false`). Al consultar Proveedores para esa semana, esos ₡40 000 desaparecen del total vendido, de la ganancia y del ranking, mostrando una cifra menor a la de `Corte > Reportes` para las mismas fechas.
- **Corrección propuesta:** En `ventasPorPeriodo()`, incluir en `$rankingProveedores` los productos y departamentos con ventas en el período aunque hoy tengan `activo = false` (p. ej. `where('activo', true)->orWhereIn('id', $ventasPorProducto->keys())`, y equivalente para departamentos), opcionalmente etiquetándolos como inactivos.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No explícitamente; es una inconsistencia entre reportes de ventas.

---

### 7. El cajero ve costos de compra y ganancia por unidad en Productos (contradice la regla del resto del sistema y lo afirmado en `REVISION_CLAUDE.md`)
- **Gravedad:** Alto
- **Archivo(s) y línea(s):** `frontend/src/components/ModuloProductosInventario.tsx:257`, `281`, `376-392`, `backend/app/Http/Controllers/Api/ProductoController.php:25`, `39`, `backend/app/Http/Controllers/Api/ReporteBackupController.php:51-178`, `backend/app/Services/TurnoCajaService.php:331-346`, `376`
- **Qué pasa y caso concreto:** `ModuloProveedores.tsx:111` y `ModuloCorteReportes.tsx:288` aplican la regla explícita `// La ganancia (costos del negocio) solo la ve el administrador`. Sin embargo:
  1. En `ModuloProductosInventario.tsx`, un usuario con rol `cajero` **ve la columna `Costo` (`precio_compra`) de todo el catálogo** (líneas 257 y 281), puede editarlo (línea 377) y ve el recuadro `Ganancia por unidad` con monto y porcentaje (líneas 385-392). (Esto desmiente lo indicado en `REVISION_CLAUDE.md:249`).
  2. A nivel API, `GET /productos`, `GET /reportes/ventas-periodo` y `GET /turnos/*/resumen` entregan `precio_compra`, `costo_total` y `ganancia` al cajero. Además, `routes/api.php:28-38` permite a un cajero crear, editar y eliminar productos, proveedores y ajustar inventario *(a confirmar si la escritura del catálogo por cajeros es intencional en la operación del negocio)*.
- **Corrección propuesta:** Ocultar `Costo`, el campo de costo y `Ganancia por unidad` en `ModuloProductosInventario.tsx` cuando `usuario?.rol !== 'admin'`, y omitir en el backend los campos de costo/ganancia cuando el usuario autenticado no sea `admin`. Confirmar si las mutaciones de catálogo (`POST/PUT/DELETE` de productos y proveedores) deben restringirse a `EnsureAdmin`.
- **Esfuerzo estimado:** Medio
- **¿Contradice `CLAUDE.md`?** Contradice la separación de roles `admin`/`cajero` aplicada en los demás módulos del propio código.

---

### 8. `empaquetar_windows.sh` no fuerza `PRAGMA wal_checkpoint(TRUNCATE)` antes de empaquetar `database.sqlite` para el instalador *(a confirmar en Windows)*
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `empaquetar_windows.sh:80-89`, `windows/CajaPOS_Setup.iss:66-69`
- **Qué pasa y caso concreto:** Al generar la base inicial, `empaquetar_windows.sh` corre `migrate` y `db:seed` con `journal_mode=WAL` (`config/database.php:42`). Luego `CajaPOS_Setup.iss` (líneas 66 y 68) excluye `\app\database\database.sqlite*` y solo incluye `database.sqlite` sin `-wal` ni `-shm`. Aunque SQLite suele hacer checkpoint al cerrar la última conexión, si quedara un `-wal` sin truncar al empaquetar, las tablas o el seeder quedarían incompletos en instalaciones nuevas.
- **Corrección propuesta:** Al terminar `db:seed` en `empaquetar_windows.sh`, ejecutar `php -r '$pdo = new PDO("sqlite:database/database.sqlite"); $pdo->exec("PRAGMA wal_checkpoint(TRUNCATE);");'` y verificar que no existan archivos `-wal`/`-shm` residuales.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Relacionado con "Datos y respaldos" (SQLite en modo WAL).

---

### 9. Recuperar un ticket en espera con un producto eliminado lo convierte silenciosamente en "Artículo Común"
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `frontend/src/components/ModuloVentas.tsx:428-445`
- **Qué pasa y caso concreto:** Al recuperar un ticket en espera (`recuperarTicketEspera()`):
  ```ts
  const prod = productos.find((p) => p.id === d.producto_id);
  ...
  producto_id: prod ? prod.id : null,
  codigo_barras: prod ? prod.codigo_barras : 'COMUN',
  ```
  Si el ticket contenía un producto de catálogo (`d.producto_id !== null`) que fue desactivado/eliminado antes de recuperarlo, `productos.find()` retorna `undefined` y la línea pasa silenciosamente a ser `Artículo Común` (`producto_id: null`, `controlar_stock: false`). Al cobrar, el servidor no bloquea la venta del producto desactivado (evadiendo la validación de `VentaService.php:95-99`) ni descuenta stock. Asimismo, si el producto sigue activo pero su stock bajó por debajo de `d.cantidad`, se carga la cantidad excedida sin avisar hasta que falla el cobro con HTTP 422.
- **Corrección propuesta:** Comprobar si `d.producto_id !== null && !prod`: en ese caso no convertirlo en `COMUN`, sino omitirlo y mostrar un aviso claro al cajero indicando qué artículo ya no está disponible. Si `prod` existe con `controlar_stock` y `stock_actual < cant`, ajustar al disponible (u omitir si es 0) y avisar.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No directamente; evade la regla de negocio del propio backend sobre productos desactivados.

---

### 10. Si falla `recargarCatalogos()` al ingresar o restaurar sesión, la app entra con catálogos vacíos y sin mostrar error
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `frontend/src/context/PosContext.tsx:225-246`, `267-290` (líneas `275-286`), `frontend/src/components/LoginTurnoModal.tsx:111-116`
- **Qué pasa y caso concreto:** `recargarCatalogos()` captura cualquier error de red/timeout y devuelve `undefined` (línea 244).
  - En `PosContext.tsx:277-285`, al restaurar sesión solo pregunta `if (turnoAbierto === null)`. Cuando `turnoAbierto === undefined`, entra al `else`, establece `usuario` con `productos = []`, `clientes = []`, `configuracion = {}` y `turno = null`, y salta `setDecidirTurno(true)`: el usuario cae en "Abrir turno" aunque ya haya un turno abierto en el servidor.
  - En `LoginTurnoModal.tsx:113-115`, si `POST /auth/login` responde 200 pero falla una de las 5 peticiones de `recargarCatalogos()`, llama a `setUsuario(res.data.usuario)` igualmente sin mostrar ningún error, dejando la pantalla de ventas sin productos ni configuración.
- **Corrección propuesta:** Verificar explícitamente `turnoAbierto === undefined`: en `handleLogin`, mostrar un mensaje de error y no completar el ingreso (permitiendo reintentar); en `inicializarSesion`, no marcar sesión activa con catálogos vacíos y ofrecer reintento o volver al login con aviso.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No directamente; afecta la confiabilidad ante fallos de red/arranque en frío.

---

### 11. `ProcesoSegundoPlano` no desactiva OPcache en CLI en Windows, desperdiciando 48–96 MB de RAM en PCs de 4 GB
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `backend/app/Services/ProcesoSegundoPlano.php:12-31`, `windows/php-cajapos.ini:30-33`
- **Qué pasa y caso concreto:** `windows/php-cajapos.ini` define `opcache.enable_cli=1` y `opcache.memory_consumption=48` (para `php -S`). Por eso `Iniciar_CajaPOS.vbs:95` y `actualizar_cajapos.ps1:224` pasan `-d opcache.enable_cli=0` en comandos cortos de `artisan`. Sin embargo, `ProcesoSegundoPlano::artisan()` solo pasa `-c php-cajapos.ini` sin desactivar OPcache CLI. Al cerrar un turno, `TurnoCajaController::cerrar()` lanza 2 procesos simultáneos (`cajapos:respaldo` y `cajapos:reporte-turno`), reservando 96 MB extra de RAM para comandos que terminan en 1–2 segundos.
- **Corrección propuesta:** Agregar `'-d opcache.enable_cli=0'` en `ProcesoSegundoPlano::artisan()` cuando se ejecuta el proceso hijo.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Sí — Restricción 2: *"Hardware modesto. Windows 11, desde 4 GB de RAM"*.

---

### 12. El actualizador (`actualizar_cajapos.ps1`) no detiene ni espera procesos `artisan` en segundo plano antes de respaldar la BD *(a confirmar en Windows)*
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `windows/actualizacion/actualizar_cajapos.ps1:148-161`, `181-205`
- **Qué pasa y caso concreto:** `Detener-CajaPOS` únicamente detiene procesos `php.exe` cuya línea de comandos contiene `127.0.0.1:8000`. Si el usuario cerró un turno justo antes de ejecutar `Actualizar_CajaPOS.bat`, los procesos `php.exe ... artisan cajapos:respaldo` o `cajapos:productos-csv` pueden seguir corriendo y escribiendo en `database.sqlite` / `-wal` durante la verificación (paso 2) y el respaldo con `robocopy` (paso 3), arriesgando archivos bloqueados o un respaldo inconsistente.
- **Corrección propuesta:** En `Detener-CajaPOS`, buscar también procesos `php.exe` cuyo `CommandLine` apunte a `$Destino` (ej. `*artisan*`), darles unos segundos para terminar limpiamente y, si siguen activos, cerrarlos antes de respaldar.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No directamente; afecta la seguridad de los datos al actualizar.

---

### 13. Validación de rutas en `actualizarConfiguracion` bloquea `C:\Users\Public\...` y guarda cambios a medias al fallar
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `backend/app/Http/Controllers/Api/UsuarioConfigController.php:358-389` (líneas `370-378`)
- **Qué pasa y caso concreto:**
  1. La regla `str_contains($rutaNorm, '/public')` rechaza cualquier ruta con `/public`, incluyendo `C:\Users\Public\Respaldos_CajaPOS` (carpeta estándar de Windows). A la vez, permite rutas relativas (como `respaldos`), que bajo `cwd = C:\CajaPOS\php` en Windows crearían carpetas dentro de `php\`.
  2. El bucle `foreach` persiste cada clave con `updateOrCreate()` fuera de `DB::transaction()`. Si la primera clave (`nombre_negocio`) es válida y la cuarta (`ruta_respaldo_local`) dispara `ValidationException` (línea 375), las tres primeras quedan guardadas en BD aunque el servidor devuelva HTTP 422.
- **Corrección propuesta:** Validar todas las claves antes de escribir y envolver los `updateOrCreate()` en `DB::transaction()`. Reemplazar `str_contains($rutaNorm, '/public')` por una verificación real contra `public_path()` (resolviendo también padres cuando el destino aún no existe) y rechazar rutas relativas.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No directamente; rompe atomicidad de guardado y usabilidad en Windows.

---

### 14. Desactivar clientes o usuarios por `PUT` evade validaciones de deuda, turno abierto y cierre de sesión
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `backend/app/Http/Controllers/Api/ClienteController.php:34-45`, `backend/app/Http/Controllers/Api/UsuarioConfigController.php:249-285` (líneas `260-282`)
- **Qué pasa y caso concreto:**
  1. `ClienteController::destroy()` (línea 49) impide eliminar/desactivar a un cliente con `saldo_deudor > 0`, pero `ClienteController::update()` (línea 40) acepta `activo: false` sin verificar deuda, dejando un cliente con deuda oculto del catálogo.
  2. `UsuarioConfigController::actualizarUsuario()` no impide desactivar a un usuario con turno abierto (a diferencia de `eliminarUsuario()` en línea 304). Además, si existen dos administradores y uno se desactiva a sí mismo vía `PUT`, la línea 281 excluye su propio token de la revocación y `auth:sanctum` no comprueba `$usuario->activo`, permitiéndole seguir operando estando inactivo.
- **Corrección propuesta:** En `ClienteController::update()`, rechazar `activo = false` si `saldo_deudor > 0`. En `UsuarioConfigController::actualizarUsuario()`, impedir que un usuario se desactive a sí mismo o desactivar a alguien con turno abierto, y revocar todos los tokens cuando `activo` pasa a `false` (o rechazar usuarios inactivos en middleware).
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No directamente; es un hueco de integridad y autorización en la API.

---

### 15. `crearUsuario` / `actualizarUsuario` permiten duplicados por mayúsculas o espacios que impiden iniciar sesión
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `backend/app/Http/Controllers/Api/UsuarioConfigController.php:95-97`, `236-258`, `frontend/src/components/ModuloConfiguracion.tsx:223`
- **Qué pasa y caso concreto:** `login()` (líneas 95-97) hace `trim($datos['username'])` y busca por `LOWER(username)`. En cambio, `crearUsuario()` y `actualizarUsuario()` no recortan espacios y usan `unique:usuarios,username`, que en SQLite distingue mayúsculas de minúsculas.
  - Si el admin crea un cajero escribiendo `" maria "` (con un espacio accidental en `ModuloConfiguracion.tsx:223`), en BD se guarda `" maria "`. Cuando María intenta entrar, `login()` busca `"maria"` y falla siempre con `"No existe el usuario"`.
  - También permite crear `"Admin"` junto a `"admin"`, haciendo ambiguo el inicio de sesión.
- **Corrección propuesta:** Aplicar `trim()` a `username` (y `nombre`) antes de validar, comprobar unicidad sobre `LOWER(username)` en `crearUsuario()` y `actualizarUsuario()`, y aplicar `.trim()` en `ModuloConfiguracion.tsx:223`.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No.

---

### 16. `ModuloConfiguracion`: campos con `||` impiden vaciar valores y muestran un límite de crédito falso
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `frontend/src/components/ModuloConfiguracion.tsx:509`, `513`, `605`, `619`, `629`, `639`, `685`
- **Qué pasa y caso concreto:** Varios inputs usan `||` en vez de `??`:
  - En una instalación nueva, `limite_credito_default` no está en `DatabaseSeeder.php`, por lo que `ModuloClientes.tsx:69` y `ModuloVentas.tsx:91` operan con `0` (**sin límite**). Sin embargo, `ModuloConfiguracion.tsx:619` muestra `value={formConfig['limite_credito_default'] || '25000'}`: el administrador ve `25000` creyendo que hay límite activo, y si borra el texto para dejarlo vacío, vuelve a aparecer `25000` de inmediato.
  - Lo mismo impide borrar completamente el campo en `fondo_inicial_sugerido` (línea 629) y `mensaje_ticket` (línea 605).
- **Corrección propuesta:** Cambiar `||` por `?? ''` (usando `placeholder` para los valores sugeridos o sembrando explícitamente el valor por defecto en `DatabaseSeeder.php` si aplica).
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No.

---

### 17. `ModuloConfiguracion`: subir o quitar el logo activa "Hay cambios sin guardar" de forma permanente
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `frontend/src/components/ModuloConfiguracion.tsx:92`, `135`, `167-169`, `181-183`
- **Qué pasa y caso concreto:** `formConfig` se inicializa una vez con `configuracion` (línea 92). Al subir o quitar el logo, `recargarCatalogos()` actualiza `configuracion['logo_archivo']` en el contexto, pero `formConfig['logo_archivo']` queda con el valor viejo. Como `hayCambios` (línea 135) compara todas las llaves de `formConfig` contra `configuracion` y `PUT /configuracion` ignora `logo_archivo` (no es clave editable), el aviso "Hay cambios sin guardar" aparece justo después de subir el logo y **no desaparece ni al pulsar "Guardar cambios"**, pidiendo confirmar descarte al cambiar de sección.
- **Corrección propuesta:** En `hayCambios`, comparar únicamente las claves editables del formulario (excluyendo `logo_archivo`, `ultimo_respaldo`, `ultimo_respaldo_diario` y `asistente_completado`), y sincronizar `formConfig` con `res` tras guardar o cambiar el logo.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No.

---

### 18. El tiquete de corte al cerrar turno en `ModuloCorteReportes` puede mezclar cifras viejas con el arqueo real
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `frontend/src/components/ModuloCorteReportes.tsx:222-245` (línea `239`)
- **Qué pasa y caso concreto:** Si el cajero entra a `Corte`, pasan varios minutos (o se hace otro movimiento) y cierra el turno escribiendo el monto manual en "Contado" sin pulsar "Actualizar" ni desplegar el conteo de billetes, `resumen` en estado sigue con `ventas_totales` y `gaveta_efectivo` anteriores. Al cerrar, la línea 239 combina el `resumen` viejo con `res.data.turno` nuevo (`total_efectivo_contado`, `diferencia_arqueo`), imprimiendo un tiquete donde `Esperado en caja` no cuadra con `Contado` y `Sobrante/Faltante`.
- **Corrección propuesta:** Antes de imprimir en `cerrarTurnoDefinitivo()`, obtener el resumen definitivo del turno ya cerrado (`GET /turnos/${turno.id}/resumen`) —o al menos sincronizar `gaveta_efectivo.efectivo_esperado` con `res.data.turno.total_efectivo_esperado`—.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No.

---

### 19. `PosContext`: `aplicarStockActualizado` llama a `setCarrito` dentro del updater de `setProductos`
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `frontend/src/context/PosContext.tsx:250-258`
- **Qué pasa y caso concreto:** `aplicarStockActualizado()` invoca `sincronizarCarritoConProductos(siguiente)` —que llama a `setCarrito(...)`— dentro de la función updater de `setProductos((prev) => ...)`. En React 19 (con `<StrictMode>` activo en `main.tsx:14`), los updaters deben ser puros porque React puede ejecutarlos dos veces o reintentarlos, provocando efectos secundarios repetidos o advertencias de actualización durante el render.
- **Corrección propuesta:** Actualizar `productos` y `carrito` en llamadas separadas (aplicando el mapa `porId` directamente sobre `carritoRef.current` fuera del updater de `setProductos`).
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No.

---

### 20. Polling sin cancelación al desmontar y catálogo desactualizado al retomar importación en `ProductosCsv` y `ModuloConfiguracion`
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `frontend/src/components/ProductosCsv.tsx:41-49`, `58-97`, `frontend/src/components/ModuloConfiguracion.tsx:305-327`
- **Qué pasa y caso concreto:**
  1. En `ProductosCsv.tsx:86-91`, si el administrador inicia `Aplicar cambios`, cambia a otra pantalla y regresa mientras aún corre, el `useEffect` retoma `esperarTarea()` pero al completarse **no llama a `recargarCatalogos()`**, dejando los precios/productos nuevos sin reflejar en el catálogo en memoria de Ventas.
  2. Ni `esperarTarea()` (hasta 84 segundos de polling cada 700 ms) ni `dispararBackupManual()` (15 segundos cada 1,5 s) se cancelan cuando el usuario sale de Ajustes: siguen disparando peticiones `GET` al servidor `php -S` de un solo hilo mientras el cajero ya volvió a cobrar.
- **Corrección propuesta:** Pasar un `AbortSignal` o bandera de montaje para cortar los ciclos de polling en el `cleanup` del efecto/desmontaje, y llamar a `recargarCatalogos()` cuando la tarea retomada en `ProductosCsv` sea `aplicar` en estado `listo`.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Restricción 3 (evitar peticiones innecesarias sobre `php -S` de un solo hilo mientras se vende).

---

### 21. Scripts de Windows: `taskkill` global en `Detener_CajaPOS.bat`, contador `FALLOS` acumulativo en el supervisor y limpieza incompleta en `CajaPOS_Setup.iss` *(a confirmar en Windows)*
- **Gravedad:** Medio
- **Archivo(s) y línea(s):** `windows/Detener_CajaPOS.bat:5-6`, `windows/Iniciar_CajaPOS.vbs:181-194`, `windows/CajaPOS_Setup.iss:66`, `empaquetar_windows.sh:83`
- **Qué pasa y caso concreto:** *(Los dos primeros ya aparecían como riesgos abiertos en `REVISION_CLAUDE.md` y se confirman en el código)*:
  1. `Detener_CajaPOS.bat:6`: si PowerShell devuelve error, `taskkill /F /IM php.exe` cierra todos los `php.exe` del equipo (contradice el comentario de la línea 2).
  2. `Iniciar_CajaPOS.vbs:181-194`: en `cajapos_supervisor.cmd`, `FALLOS` nunca se reinicia a `0`; 5 reinicios espaciados a lo largo de varios días detienen el servidor definitivamente hasta reabrir manualmente.
  3. `CajaPOS_Setup.iss:66`: al reinstalar/actualizar con el `.exe` sobre una instalación existente, no elimina archivos antiguos de `app\public\assets\` ni de `app\vendor\` (a diferencia de `actualizar_cajapos.ps1` que usa `/MIR`), acumulando bundles viejos.
  4. `empaquetar_windows.sh:83`: genera una única `APP_KEY` por compilación compartida entre todas las PCs que usen ese instalador.
- **Corrección propuesta:** (1) Limitar el respaldo de `Detener_CajaPOS.bat` o filtrar por ruta/puerto con `wmic`/`netstat` sin matar otros PHP. (2) Reiniciar `FALLOS=0` en el supervisor si PHP corrió más de 60 s. (3) Añadir `[InstallDelete]` para `{app}\app\public\assets\*` en `CajaPOS_Setup.iss`. (4) Generar `APP_KEY` en el primer arranque si viene vacía.
- **Esfuerzo estimado:** Medio
- **¿Contradice `CLAUDE.md`?** No directamente; mejora la confiabilidad en Windows.

---

### 22. Botón cerrar (`X`) casi invisible en modo oscuro en los modales de "Ventas del día" y "Editar usuario"
- **Gravedad:** Bajo
- **Archivo(s) y línea(s):** `frontend/src/theme.css:522-524`, `frontend/src/components/ModuloVentas.tsx:817`, `822`, `frontend/src/components/ModuloConfiguracion.tsx:833`, `835`
- **Qué pasa y caso concreto:** `.modal-header` usa fondo oscuro en modo `dark` (`var(--color-tarjeta)`), pero estos dos modales aún tienen `btn-close-white`. La regla `.modal-header .btn-close-white { filter: none; }` en `theme.css:522` anula el filtro de inversión de Bootstrap en modo oscuro y deja el ícono `X` negro sobre fondo oscuro.
- **Corrección propuesta:** Quitar `bg-primary text-white` y `btn-close-white` en ambos modales (usar `.btn-close` estándar como en el resto del sistema) y eliminar la regla `.modal-header .btn-close-white` de `theme.css`.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Sí — sección "Identidad visual propia": *"Se mantiene legible y usable ... con los 8 temas en modo claro y oscuro"*.

---

### 23. Errores de validación ocultos detrás de los modales "Nuevo cliente" y "Editar usuario"
- **Gravedad:** Bajo
- **Archivo(s) y línea(s):** `frontend/src/components/ModuloClientes.tsx:135-152`, `428-456`, `frontend/src/components/ModuloConfiguracion.tsx:278-303`, `829-879`
- **Qué pasa y caso concreto:** Cuando `guardarCliente()` o `guardarEdicionUsuario()` reciben un error (por ejemplo, usuario ya existente o contraseña menor a 4 caracteres), muestran el mensaje en el alerta de la página principal mientras el modal sigue abierto encima con velo opaco, ocultando el error al operador.
- **Corrección propuesta:** Agregar un estado de error propio dentro de cada modal y renderizarlo en su `modal-body` (como ya hace `modalOperacion` en `ModuloClientes.tsx:472`).
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No.

---

### 24. Detalles de estado, validación y teclado en `ModuloVentas`, `ModuloProductosInventario` y `LoginTurnoModal`
- **Gravedad:** Bajo
- **Archivo(s) y línea(s):**
  - `frontend/src/components/ModuloVentas.tsx:262-274`, `484`, `1224`
  - `frontend/src/components/ModuloProductosInventario.tsx:121-131`, `301-306`, `434-523`
  - `frontend/src/components/ModuloClientes.tsx:428-548`
  - `frontend/src/components/ModuloConfiguracion.tsx:829-879`
  - `frontend/src/components/LoginTurnoModal.tsx:35-50`, `131-135`, `497`
  - `backend/app/Services/VentaService.php:65`, `150-152`
- **Qué pasa y casos concretos:**
  1. **Entrada/Salida (F7/F8):** `abrirMovimientoCaja()` no limpia `movMonto` ni `movConcepto`; si se cancela una Entrada a medio escribir y se abre Salida, conserva los datos previos. Además el input `movMonto` (`ModuloVentas.tsx:1224`) carece de `step="any"`, impidiendo registrar céntimos aunque el backend los acepta.
  2. **Escape al anular y en otros modales:** En `ModuloVentas.tsx:484`, `Esc` cierra `modalVentasDia` aunque `anulandoId !== null` (el botón Cerrar está deshabilitado). Por otro lado, los modales de `ModuloProductosInventario` (`prodAjuste`, `modalKardex`), `ModuloClientes` (`modalCliente`, `modalOperacion`) y `ModuloConfiguracion` (`editandoUsuario`) no responden a `Esc`.
  3. **Ajuste de stock:** En `ModuloProductosInventario.tsx:301-306`, al abrir el modal de stock no se reinicia `tipoMov` a `'entrada'`; si antes registró una `merma`, al abrir otro producto queda preseleccionada `merma`.
  4. **Ticket en espera de ayer re-guardado hoy:** Si un ticket `en_espera` de ayer se recupera hoy y se vuelve a poner `en_espera` hoy, `VentaService.php:65` le asigna el `numero_dia` de hoy, pero la línea 150 solo actualiza `created_at` cuando `$estado === 'completada'`, dejando `created_at` de ayer con `numero_dia` de hoy (duplicando el `#1` de ayer).
  5. **Pie del login y fallo de consulta de efectivo:** En `LoginTurnoModal.tsx:35-50`, `ultimoCierre` solo se consulta tras iniciar sesión (`!!usuario && !turno`), porque `PosContext.tsx:293-296` descarta `pubRes.data.ultimo_cierre`; así, antes del login nunca se muestra el último cierre previsto en la línea 497. Además, si falla `GET /turnos/{id}/efectivo` en `iniciarCierreParaTurnoNuevo()` (línea 134), `efectivoEsperado` queda en `null` mostrando `"Consultando..."` indefinidamente sin avisar del error.
- **Corrección propuesta:** Limpiar `movMonto`/`movConcepto` y añadir `step="any"` en F7/F8; bloquear `Esc` cuando `anulandoId !== null` y añadir soporte de `Esc` a los modales faltantes; reiniciar `tipoMov` a `'entrada'` al abrir `prodAjuste`; actualizar `created_at` en `VentaService` también si cambió de día al re-guardar `en_espera`; conservar `ultimo_cierre` desde `/sistema/publico` en `PosContext` y mostrar error si falla la consulta de efectivo.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Parcialmente — sección "Identidad visual propia": *"mismas funciones, atajos de teclado (F1–F12, Enter, Esc)"*.

---

### 25. Mensajes de validación en inglés para `confirmed`, `file`, `mimes` y `max.file`
- **Gravedad:** Bajo
- **Archivo(s) y línea(s):** `backend/lang/es/validation.php:1-60`, `backend/app/Http/Controllers/Api/UsuarioConfigController.php:158`, `182`, `backend/app/Http/Controllers/Api/ProductoCsvController.php:33`
- **Qué pasa y caso concreto:** Faltan las traducciones de `confirmed`, `file`, `mimes` y `max.file` en `backend/lang/es/validation.php`. Si el cliente envía `password_confirmation` distinta a `POST /api/sistema/asistente`, Laravel responde en inglés (`"The contraseña field confirmation does not match."`).
- **Corrección propuesta:** Agregar las cuatro entradas en español en `backend/lang/es/validation.php`.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Sí — sección "Convenciones": *"interfaz en español"*.

---

### 26. Configuraciones muertas sin efecto (incluidos restos de facturación electrónica), licencia MIT en `composer.json` y archivos de plantilla sin uso
- **Gravedad:** Bajo
- **Archivo(s) y línea(s):**
  - `frontend/src/components/ModuloConfiguracion.tsx:503-517` (`folio_sucursal`, `folio_terminal`), `634-642` (`simbolo_moneda`), `644-649` (`unidades`), `684-686` (`nombre_impresora`), `745-763` (`abrir_cajon_automatico`)
  - `backend/app/Http/Controllers/Api/UsuarioConfigController.php:27`, `29`, `34`, `35`, `44`, `45`
  - `backend/database/seeders/DatabaseSeeder.php:31`, `33`, `37`
  - `backend/app/Http/Controllers/Api/ProductoController.php:29-32` (`bajo_stock` filtra `<= 0` en lugar de `<= stock_minimo` y nadie lo invoca)
  - `backend/composer.json:7`, `41-42` (`"license": "MIT"` y `scripts.setup` llama `npm install`/`npm run build` dentro de `backend/`, donde `package.json` fue borrado)
  - Activos sin uso de la plantilla de Vite: `frontend/src/assets/hero.png`, `frontend/src/assets/react.svg`, `frontend/src/assets/vite.svg`, `frontend/public/icons.svg`, `frontend/public/favicon.svg` (estos últimos 2 se copian al `public/` del instalador)
  - Resto de "PanPOS": únicamente el nombre de archivo de la migración ya publicada `backend/database/migrations/2026_11_20_000001_add_performance_indexes_to_panpos.php` (**no** debe renombrarse por la regla de `CLAUDE.md` de no editar migraciones publicadas).
- **Qué pasa y caso concreto:** El administrador puede editar "Sucursal (3 dígitos)", "Terminal / Caja (5 dígitos)" (restos de facturación electrónica de Hacienda), "Símbolo Monetario", "Nombre de la Impresora" o el interruptor "Abrir la gaveta al imprimir el tiquete", pero ninguna de esas claves se lee en todo el proyecto (`₡` está fijo y la impresión usa siempre la impresora predeterminada de Windows). `modulo_inventario_activo` se siembra pero tampoco se lee ni se muestra. Además `backend/composer.json` declara licencia MIT y su script `setup` falla al no existir `backend/package.json`.
- **Corrección propuesta:** Quitar las secciones/claves sin efecto (`folio_sucursal`, `folio_terminal`, `modulo_inventario_activo`, `nombre_impresora`, el switch `abrir_cajon_automatico` manteniendo solo la nota informativa) y decidir si `simbolo_moneda` se usa o se retira; cambiar `"license"` en `backend/composer.json` a `"proprietary"` y quitar los pasos `npm` rotos; borrar los 5 activos de plantilla sin uso de `frontend/`.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** Sí — Restricción 6 (*"Fuera de alcance: facturación electrónica de Hacienda"*) y sección "Repositorio" (*"sin licencia de código abierto (todos los derechos reservados)"*).

---

### 27. Mejoras de robustez, precisión decimal y rendimiento menor
- **Gravedad:** Mejora
- **Archivo(s) y línea(s):**
  - `backend/app/Services/LogoService.php:25-36` (`putFileAs` puede devolver `false` con `throw => false` en `config/filesystems.php:37`; no se verifica antes de guardar en BD y borrar el logo anterior)
  - `backend/app/Http/Controllers/Api/ProductoController.php:59`, `102`, `129-132` y `DepartamentoController.php:43` (`destroy` borra movimientos y producto fuera de transacción; `store`/`update` permiten asociar un producto a un departamento inactivo y `PUT /departamentos/{id}` permite desactivar un departamento con productos activos)
  - `backend/app/Http/Controllers/Api/ClienteController.php:75-78` (`estadoCuenta()` no filtra `movimientosCaja()` por `tipo IN ('prestamo_cliente', 'abono_cliente')`, así que un `entrada`/`salida` que llegara con `cliente_id` por API aparecería en su estado de cuenta)
  - `backend/app/Services/BackupService.php:113` (`glob()` falla si la ruta de respaldos contiene `[` o `]`)
  - `backend/app/Services/TurnoCajaService.php:421-427`, `368-372` y `ReporteBackupController.php:196-200` (tickets `en_espera` descartados al cerrar turno se cuentan en el total de `anulaciones` junto a ventas cobradas anuladas; a confirmar si conviene separarlos para auditoría de caja)
  - `frontend/src/components/CuadreCaja.tsx:9`, `ModuloCorteReportes.tsx:186`, `ModuloVentas.tsx:1112` (restas de punto flotante sin redondear a 2 decimales pueden mostrar artefactos como `0,19999999999993`)
  - `frontend/src/components/AsistenteInicial.tsx:129` (si el usuario escribe solo espacios en el Paso 1, avanza hasta el Paso 5 antes de recibir el error 422 del servidor)
  - `frontend/src/components/ModuloProveedores.tsx:272-276` (`productos.filter(...)` dentro de `.map()` corre en `O(D × P)` en cada pulsación de tecla al administrar proveedores)
  - `frontend/src/components/ModuloConfiguracion.tsx:561`, `572` (dice "barra superior" en vez de "barra lateral")
- **Corrección propuesta:** Verificar el retorno de `putFileAs()`; envolver `ProductoController::destroy()` en transacción y validar departamentos activos; redondear diferencias con `Math.round(... * 100) / 100`; validar `nombre.trim()` al salir del Paso 1 del asistente; precalcular conteos por departamento con `useMemo`; y reemplazar `glob()` por `File::files()` filtrado por prefijo/sufijo.
- **Esfuerzo estimado:** Bajo
- **¿Contradice `CLAUDE.md`?** No.

---

## 3. Problemas introducidos o dejados incompletos por los cambios recientes de la otra IA

*(Nota: la rama `revision/auditoria-completa` ya fue integrada en `main` bajo la etiqueta `v1.0.3`, por lo que `git log main..HEAD` está vacío; se revisaron todos los commits recientes entre `v1.0.0` (`518d1a8`) y `v1.0.3` (`d772911`)).*

1. **Commit `d4d9a6a` (`fix(backend): importar CSV no reemplaza las existencias de productos existentes`):**
   - Corrigió `validarFila()` para ignorar `stock_actual` del CSV en productos existentes, pero **dejó el cálculo `$diferencia = $stock - (int) $producto->stock_actual` en `ProductosCsvService::aplicar()` (línea 244)** y mantuvo `analizar()` fuera de la transacción (línea 213). Esto deja abierta la condición de carrera del **Hallazgo #1**, donde una venta concurrente durante la importación se revierte con un ajuste positivo.
2. **Commit `a7922dd` (`fix(backend): leer "1.500" como mil quinientos al importar CSV`):**
   - La regex agregada en `CsvService::leerNumero()` (`/^-?\d{1,3}(\.\d{3})+$/`) introdujo el caso erróneo **`"0.500"` → `500.0`** (1000× mayor) y dejó sin resolver **`"1,500.50"` → `1.5005`** y **`"1,500"` → `1.5`** (1000× menor) (**Hallazgo #3**).
3. **Commit `688b18d` (`chore(backend): quitar restos del esqueleto de Laravel sin uso`):**
   - Eliminó `backend/package.json` y `backend/vite.config.js`, pero **dejó las llamadas a `npm install --ignore-scripts` y `npm run build` dentro de `backend/composer.json` (`scripts.setup`, líneas 41-42)**, dejando roto ese script (**Hallazgo #26**).
4. **Commit `ee14e4f` (`fix(backend): calcular la deuda del cliente con una sola regla`):**
   - Centralizó `ClienteService::recalcularSaldo()` con `max(0, fiado + prestamo - abono)` e incluso añadió la prueba `FlujosCajaTest::test_la_deuda_se_calcula_igual_venga_de_fiado_abono_o_prestamo` asumiendo "saldo a favor", pero **dejó ese saldo a favor completamente oculto en la BD (`0.00`) y en la UI**, provocando el problema contable del **Hallazgo #2**.
5. **Commit `3684c4a` (`fix(frontend): tickets en espera y edición de productos sin perder datos`):**
   - Al actualizar `recuperarTicketEspera()` en `ModuloVentas.tsx:428-445` para usar el precio vigente del catálogo, mantuvo la conversión de productos eliminados en `Artículo Común` (`producto_id: null`, `codigo_barras: 'COMUN'`), permitiendo vender artículos desactivados sin aviso (**Hallazgo #9**).
6. **Commit `c6c3e90` (`perf(backend): reporte por periodo sin modelos Eloquent ni sortBy`):**
   - Al reescribir el ordenamiento en `ReporteBackupController.php:162`, el `usort` tras agregar `Artículo Común` perdió el desempate alfabético por `departamento` (a diferencia de la línea 124), y se conservó el filtro `activo = true` que omite ventas de productos/proveedores eliminados (**Hallazgo #6**).
7. **Inexactitud en `REVISION_CLAUDE.md` (commit `cb1df36`):**
   - La línea 249 de `REVISION_CLAUDE.md` afirma que *"la interfaz solo oculta la ganancia"* a los cajeros respecto a `precio_compra`, pero en `ModuloProductosInventario.tsx:257, 281, 385-392` los cajeros ven tanto `Costo` como `Ganancia por unidad` (**Hallazgo #7**).
