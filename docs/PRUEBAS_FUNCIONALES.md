# Pruebas funcionales de CajaPOS

Inventario de todo lo que la caja permite hacer (sacado del **código**, no de la documentación) y el catálogo
de situaciones que se prueban, con la prueba automática que cubre cada una.

## Cómo correr las pruebas

```sh
cd backend && php artisan test     # pruebas de feature (base SQLite en memoria)
cd frontend && npm run e2e         # punta a punta con Playwright (Chromium)
npm run lint && npm run build
```

**Punta a punta (`frontend/e2e`)**: Playwright es solo dependencia de desarrollo; no entra al build ni al
instalador. `npm run e2e`:

- levanta el backend real con `php -S` (como en la caja, un hilo) en `127.0.0.1:8181`, con una base SQLite de
  prueba que se recrea en cada archivo (`e2e/preparar_base.php`) y su propio `storage` (`LARAVEL_STORAGE_PATH`);
- compila la interfaz (`npm run build`) y la sirve con `vite preview` en `127.0.0.1:4181`, con `/api` hacia ese
  backend (mismo origen, como en producción);
- respaldos, reportes, Excel y la "USB" de prueba quedan en `frontend/e2e/.tmp` (fuera de git), nunca en las
  carpetas de CajaPOS.

Chromium: el de `CAJAPOS_E2E_CHROMIUM`, o `/snap/bin/chromium` si existe, o el de Playwright
(`npx playwright install chromium`).

**Códigos de prueba**: `B:` prueba del backend (`backend/tests/Feature/Archivo.php`, método `test_…`);
`E:` prueba punta a punta (`frontend/e2e/archivo.spec.ts`, por su código `S-…`).

---

## 1. Inventario

### 1.1 Pantallas, elemento por elemento

Cada fila es un elemento de la pantalla (botón, campo, filtro, pestaña o ventana) con la prueba que cubre cada
tipo de situación. **N** normal · **L** límites (vacío, cero, negativos, muy grandes, textos largos, tildes,
ñ, comillas, espacios, repetidos) · **E** errores (servidor que no responde = `RED`, doble clic/Enter,
datos inválidos, registro eliminado o desactivado) · **P** permisos (admin, cajero, sin sesión) ·
**I** interacción con otras funciones. `—` = no aplica a ese elemento (por ejemplo, un filtro no lleva montos ni
llama al servidor). `RED (x)` = caso "x" de `e2e/servidor-caido.spec.ts`; `B:Archivo` = prueba del backend.

#### Ingreso y turno (`LoginTurnoModal`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Usuario y Contraseña, Ingresar | S-LOG-01 | S-LOG-01 (mayúsculas, espacios), S-LOG-03 (vacíos) | S-LOG-03, RED (ingresar), B:ReglasNegocio (429) | S-LOG-04, S-PER-05, B:PermisosRutas | S-LOG-06 |
| Avisos Bloq Mayús / Bloq Num | **manual** (teclado físico) | — | — | — | — |
| Recuperando sesión | S-CAR-01, S-REC-01 | — | S-PER-05 (token inventado) | S-PER-05 | S-LOG-07 |
| Turno en curso: resumen, Continuar | S-LOG-06, S-CAR-01 | — | — | S-LOG-06 (otro usuario) | S-REC-01 |
| Venta sin terminar, Descartar esa venta | S-EL-ING-02 | — | — | — | S-CAR-01 |
| Cerrar este turno y abrir uno nuevo (cuadre, dejar en caja, observaciones, Volver) | S-CIE-03 | B:ArqueoTurnos (dejar > contado) | — | — | S-CIE-04 |
| Abrir turno: Fondo inicial y aviso de distinto a lo dejado | S-CIE-03, S-EL-ING-01 | B:ReglasNegocio (negativo, vacío, texto), B:Limites (99 999 999,99) | RED (abrir turno) | B:Asistente (sin configuración) | B:ArqueoTurnos (alerta entre turnos) |
| Lo dejado, Usar sugerido, +₡1 000/5 000/10 000, Borrar | S-EL-ING-01, S-CFG-09 | S-EL-ING-01 (Borrar = 0) | — | — | S-CFG-09 (fondo sugerido) |
| Confirmación "ya se cerró un turno hoy" | S-EL-ING-01 | — | — | — | S-CIE-03 (no pregunta tras cerrar para abrir otro) |
| Volver (cierra sesión) | S-EL-ING-01 | — | — | — | — |
| Cajero con la configuración pendiente + Salir | S-EL-ING-03 | — | — | S-EL-ING-03 | — |
| Pie de estado (turno abierto, caja cerrada, último cierre) | S-EL-ING-01 | — | — | — | — |

#### Asistente de primer arranque (`AsistenteInicial`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Nombre del negocio | S-ASI-01 | S-ASI-01 (espacios, comillas, ñ), B:Asistente (vacío, largo) | B:Asistente | S-ASI-05 | — |
| Subir/Cambiar logo, Omitir | S-ASI-01 | S-ASI-03 (1 MB), B:Personalizacion | S-ASI-03 (no es imagen) | B:PermisosRutas | S-CFG-06 |
| Tema (8) y papel 58/80 | S-ASI-01 | — | B:Personalizacion (tema inventado) | — | S-CFG-05, S-TIQ-01 |
| Contraseña nueva, Repítala, Terminar | S-ASI-01 | S-ASI-04 (menos de 6) | S-ASI-04 (no coinciden, igual a la temporal) | S-ASI-05 | S-ASI-02 (temporal deja de servir) |
| Atrás / cerrar a mitad | S-ASI-02 | — | S-ASI-02 | — | — |

#### Barra lateral y ventana Salir (`App`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Ventas F1, Clientes F2, Productos F3, Proveedores F4, Corte | S-PER-01, S-REC-01 | — | S-EL-VEN-07 (F2/F3 con ventana abierta no navegan) | S-PER-01, S-PER-05 | S-CFG-08 (Clientes oculto) |
| Ajustes | S-REC-01 | — | — | S-PER-01 (cajero no lo ve), B:PermisosRutas | — |
| Modo claro/oscuro | S-CFG-05 | — | RED (modo oscuro: se revierte) | B:Personalizacion (por usuario) | S-CFG-05 |
| Franja "turno abierto desde otro día" + Ir al corte | S-EL-APP-01 | — | — | — | S-EL-APP-01 (aviso en el corte) |
| Cerrar la ventana con sesión (confirmación) | S-EL-APP-02 | — | — | — | — |
| Salir sin turno (cierra sesión) | S-EL-ING-03 | — | — | — | — |
| Salir con turno: ventana (cuadre, dejar en caja, observaciones, Cancelar/Esc, Cerrar) | S-CIE-02, S-EXC-02 | B:ArqueoTurnos (dejar > contado, negativo) | RED (Salir: consultar el efectivo), RED (Salir: cerrar el turno) | S-CIE-02 (cajero) | S-EXC-02 (Excel), S-RES-02 (respaldo) |

#### Ventas (`ModuloVentas`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Lector/buscador y botón Enter | S-VEN-01, S-EL-VEN-02 | S-VEN-01 (`3*`, código de un dígito, inexistente) | S-DES-01 (desactivado) | — | S-PRO-03 (precio nuevo sin recargar) |
| Sugerencias (clic, ↑ ↓, varios resultados, Esc) | S-VEN-12, S-EL-VEN-02 | S-EL-VEN-02 (dos coincidencias) | — | — | — |
| Teclas fuera del campo y clic en zona vacía | S-VEN-01, S-EL-VEN-02 | — | — | — | — |
| Línea: −, cantidad, +, quitar | S-VEN-13 | S-EL-VEN-04 (mayor a existencias, 0) | — | — | S-VEN-09 |
| Vaciar tiquete | S-EL-VEN-01 | — | — | — | S-EL-VEN-01 (olvida el ticket recuperado) |
| Botones rápidos (Quedan N, Agotado, toque doble) | S-VEN-13 | S-EL-VEN-03, S-VEN-13 (doble toque) | S-EL-VEN-03 (agotado) | — | S-CFG-08 (panel oculto) |
| Artículo común (Descripción, Precio, Cantidad) | S-VEN-10 | B:ReglasNegocio (precio 0, decimal), B:Limites (151 caracteres) | B:ReglasNegocio | — | S-ESP-01 (en espera) |
| Poner en espera | S-ESP-01 | — | RED (poner en espera), S-DOB-01, S-ESP-06 (servidor lento) | B:PermisosRutas | S-ESP-02 |
| Recuperar F6 (lista vacía, recuperar, confirmar) | S-ESP-01, S-EL-VEN-07 | S-ESP-05 (eliminado), S-ESP-03 (precio) | RED (recuperar F6), B:Limites (de otro turno) | — | S-ESP-04 |
| Entrada F7 / Salida F8 | S-CAJ-01 | B:Limites (0, negativo, enorme, concepto largo) | S-CAJ-02, RED (entrada F7), S-DOB-04 | B:PermisosRutas | S-CIE-01 (entran al corte) |
| Ventas del día (filtros, total, Reimprimir, Eliminar) | S-EL-VEN-06, S-ANU-01 | S-EL-VEN-06 (filtro sin resultados) | RED (ventas del día), RED (anular un ticket), S-ANU-03 | S-PER-07 | S-EL-VEN-06 (anular en espera no toca existencias) |
| Cobrar F12: formas de pago | S-VEN-02…06 | S-VEN-02 (menos del total) | RED (cobrar 500), S-VEN-15, S-VEN-14 | B:PermisosRutas | S-VEN-06 (límite) |
| Cobrar: Paga con y chips, Vuelto | S-VEN-02 | S-VEN-02 | S-EL-VEN-05 (insuficiente) | — | — |
| Cobrar: cliente y montos del mixto | S-VEN-05, S-VEN-06 | B:ReglasNegocio (5 céntimos) | S-EL-VEN-05 (sin cliente, no cuadra), S-DES-02 | — | S-CLI-04 |
| Cobrar: Imprimir tiquete / botón del aviso | S-TIQ-01, S-EL-VEN-05 | — | — | — | S-TIQ-01 (58 mm, sin logo) |
| Cancelar / Esc en cada ventana | S-EL-VEN-07, S-VEN-02 | — | — | — | — |

#### Clientes (`ModuloClientes`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Buscar (nombre o teléfono) | S-EL-CLI-01 | — | — | — | — |
| Filtros Todos / Con deuda / Pasados del límite; Por cobrar | S-EL-CLI-01 | S-EL-CLI-01 | — | — | S-CFG-09 (límite) |
| Nuevo cliente (Nombre, Teléfono, Notas) | S-CLI-01 | S-CLI-01, B:ReglasNegocio, B:Limites (teléfono 31, notas 501) | RED (crear cliente), S-DOB-02 | B:PermisosRutas | S-VEN-06 (fiar) |
| Cuenta del cliente y Movimientos | S-CLI-04 | — | RED (ver la cuenta), B:Limites (eliminado) | — | S-EL-CLI-01 |
| Registrar abono (monto, método, concepto, Saldar Total) | S-CLI-04, S-EL-CLI-01 | S-CLI-05, B:ReglasNegocio (0, negativo) | RED (registrar un abono), S-DOB-03 | B:PermisosRutas | S-ANU-03 |
| Prestar efectivo | S-CLI-06 | S-CLI-06 (más que la gaveta) | B:ReglasNegocio (desactivado), B:Limites (inexistente) | — | S-CIE-01 (sale de la gaveta) |
| Eliminar cliente | S-CLI-08 | — | S-CLI-07 (con deuda), RED (eliminar un cliente) | S-PER-07 | S-DES-02 |
| Editar cliente | **no existe en pantalla** (B:ReglasNegocio por la API) | | | | |

#### Productos (`ModuloProductosInventario`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Buscar, Proveedor, Todos / Por agotarse / Agotados | S-EL-PRO-01 | S-EL-PRO-01 | — | — | — |
| Nuevo producto / Editar (formulario completo) | S-PRO-01, S-PRO-03 | S-PRO-02, B:ReglasNegocio (negativos, decimales, largo, repetido con espacios) | RED (crear producto), B:Limites (proveedor eliminado) | S-PER-07 | S-PRO-03 |
| Sugerir 01-99 | S-PRO-02 | B:ReglasNegocio | RED (sugerir código corto) | — | S-VEN-01 (código de un dígito) |
| Ajustar existencia (entrada, merma, ajuste) | S-INV-01 | S-INV-01, B:ReglasNegocio (0, decimal, merma > existencia) | RED (ajustar existencias), S-DOB-05, B:Limites (producto eliminado) | S-PER-07 | S-EL-PRO-01 (kardex) |
| Eliminar | S-PRO-06 | — | RED (eliminar producto) | S-PER-07 | S-ESP-05, S-DES-01 |
| Historial (kardex) | S-EL-PRO-01 | — | RED (historial de existencias) | S-PER-06 (cajero no lo ve), B:PermisosRutas | S-CFG-08 |
| Desactivar producto | **no existe en pantalla** (B:ReglasNegocio y S-DES-01 por la API) | | | | |

#### Proveedores (`ModuloProveedores`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Hoy / 7 días / Este mes / Desde–Hasta / Consultar | S-REP-03, S-EL-PRV-01 | S-EL-PRV-01 (rango sin ventas), B:ReglasNegocio (fechas inválidas) | RED (reporte de proveedores) | S-PER-06 (sin ganancia) | — |
| Tabla y detalle del proveedor | S-EL-PRV-01 | — | — | S-PER-06 | B:CajaPosCore (eliminados con ventas) |
| Administrar: Agregar, Renombrar, Eliminar | S-DEP-01..03 | B:Limites (100/101, espacios, repetido) | RED (crear proveedor), RED (eliminar proveedor) | B:PermisosRutas | S-DEP-01..03 (con productos) |

#### Corte (`ModuloCorteReportes`)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Corte de caja / Reportes | S-REP-01 | — | — | — | — |
| Mi turno, Día completo, Otro día, fecha | S-EL-COR-01, S-CIE-04 | S-EL-COR-01 (día sin movimientos) | RED (corte del día) | — | S-EL-APP-01 (turno de varios días) |
| Actualizar, Hoja, Tiquete | S-EL-COR-01 | — | RED (actualizar el corte) | — | S-CIE-06 |
| Hoja del corte (gaveta, formas de pago, turnos, movimientos, alerta) | S-CIE-04 | B:ArqueoTurnos (decimales, grandes) | — | S-PER-01 (sin ganancia) | B:ArqueoTurnos (Corte = Excel) |
| Cierre: conteo de billetes y monedas, Borrar conteo, Contado | S-CIE-01 | B:ArqueoTurnos | RED (cerrar turno desde el Corte) | S-CIE-01 (cajero) | S-CIE-06 (tiquete de cierre) |
| Cierre: Dejar en caja, Observaciones, Cerrar turno y salir | S-CIE-01 | B:ArqueoTurnos | B:ArqueoTurnos (cerrado dos veces) | — | S-EXC-02, S-RES-02 |
| Reportes: Un día / 7 días / Este mes / Rango | S-REP-01, S-EL-COR-02 | S-EL-COR-02 (rango sin ventas) | RED (reportes por período) | S-PER-06 (sin ganancia) | — |

#### Ajustes (`ModuloConfiguracion`, solo admin)

| Elemento | N | L | E | P | I |
|---|---|---|---|---|---|
| Menú de secciones, cambios sin guardar, Descartar, Guardar, Ctrl+S | S-CFG-03, S-CFG-07 | — | RED (guardar configuración) | S-PER-01, B:PermisosRutas | S-CFG-03 |
| Datos y logo | S-CFG-01, S-CFG-06 | S-CFG-01 (tildes, comillas), B:Limites (texto muy largo) | RED (subir logo), B:Personalizacion (tipo, tamaño) | B:Personalizacion | S-TIQ-01 |
| Tema de color | S-CFG-05 | — | B:Personalizacion | B:Personalizacion (cajero no) | S-CFG-05 |
| Tiquete (encabezado, mensaje) | S-TIQ-01 | B:Limites (muy largo) | — | — | S-TIQ-01 |
| Formas de pago (SINPE, límite de crédito) | S-CFG-09 | B:Limites (negativo, texto) | — | — | S-VEN-06, S-EL-CLI-01 |
| Corte de caja (fondo sugerido) | S-CFG-09 | B:Limites (negativo, texto) | — | — | S-EL-ING-01 |
| Módulos y opciones (Clientes, Botones rápidos, Kardex) | S-CFG-08, S-EL-PRO-01 | — | — | — | S-CFG-08 |
| Impresora (automático, silenciosa, ancho, tiquete de prueba) | S-TIQ-01, S-EL-AJU-02 | — | — | — | S-TIQ-01; silenciosa **manual** (Edge) |
| Lector (sonidos, probar) | S-EL-AJU-02 | — | — | — | — |
| Cajón de dinero (información) | S-EL-AJU-02 | — | — | — | **manual** (hardware) |
| Cajeros (crear, editar, cambiar rol, eliminar) | S-USR-01..03, S-EL-AJU-03 | B:Limites, B:ReglasNegocio (repetido, corta, rol) | RED (crear cajero), RED (cambiar rol), S-DOB-06 | B:CajaPosCore (único admin, propio usuario) | S-DES-03 |
| Respaldos (rutas, Respaldar ahora, Regenerar Excel, avisos) | S-RES-01, S-EXC-01 | S-CFG-04, B:Limites (`..`) | RED (respaldar ahora), RED (regenerar Excel), S-RES-04 | B:PermisosRutas | S-EXC-02 |
| Productos CSV | S-CSV-01..03 | S-CSV-05 (B) | RED (exportar), RED (subir), S-CSV-04 | B:ProductosCsvTarea (cajero) | S-CSV-02 (respaldo antes) |
| Base de datos (Compactar y copia) | S-EL-AJU-01 | — | — | B:PermisosRutas | S-RES-05 (rotación) |

### 1.2 Atajos de teclado

| Tecla | Dónde | Qué hace | Prueba |
|---|---|---|---|
| F1 · F2 · F3 · F4 | Toda la app (con sesión, sin ventana abierta) | Ventas · Clientes (si está activo) · Productos · Proveedores | S-PER-01; S-EL-VEN-07 (ignorados con ventana); S-CFG-08 (F2 apagado); S-PER-05 (sin sesión) |
| F6 · F7 · F8 | Ventas | Tickets en espera · Entrada · Salida | S-ESP-01, S-CAJ-01, S-CAJ-02 |
| F12 | Ventas | Cobrar (con artículos en el tiquete) | S-VEN-02 |
| Enter | Ingreso, Abrir turno, Cobrar, ventanas, cierres | Ingresar, abrir, confirmar, guardar, cerrar turno | S-VEN-02, S-CAJ-01, S-CIE-02, S-EL-ING-02 |
| Enter | Lector | Agrega el código (también con el foco fuera del campo) | S-VEN-01 |
| ↑ ↓ | Lector con sugerencias | Elegir producto | S-VEN-12 |
| Esc | Ventas | Cierra la ventana abierta o limpia la búsqueda | S-EL-VEN-07, S-VEN-12 |
| Esc | Salir, Productos, Clientes, Ajustes (cajeros) | Cancelar, cerrar ventana, cerrar edición | S-EL-PRO-01, S-EL-AJU-03 |
| Ctrl+S | Ajustes | Guardar la sección | S-CFG-03 |
| `-`, `e`, `E` | Campos de montos y cantidades | Bloqueados (sin negativos ni notación científica) | S-EL-VEN-05 |
| Retroceso | Ventas (foco fuera del lector) | Borra en el lector | S-EL-VEN-02 (**error corregido**: borraba dos) |

### 1.3 Rutas de la API

`sesion` = admin y cajero con sesión (Sanctum); `admin` = además `EnsureAdmin`. Todas probadas en
`B:PermisosRutasTest` (sin sesión, cajero y admin; ninguna responde 500).

| Método | Ruta | Acceso | Controlador |
|---|---|---|---|
| POST | auth/login | pública (10 por minuto) | UsuarioConfigController@login |
| GET | sistema/publico · sistema/logo | pública | UsuarioConfigController@estadoPublico · @verLogo |
| POST | auth/logout · GET auth/me · PUT auth/preferencias | sesion | UsuarioConfigController@logout · @me · @actualizarPreferencias |
| GET POST | clientes | sesion | ClienteController@index · @store |
| PUT DELETE | clientes/{id} | sesion | ClienteController@update · @destroy |
| GET | clientes/{id}/estado-cuenta | sesion | ClienteController@estadoCuenta |
| POST | clientes/{id}/operacion-credito | sesion | ClienteController@registrarOperacionCredito |
| GET | configuracion | sesion | UsuarioConfigController@obtenerConfiguracion |
| PUT | configuracion | admin | UsuarioConfigController@actualizarConfiguracion |
| POST DELETE | configuracion/logo | admin | UsuarioConfigController@subirLogo · @eliminarLogo |
| GET POST | departamentos | sesion | DepartamentoController@index · @store |
| PUT DELETE | departamentos/{id} | sesion | DepartamentoController@update · @destroy |
| GET | inventario/movimientos | admin | ProductoController@historialMovimientos |
| GET POST | productos | sesion | ProductoController@index · @store |
| GET | productos/sugerir-codigo-corto | sesion | ProductoController@sugerirCodigoCorto |
| PUT DELETE | productos/{id} | sesion | ProductoController@update · @destroy |
| POST | productos/{id}/stock | sesion | ProductoController@ajustarStock |
| POST | productos-csv/subir · analizar · aplicar · exportar; GET productos-csv/tarea | admin | ProductoCsvController |
| GET | reportes/ventas-periodo | sesion | ReporteBackupController@ventasPorPeriodo |
| POST | sistema/asistente | admin | UsuarioConfigController@completarAsistente |
| POST | sistema/backup · sistema/excel-diario | admin | ReporteBackupController@ejecutarBackupManual · @regenerarExcelDiario |
| POST | sistema/respaldo-diario | sesion | UsuarioConfigController@respaldoDiario |
| GET | turnos · turnos/activo · turnos/corte-dia · turnos/fechas-disponibles | sesion | TurnoCajaController@index · @turnoActivo · @resumenDia · @fechasDisponibles |
| POST | turnos/abrir · turnos/{id}/cerrar · turnos/{id}/movimientos | sesion | TurnoCajaController@abrir · @cerrar · @registrarMovimiento |
| GET | turnos/{id}/efectivo · turnos/{id}/resumen | sesion | TurnoCajaController@efectivoDisponible · @resumen |
| GET POST PUT DELETE | usuarios, usuarios/{id} | admin | UsuarioConfigController@listarUsuarios · @crearUsuario · @actualizarUsuario · @eliminarUsuario |
| GET POST | ventas | sesion | VentaController@index · @store |
| POST | ventas/{id}/anular | sesion | VentaController@anular |

### 1.4 Procesos automáticos

| Proceso | Cuándo | Dónde | Prueba |
|---|---|---|---|
| Respaldo al iniciar | Lanzador de Windows, antes de abrir (y antes de migrar si cambió la instalación) | `Iniciar_CajaPOS.vbs` → `cajapos:respaldo inicio` | **manual** (Windows) |
| Respaldo diario | 3 s después de ingresar, una vez por día | `POST sistema/respaldo-diario` → proceso aparte | B:Respaldo, B:CajaPosCore; S-RES-04 (se ve en la carpeta) |
| Respaldo al cerrar turno | Cada cierre | `TurnoCajaController@cerrar` → proceso aparte | B:Respaldo (local, USB, 30) |
| Excel diario | Cada cierre y botón "Regenerar" | `cajapos:excel-diario` | S-EXC-02, S-EXC-01, B:ExcelDiario |
| Productos CSV | Subir, analizar, aplicar, exportar | `cajapos:productos-csv` | S-CSV-01..04, B:ProductosCsv* |
| Carrito en `localStorage` | Cada cambio del tiquete (500 ms) y al cerrar la ventana | `PosContext` | S-CAR-01, S-EL-ING-02, S-ESP-06 |
| Recarga del catálogo | Al ingresar, al continuar, tras cambios en Productos/Clientes/CSV | `recargarCatalogos` | S-PRO-03, S-CSV-02, S-REC-01 |
| Sesión vencida | Cualquier 401 | Vuelve al ingreso sin borrar el tiquete | S-LOG-07, S-DES-03 |
| Turno desactualizado | Error de turno (422) | Recarga el turno activo | S-DES-05 |
| Asistente de primer arranque | Mientras `asistente_completado` = 0 | Bloquea abrir turno; solo el admin | S-ASI-01..04, S-EL-ING-03 |
| Tickets en espera al cerrar | Cada cierre | Se anulan como "descartados" | B:FlujosCaja |

### 1.5 Claves de configuración

| Clave | Afecta | Prueba |
|---|---|---|
| `nombre_negocio`, `cedula_negocio`, `telefono_negocio`, `direccion_negocio` | Barra lateral, ingreso y encabezado del tiquete | S-CFG-01, S-TIQ-01 |
| `logo_archivo` | Logo en barra e ingreso (nunca en el tiquete) | S-CFG-06, S-TIQ-01, S-ASI-01 |
| `tema_color` | Uno de los 8 temas | S-CFG-05, B:Personalizacion |
| `encabezado_ticket`, `mensaje_ticket` | Encabezado y pie del tiquete | S-TIQ-01, B:Limites (muy largo) |
| `ancho_papel_mm` | Tiquete de 58 u 80 mm | S-TIQ-01, S-ASI-01 |
| `impresion_escpos_activa` | Imprimir tiquete al cobrar y el corte al cerrar | S-TIQ-01, S-CIE-06 |
| `impresion_silenciosa` | Crea/borra `impresion_silenciosa.activar` (Edge `--kiosk-printing`) | B:Windows (S-WIN-07); impresión sin diálogo **manual** |
| `sinpe_telefono_receptor` | Teléfono SINPE en la ventana de cobro | S-CFG-09 |
| `limite_credito_default` | Aviso (no bloqueo) al fiar y en clientes | S-VEN-06, S-EL-CLI-01, B:Limites (negativo/texto: **error corregido**) |
| `fondo_inicial_sugerido` | Apertura sin turno anterior | S-CFG-09, S-EL-ING-01, B:Limites (**error corregido**) |
| `modulo_clientes_activo`, `panel_botones_rapidos` | Muestra u oculta Clientes y Botones rápidos | S-CFG-08 |
| `habilitar_bitacora_kardex` | Botón Historial (admin) | S-EL-PRO-01, S-PER-06 |
| `sonidos_caja` | Sonidos al agregar, error y cobrar | S-EL-AJU-02 (que suenen: **manual**) |
| `ruta_respaldo_local`, `ruta_respaldo_usb`, `ruta_reportes_csv`, `ruta_excel_diario` | Carpetas | S-CFG-04, S-RES-01/03/04, S-CSV-01, S-EXC-01, B:Personalizacion |
| `asistente_completado` | Asistente pendiente o no | S-ASI-01, S-ASI-02, S-EL-ING-03 |
| `ultimo_respaldo`, `ultimo_respaldo_diario`, `excel_diario_estado` | Resultado de respaldos y Excel | S-RES-04, B:Respaldo, B:ExcelDiario |
| `tema_preferido` (por usuario) | Modo claro u oscuro | S-CFG-05, RED (modo oscuro) |

---

---

## 2. Catálogo de situaciones y cobertura

Tipos: **N** normal · **L** límite · **E** error · **P** permisos · **I** interacción con otras funciones.

### Asistente, ingreso, sesión y permisos

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-ASI-01 | Asistente completo (nombre con espacios y comillas, logo, tema, papel, contraseña) y luego se puede vender | N | E:asistente S-ASI-01; B:AsistenteTest::admin_completa_el_asistente… |
| S-ASI-02 | Cancelado a mitad (se cierra la ventana): no guarda nada, empieza de nuevo, la temporal sigue sirviendo, nadie abre turno | E | E:asistente S-ASI-02; B:AsistenteTest::instalacion_nueva_no_deja_vender… |
| S-ASI-03 | Logo inválido (no es imagen) o de más de 1 MB | E/L | E:asistente S-ASI-03; B:PersonalizacionTest::logo_valida_tipo_y_tamano |
| S-ASI-04 | Contraseñas que no coinciden, de menos de 6 o igual a la temporal | E | E:asistente S-ASI-04; B:AsistenteTest::asistente_valida_los_datos… |
| S-ASI-05 | El cajero no puede completar el asistente | P | B:AsistenteTest::admin_completa_el_asistente…; B:PermisosRutasTest (sistema/asistente) |
| S-LOG-01 | Ingreso correcto, también con mayúsculas y espacios | N/L | E:sesion-carrito-permisos S-LOG-01; B:CajaPosCoreTest::ingreso_tolera_mayusculas… |
| S-LOG-03 | Contraseña incorrecta, campos vacíos | E | E: S-LOG-03; B:ReglasNegocioTest::ingreso_rechaza_contrasena_incorrecta… |
| S-LOG-04 | Usuario desactivado no entra | P | B:ReglasNegocioTest::ingreso_rechaza…; E:desactivados S-DES-03 |
| S-LOG-05 | Muchos intentos seguidos se frenan (429) sin caerse | L/E | B:ReglasNegocioTest::ingreso_frena_intentos_repetidos |
| S-LOG-06 | Cambio de usuario: otro continúa el turno abierto y la venta queda a su nombre | I | E: S-LOG-06 |
| S-LOG-07 | Sesión vencida a mitad de venta: vuelve al ingreso sin perder el tiquete | E | E: S-LOG-07; B:CajaPosCoreTest::sesion_recordada_vence_a_las_20_horas |
| S-LOG-08 | Cerrar sesión invalida el token; cambiar contraseña cierra las otras sesiones | P | B:PermisosRutasTest::cerrar_sesion_invalida_el_token; B:CajaPosCoreTest::cambiar_contrasena_cierra… |
| S-PER-01 | Cajero: no ve Ajustes ni ganancia; F1–F4 | P | E: S-PER-01 |
| S-PER-02 | Cada ruta sin sesión (401), como cajero (403 en las de admin) y como admin; ninguna da 500 con datos vacíos | P/E | B:PermisosRutasTest (53 rutas) |
| S-PER-03 | Usuario desactivado con su sesión abierta pierde el acceso | P | B:PermisosRutasTest::usuario_desactivado_pierde_el_acceso…; E: S-DES-03 |
| S-PER-04 | El cajero no cambia el tema ni la configuración, ni usa productos CSV | P | B:PersonalizacionTest::cajero_no_puede_cambiar_el_tema; B:ProductosCsvTareaTest::cajero_no_puede… |

### Ventas y cobro

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-VEN-01 | Lector con Enter inmediato, repetir suma, `3*código`, código de un dígito, código inexistente, foco fuera del campo | N/L/E | E:ventas S-VEN-01 |
| S-VEN-02 | Efectivo exacto, con vuelto y con menos del total (no deja) | N/L | E: S-VEN-02; B:ReglasNegocioTest::venta_en_efectivo_con_vuelto… |
| S-VEN-03 / 04 | Tarjeta y SINPE (no entran a la gaveta) | N | E: S-VEN-03/04; B: ídem |
| S-VEN-05 | Mixto con los cuatro medios; que no cuadra no se cobra | N/E | E: S-VEN-05; B:ReglasNegocioTest::pago_mixto…; B:FlujosCajaTest::pagos_que_no_cuadran… |
| S-VEN-06 | Fiado exige cliente; aviso al pasar el límite (no bloquea) | N/L | E: S-VEN-06; B:ReglasNegocioTest::fiado_con_cliente_activo… |
| S-VEN-07 | Fiado a cliente desactivado | E | B:ReglasNegocioTest::fiado_…; E:desactivados S-DES-02 |
| S-VEN-08 | Producto sin control de existencias con stock 0 | L | E: S-VEN-08; B:ReglasNegocioTest::existencias_controladas… |
| S-VEN-09 | Existencias insuficientes (en caja y en el servidor; mismo producto en dos líneas) | E | E: S-VEN-09; B:FlujosCajaTest::mismo_producto_en_dos_lineas… |
| S-VEN-10 | Artículo común con precio libre; precio 0, cantidad 0, negativa o decimal | N/L | E: S-VEN-10; B:ReglasNegocioTest::articulo_comun_y_cantidades_invalidas |
| S-VEN-11 | El servidor cobra con el precio del catálogo aunque la caja mande otro | E | B:CajaPosCoreTest::venta_usa_precio_de_bd…; B:ReglasNegocioTest::precio_cambiado… |
| S-VEN-12 | Búsqueda por nombre con flechas; Esc limpia | N | E: S-VEN-12 |
| S-VEN-13 | Botones rápidos (toque doble accidental suma uno); −, +, quitar línea | N/L | E: S-VEN-13 |
| S-VEN-14 | Doble Enter / doble clic al cobrar: una sola venta | E | E: S-VEN-14; B:CajaPosCoreTest::venta_usa_precio_de_bd_es_idempotente… |
| S-VEN-15 | Servidor que no responde al cobrar: avisa y conserva el tiquete | E | E: S-VEN-15 |
| S-VEN-16 | Descuento | — | No existe en CajaPOS (fuera de alcance; se usa artículo común) |
| S-TIQ-01 | Tiquete: leyenda "Comprobante interno - no válido como factura", mensaje, 58 mm, montos, sin logo ni IVA | N/I | E:configuracion-secciones S-TIQ-01 |

### Tickets en espera y anulaciones

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-ESP-01 / 02 | Poner en espera (no descuenta) y recuperar con F6; se cobra el mismo ticket con su número | N | E: S-ESP-01/02; B:FlujosCajaTest::ticket_en_espera_no_descuenta… |
| S-ESP-03 | Recuperar con precio cambiado: usa el vigente y cobra sin error | I | E: S-ESP-03; B:ReglasNegocioTest::precio_cambiado… |
| S-ESP-04 | Recuperar con otra venta en curso pide confirmar | I | E: S-ESP-04 |
| S-ESP-05 | Recuperar con un producto eliminado: lo omite y avisa; el servidor no lo cobra | E | E: S-ESP-05; B:ReglasNegocioTest::ticket_en_espera_con_producto_eliminado |
| S-ESP-06 | Lo escaneado mientras se guarda en espera (servidor lento) no se pierde | E | E: S-ESP-06 (**error corregido**) |
| S-ESP-07 | Tickets en espera de otro día y al cerrar turno | I | B:CajaPosCoreTest::ticket_en_espera_…; B:FlujosCajaTest::tickets_en_espera_descartados… |
| S-ANU-01 | Anular venta normal: motivo obligatorio, devuelve existencias y efectivo | N | E: S-ANU-01; B:ReglasNegocioTest::anular_venta_normal…; B:FlujosCajaTest::anular_venta… |
| S-ANU-02 | Anular fiado devuelve la deuda | N | E: S-ANU-02; B:FlujosCajaTest::anular_venta_devuelve… |
| S-ANU-03 | Fiado con abonos: se rechaza | E | E: S-ANU-03; B:FlujosCajaTest::no_se_puede_anular_fiado_que_ya_tiene_abonos |
| S-ANU-04 | Anular dos veces o con el turno cerrado | E | B:FlujosCajaTest::anular_venta_…; B:FlujosCajaTest::no_se_vende_ni_anula_con_el_turno_cerrado |

### Clientes

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-CLI-01 | Crear con tildes, ñ, comillas y espacios; nombre vacío o de 151 caracteres | N/L | E: S-CLI-01; B:ReglasNegocioTest::cliente_con_textos_raros… |
| S-CLI-02 | Editar (teléfono) | N | B:ReglasNegocioTest::cliente_con_textos_raros… (la pantalla no tiene edición: solo la API) |
| S-CLI-03 | Lista con último movimiento y filtro de deuda | N | B:ClientesTest |
| S-CLI-04 | Abono por efectivo, SINPE y tarjeta (solo el efectivo entra a la gaveta) | N | E: S-CLI-04; B:ReglasNegocioTest::abono_por_cada_medio… |
| S-CLI-05 | Abono mayor a la deuda, sin deuda, cero o negativo | E/L | E: S-CLI-05; B:ReglasNegocioTest::abono_invalido… |
| S-CLI-06 | Préstamo mayor al efectivo; préstamo válido; a cliente desactivado | E/N | E: S-CLI-06; B:ReglasNegocioTest::prestamo_a_cliente_desactivado…; B:FlujosCajaTest::prestamo_y_abono… |
| S-CLI-07 | Desactivar o eliminar con deuda: se rechaza | E | E: S-CLI-07; B:ReglasNegocioTest::eliminar_cliente…; B:CajaPosCoreTest::desactivar_cliente_con_deuda… |
| S-CLI-08 | Eliminar sin deuda: sin historial se borra, con historial se desactiva | N | E: S-CLI-08; B:ReglasNegocioTest::eliminar_cliente… |

### Productos, inventario y proveedores

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-PRO-01 | Crear con comillas y ñ, existencia inicial y botón rápido | N | E: S-PRO-01 |
| S-PRO-02 | Código repetido (también con espacios), vacío; precio negativo; existencia decimal o negativa; nombre largo; proveedor inexistente; código corto sugerido | E/L | E: S-PRO-02; B:ReglasNegocioTest::crear_producto_valida…; ::sugerir_codigo_corto… |
| S-PRO-03 | Editar precio: la caja lo usa sin recargar | I | E: S-PRO-03 |
| S-PRO-05 | Desactivado no se vende | E | B:ReglasNegocioTest::producto_desactivado…; E:desactivados S-DES-01 |
| S-PRO-06 | Eliminar con ventas (se conserva para reportes y libera el código) y sin ventas (se borra) | N/I | E: S-PRO-05/06; B:ReglasNegocioTest::producto_desactivado_o_eliminado… |
| S-INV-01 | Entrada, merma, ajuste ±; merma mayor a la existencia; cantidad 0 o decimal; tipo inventado | N/L/E | E: S-INV-01; B:ReglasNegocioTest::entrada_merma_y_ajuste… |
| S-INV-02 | Historial (kardex) solo admin | P | B:PermisosRutasTest (inventario/movimientos) |
| S-DEP-01 | Crear proveedor, repetido, vacío | N/E | E: S-DEP-01..03; B:ReglasNegocioTest::departamentos_… |
| S-DEP-02 | Renombrar | N | E: S-DEP-01..03; B: ídem |
| S-DEP-03 | Eliminar con productos activos (rechaza) e inactivos (desactiva); volver a crear uno eliminado | E/I | E: S-DEP-01..03; B: ídem; B:CajaPosCoreTest::proveedor_eliminado_se_puede_volver_a_crear |

### Caja, turnos y cierres

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-CAJ-01 | Entrada F7 | N | E: S-CAJ-01 |
| S-CAJ-02 | Salida F8 mayor al efectivo: se rechaza | E | E: S-CAJ-02; B:CajaPosCoreTest::salida_mayor_al_efectivo… |
| S-CAJ-03 | Movimiento reintentado no se duplica | E | B:CajaPosCoreTest::movimiento_de_caja_reintentado…; E:doble-envio S-DOB-04 |
| S-TUR-01 | Abrir turno; apertura prellenada con lo dejado; primer turno con el fondo sugerido | N | E:caja-cierre S-CIE-03; E:configuracion-secciones S-CFG-09; B:ArqueoTurnosTest::apertura_se_prellena… |
| S-TUR-02 | Apertura negativa, vacía o con letras; dos turnos abiertos | E | B:ReglasNegocioTest::apertura_invalida…; B:CajaPosCoreTest::turno_cerrado_o_duplicado… |
| S-CIE-01 | Cierre exacto desde el Corte con conteo de billetes y monedas | N | E: S-CIE-01 |
| S-CIE-02 | Cierre con faltante desde Salir, dejando parte en caja | N | E: S-CIE-02; B:ArqueoTurnosTest::al_cerrar_se_guarda_lo_dejado… |
| S-CIE-03 | Cierre con sobrante desde el ingreso ("cerrar y abrir uno nuevo") | N | E: S-CIE-03 |
| S-CIE-04 | Dos turnos el mismo día; Corte del día sin contar dos veces la apertura | I | E: S-CIE-04; B:ArqueoTurnosTest (14 pruebas) |
| S-CIE-05 | Turno que pasa la medianoche | L | B:ArqueoTurnosTest::turno_que_cruza_la_medianoche…; B:CajaPosCoreTest::turno_de_varios_dias… (en el navegador no: la hora la pone el servidor) |
| S-CIE-06 | Tiquete de cierre con cifras correctas (fondo, esperado, contado, CAJA EXACTA) | N | E: S-CIE-06 |
| S-CIE-07 | Turno cerrado no se cierra de nuevo ni recibe movimientos ni ventas | E | B:ArqueoTurnosTest::turno_cerrado_no_se_cierra…; B:FlujosCajaTest::no_se_vende_ni_anula… |
| S-CIE-08 | Dejar en caja más de lo contado o negativo | E | B:ArqueoTurnosTest::no_se_puede_dejar_en_caja… |

### Corte y reportes

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-REP-01 | Reportes por un día, 7 días y este mes con ganancia (admin) | N | E: S-REP-01 |
| S-REP-02 | Fechas inválidas y período sin ventas | E/L | B:ReglasNegocioTest::reporte_por_periodo |
| S-REP-03 | Reporte de proveedores, también con productos y proveedores eliminados | N/I | E: S-REP-03; B:CajaPosCoreTest::reporte_proveedores_incluye… |
| S-REP-04 | Corte con estadísticas, top de productos y abonos | N | B:CajaPosCoreTest::corte_incluye_estadisticas… |

### Excel diario y respaldos

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-EXC-01 | Regenerar con el botón | N | E: S-EXC-01; B:ExcelDiarioTest::admin_regenera… |
| S-EXC-02 | Se regenera al cerrar turno con la fila del día | N | E: S-EXC-02; B:ExcelDiarioTest::el_cierre_lanza_el_excel… |
| S-EXC-03 | Colores (faltante rojo, exacto verde, sobrante amarillo), suma, total acumulado, varios turnos, medianoche, alerta entre turnos | N/L | B:ExcelDiarioTest (23 pruebas) |
| S-EXC-04 | Archivo abierto en Excel: queda pendiente, avisa y el próximo cierre lo arregla | E | B:ExcelDiarioTest::archivo_abierto_en_excel… (simulado); **manual** en Windows con Excel real (el bloqueo de archivos de Windows no existe en Linux) |
| S-RES-01 | Respaldo manual | N | E: S-RES-01; B:RespaldoTest::cierre_de_turno_y_boton_manual… |
| S-RES-02 | Al cerrar turno y diario (una vez por día) | N | B:RespaldoTest::…; B:CajaPosCoreTest::respaldo_diario… |
| S-RES-03 | USB conectada (subcarpeta) | N | E: S-RES-03; B:RespaldoTest::respaldo_crea_subcarpeta_en_usb… |
| S-RES-04 | USB configurada pero desconectada | E | E: S-RES-04; B:RespaldoTest::respaldo_crea_subcarpeta…omite_si_no |
| S-RES-05 | Rotación de 30 (también con corchetes en la ruta); dos en el mismo segundo | L | B:RespaldoTest::comando_copia_la_base…; ::rota_respaldos…; ::dos_respaldos… |
| S-RES-06 | Respaldo que falla queda registrado | E | B:RespaldoTest::si_falla_queda_registrado_el_error |
| S-RES-07 | Respaldo al iniciar (lanzador) | N | **Manual** en Windows (lo hace el `.vbs`) |

### Productos CSV

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-CSV-01 | Exportar (BOM, `;`, encabezados, comillas y `;` dentro de textos) | N/L | E: S-CSV-01; B:ProductosCsvImportarTest (exportar…) |
| S-CSV-02 | Importar CSV propio con vista previa; no toca existencias de los que ya existen; respalda antes | N | E: S-CSV-02; B:ProductosCsvTest, ProductosCsvRespaldoTest |
| S-CSV-03 | CSV ajeno (coma, Windows-1252, sin columnas de CajaPOS): asignar columnas | N/I | E: S-CSV-03; B:ProductosCsvImportarTest (34 pruebas) |
| S-CSV-04 | Filas con errores: no se puede aplicar | E | E: S-CSV-04; B:ProductosCsvImportarTest::una_fila_con_error… |
| S-CSV-05 | PanPOS, separadores, codificaciones, 5000 filas, >5 MB, binario, fórmulas | L/E | B:ProductosCsvImportarTest |

### Configuración

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-CFG-01 | Datos del negocio con tildes y comillas | N/L | E: S-CFG-01 |
| S-CFG-02 | Claves inventadas no se guardan | E | B:ReglasNegocioTest::configuracion_ignora… |
| S-CFG-03 | Cambios sin guardar piden confirmación; Descartar; Ctrl+S | I | E: S-CFG-03 |
| S-CFG-04 | Rutas completas con espacios y tildes; relativas, con `..` o dentro de `public/` | N/E | E: S-CFG-04; B:PersonalizacionTest::configuracion_valida_rutas… — rutas `C:\…` **manual** en Windows |
| S-CFG-05 | Los 8 temas en claro y oscuro (variables de color definidas y distintas); modo por usuario | N | E: S-CFG-05; B:PersonalizacionTest (temas) — legibilidad a la vista **manual** |
| S-CFG-06 | Subir, reemplazar y quitar el logo | N | E: S-CFG-06; B:PersonalizacionTest::admin_sube_y_reemplaza… |
| S-CFG-07 | Las 13 secciones abren sin errores | N | E: S-CFG-07 |
| S-CFG-08 | Apagar Clientes y Botones rápidos | I | E: S-CFG-08 |
| S-CFG-09 | Teléfono SINPE en el cobro; fondo sugerido | I | E: S-CFG-09 |
| S-USR-01..03 | Crear cajero, usuario repetido (mayúsculas), contraseña corta, rol inventado, cambiar rol, eliminar; no dejar el sistema sin admin | N/E/P | E: S-USR-01..03; B:ReglasNegocioTest::crear_usuario_valida_datos; B:CajaPosCoreTest::crear_y_editar_usuario…; ::eliminar_cajero… |

### Robustez general

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-CAR-01 | Cerrar la ventana a mitad de venta y recuperar el tiquete; se borra al cobrar | E | E: S-CAR-01 |
| S-REC-01 | Recargar en cada pantalla | E | E: S-REC-01 |
| S-DOB-01..06 | Doble clic o doble Enter en espera, cliente, abono, entrada, existencias y cajero | E | E:doble-envio |
| S-DES-01..03 | Producto, cliente o cajero desactivado mientras se usa | E | E:desactivados |
| S-VAL-01 | Errores de validación en español; entradas mal formadas dan 422 y no 500 | E | B:CajaPosCoreTest::errores_de_validacion_en_espanol; B:FlujosCajaTest::entradas_mal_formadas… |
| S-OFF-01 | Sin internet: la app solo pide a su propio servidor y sus fuentes son locales | N | E:todas (la interfaz compilada se sirve sin red); revisado con las peticiones del navegador |

### Permisos por pantalla, registros que cambian mientras se usan y límites por campo

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-PER-05 | Sin sesión: cada pantalla queda detrás del ingreso, F1–F4 no la abren, un token inventado no entra | P | E:permisos-pantallas |
| S-PER-06 | Cajero: sin Historial (aunque esté activo), sin ganancia en Proveedores ni en Reportes | P | E:permisos-pantallas |
| S-PER-07 | Cajero: anula ventas, ajusta existencias, cierra su turno (lo que el diseño le permite) | P | E:permisos-pantallas, S-CIE-01 |
| S-DES-04 | Proveedor, producto, cliente, venta o turno eliminados mientras se usan: 404/422, nunca 500 | E | B:LimitesTest::registros_eliminados_mientras_se_usan |
| S-DES-05 | Turno cerrado desde otra sesión mientras el cajero vende: avisa y pide abrir turno | E/I | E:desactivados S-DES-05 |
| S-LIM-PRV | Proveedor vacío, 100/101 caracteres, repetido con espacios | L | B:LimitesTest |
| S-LIM-CAJ | Entrada/salida con 0, negativo, texto, enorme; concepto vacío o de 256 | L/E | B:LimitesTest |
| S-LIM-VEN | 1 000 unidades a ₡99 999,99; descripción de 151; turno inexistente; ticket en espera de otro turno | L/E | B:LimitesTest |
| S-LIM-CLI | Teléfono de 31, notas de 501, préstamo a cliente inexistente | L/E | B:LimitesTest |
| S-LIM-USR | Nombre de 101, sin rol, nombre y usuario con espacios | L | B:LimitesTest |
| S-LIM-CFG | Textos de configuración muy largos, rutas con `..`, límite de crédito y fondo negativos o con letras | L/E | B:LimitesTest (**error corregido**) |
| S-RED | Servidor sin respuesta en 34 acciones (cobro con error 500, espera, F6, ventas del día, anular, F7, clientes, abono, productos, existencias, kardex, proveedores, corte, reportes, cierres, Salir, Ajustes, cajeros, respaldo, Excel, CSV, modo oscuro, ingreso y apertura): avisa, no se cuelga y no pierde lo hecho | E | E:servidor-caido |
| S-EL-* | Cada elemento de pantalla que no recorren los flujos (ver la tabla 1.1) | N/L/E/I | E:elementos |

### Windows (no se puede probar aquí)

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-WIN-01 | Puerto propio 8170 en scripts, instalador, actualizador y `.env` | N | B:WindowsTest::scripts_usan_el_puerto_8170 (revisión estática); **manual** en Windows |
| S-WIN-02 | Detener solo cierra el PHP de la carpeta de CajaPOS | P | B:WindowsTest::detener_solo_cierra… (estática); **manual** con PanPOS abierto |
| S-WIN-03 | El lanzador abre la ventana solo si responde CajaPOS | E | B:WindowsTest::estado_publico_identifica_a_cajapos; **manual** con el puerto ocupado |
| S-WIN-04 | Rutas con espacios; permisos de usuario sin administrador | L/P | **Manual** |
| S-WIN-05 | Reinstalar/actualizar nunca borra la base ni los respaldos | E | **Manual** (revisado en el `.iss`: base y `.env` solo si no existen; `storage\` excluido) |
| S-WIN-06 | Impresión real (térmica, silenciosa) y cajón | N | **Manual** (hardware) |
| S-WIN-07 | Impresión silenciosa crea y borra la marca que lee el lanzador | N | B:WindowsTest::impresion_silenciosa… |
| S-MAN-01 | Avisos de Bloq Mayús y Bloq Num, sonidos que se escuchen, legibilidad de los temas | N | **Manual** (teclado, parlantes y vista) |

**Por qué hay situaciones manuales:** dependen de Windows (VBScript, PowerShell, Inno Setup, bloqueo de
archivos de Excel, rutas `C:\`), del hardware (impresora, cajón, lector físico, USB real, teclado con
Bloq Mayús/Num, parlantes) o de la vista humana (legibilidad de los temas). Se listan, paso a paso, en `docs/INFORME_VERIFICACION.md`.
