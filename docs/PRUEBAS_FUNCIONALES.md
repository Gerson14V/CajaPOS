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

### 1.1 Pantallas, botones, campos y ventanas

| Pantalla | Elementos |
|---|---|
| **Ingreso** (`LoginTurnoModal`) | Campos Usuario y Contraseña (aviso de Bloq Mayús y de teclado numérico sin Bloq Num); botón Ingresar (Enter). Primer arranque: texto con el usuario y la contraseña temporal. |
| **Turno en curso** (al ingresar con un turno abierto) | Resumen (tickets, vendido, efectivo en caja); Continuar este turno (Enter); Cerrar este turno y abrir uno nuevo → Cuadre (Debería haber, Efectivo contado, diferencia), Dejar en caja para el próximo turno / A caja fuerte, Observaciones, Volver, Cerrar y abrir uno nuevo. |
| **Abrir turno** | Fondo inicial (prellenado con lo que dejó el último turno o el fondo sugerido); aviso si es distinto a lo dejado; botones Lo dejado ₡X, Usar sugerido, +₡1 000, +₡5 000, +₡10 000, Borrar; Volver; Abrir turno y vender (Enter); confirmación si ya se cerró un turno hoy. |
| **Asistente de primer arranque** (`AsistenteInicial`, solo admin) | 5 pasos: Nombre del negocio · Logo (Subir/Cambiar logo, Omitir/Siguiente) · Tema (8 botones con vista previa) · Ancho de papel (58 / 80 mm) · Contraseña nueva y Repítala; Atrás, Siguiente, Terminar y abrir la caja. |
| **Barra lateral** (`App`) | Logo y nombre del negocio; Ventas F1, Clientes F2 (si el módulo está activo), Productos F3, Proveedores F4, Corte, Ajustes (solo admin); Cambiar a modo claro/oscuro; usuario; Salir → ventana Cerrar turno y salir (Cuadre, Dejar en caja, Observaciones, Cancelar Esc, Cerrar turno y salir Enter). |
| **Ventas** (`ModuloVentas`) | Barra: Artículo común, Poner en espera, Recuperar F6, Entrada F7, Salida F8, Ventas del día, turno y hora de apertura. Lector/buscador (Enter, sugerencias con ↑ ↓, `3*código`, código corto de un dígito). Tiquete: por línea −, cantidad, +, quitar; Vaciar tiquete. Panel derecho: Botones rápidos (con "Quedan N"/"Agotado"), Total a cobrar, Cobrar F12. |
| Ventana **Cobrar** | Formas: Efectivo, SINPE Móvil, Tarjeta, Crédito (fiado), Mixto. Total y Vuelto; Paga con (Pago exacto, ₡1 000 … ₡20 000); cliente (crédito/mixto) con su deuda; montos del mixto (efectivo, SINPE, tarjeta, crédito); teléfono SINPE del negocio; aviso de límite de crédito; Imprimir tiquete; Cancelar (Esc); Confirmar cobro (Enter). |
| Ventana **Artículo común** | Descripción, Precio unitario, Cantidad; Cancelar; Agregar al tiquete. |
| Ventanas **Entrada F7 / Salida F8** | Efectivo disponible (salida), Monto, Concepto; Cancelar; Guardar. |
| Ventana **Tickets en espera (F6)** | Lista de tickets del turno; recuperar uno (pregunta si hay venta en curso). |
| Ventana **Ventas del día** | Filtros Todas / Completadas / Anuladas / En espera; totales por forma de pago; por ticket: Reimprimir, Eliminar (pide motivo; anula); Cerrar. |
| **Clientes** (`ModuloClientes`) | Filtros (todos / con deuda …), Por cobrar, Buscar cliente, Nuevo cliente (Nombre, Teléfono, Notas; Guardar Cliente). Cuenta del cliente: Debe en total, crédito restante, Eliminar, Registrar abono, Prestar efectivo, efectivo disponible, movimientos. Ventana de operación: Monto, Saldar todo, Método de pago del abono, Concepto, Confirmar Operación. |
| **Productos** (`ModuloProductosInventario`) | Buscar, filtros de existencia (todos / por agotarse / agotados) y de proveedor, Historial (kardex, admin con la opción activa), Nuevo producto. Por producto: Ajustar existencia, Editar, Eliminar. Formulario: Código (Sugerir 01-99), Nombre, Proveedor, Costo, Precio de venta, Controlar existencia, Existencia inicial, Mostrar como botón rápido, Cancelar (Esc), Guardar. Ventana Actualizar stock: Operación (entrada, merma, ajuste ±), Cantidad, Observación. |
| **Proveedores** (`ModuloProveedores`) | Hoy / 7 días / Este mes / otro rango (Desde, Hasta, consultar); ventas, costo y ganancia por proveedor (ganancia solo admin); Administrar proveedores: nombre nuevo (Enter), Agregar/Renombrar, Renombrar, Eliminar. |
| **Corte** (`ModuloCorteReportes`) | Corte de caja / Reportes. Corte: Mi turno, Día completo, Otro día (lista y fecha), Actualizar, Hoja (imprimir carta), Tiquete. Hoja del corte: encabezado, KPIs, Dinero en la gaveta, Ventas por forma de pago, Turnos del día (con Al abrir y Dejó en caja), Entradas, salidas y anulaciones, alerta entre turnos. Cierre (último bloque): Contar billetes y monedas (13 denominaciones, Borrar conteo), Debería haber, Contado, diferencia, Dejar en caja, Observaciones, Cerrar turno y salir. Reportes: Un día / 7 días / Este mes / Intervalo, gráfico, formas de pago, departamentos, top de productos, anulaciones. |
| **Ajustes** (`ModuloConfiguracion`, solo admin) | 13 secciones: Datos y logo · Tema de color · Tiquete · Formas de pago y crédito · Corte de caja · Módulos y opciones · Impresora · Lector de códigos · Cajón de dinero · Cajeros (crear, editar, cambiar rol, eliminar) · Respaldos (rutas local, USB, reportes CSV, Excel diario; Respaldar ahora; Regenerar Excel diario; avisos) · Productos CSV · Base de datos (VACUUM y copia). Pie: Hay cambios sin guardar, Descartar, Guardar cambios (Ctrl+S). |
| **Productos CSV** (`ProductosCsv`) | Exportar productos; Elegir archivo CSV; Asignar columnas (encabezado sí/no, 10 datos con su columna, Revisar con estas columnas); Vista previa (crear / actualizar / sin cambios / errores y avisos); Cancelar; Aplicar cambios. |
| **Error inesperado** (`ErrorBoundary`) | Recargar; Limpiar carrito y recargar. |

### 1.2 Atajos de teclado

| Tecla | Dónde | Qué hace |
|---|---|---|
| F1 · F2 · F3 · F4 | Toda la app (con sesión, sin ventana abierta) | Ventas · Clientes (si está activo) · Productos · Proveedores |
| F6 · F7 · F8 | Ventas | Tickets en espera · Entrada · Salida |
| F12 | Ventas | Cobrar (con artículos en el tiquete) |
| Enter | Ingreso, Abrir turno, Cobrar, ventanas, cierres | Ingresar, abrir, confirmar, guardar, cerrar turno |
| Enter | Lector | Agrega el código (también si el foco está fuera del campo: las teclas van al lector) |
| ↑ ↓ | Lector con sugerencias | Elegir producto |
| Esc | Ventas | Cierra la ventana abierta (cobro, artículo común, F7/F8, espera, ventas del día) o limpia la búsqueda |
| Esc | Salir, Productos, Ajustes (cajeros) | Cancelar, limpiar formulario, cerrar edición |
| Ctrl+S | Ajustes | Guardar la sección |
| `-`, `e`, `E` | Campos de montos y cantidades | Bloqueados (sin negativos ni notación científica) |
| Retroceso | Ventas (foco fuera del lector) | Borra en el lector |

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

| Proceso | Cuándo | Dónde |
|---|---|---|
| Respaldo al iniciar | Lanzador de Windows, antes de abrir (y antes de migrar si cambió la instalación) | `Iniciar_CajaPOS.vbs` → `cajapos:respaldo inicio` |
| Respaldo diario | 3 s después de ingresar, una vez por día | `POST sistema/respaldo-diario` → proceso aparte |
| Respaldo al cerrar turno | Cada cierre | `TurnoCajaController@cerrar` → proceso aparte (local + USB, conserva 30) |
| Excel diario | Cada cierre y botón "Regenerar" | `cajapos:excel-diario` (pendiente si el archivo está abierto) |
| Productos CSV | Subir, analizar, aplicar, exportar | `cajapos:productos-csv` (respaldo antes de aplicar) |
| Carrito en `localStorage` | Cada cambio del tiquete (500 ms) y al cerrar la ventana | `PosContext`; se borra al cobrar, poner en espera o cambiar de turno |
| Recarga del catálogo | Al ingresar, al continuar turno, tras cambios en Productos/Clientes/CSV | `recargarCatalogos` (productos, clientes, departamentos, configuración, turno) |
| Sesión vencida | Cualquier 401 | Vuelve al ingreso sin borrar el tiquete |
| Turno desactualizado | Error de turno (422) | Recarga el turno activo |
| Asistente de primer arranque | Mientras `asistente_completado` = 0 | Bloquea abrir turno; solo el admin lo completa |
| Tickets en espera al cerrar | Cada cierre | Se anulan como "descartados" (no cuentan como anulaciones) |

### 1.5 Claves de configuración

| Clave | Afecta |
|---|---|
| `nombre_negocio`, `cedula_negocio`, `telefono_negocio`, `direccion_negocio` | Barra lateral, ingreso y encabezado del tiquete |
| `logo_archivo` | Logo en barra e ingreso (nunca en el tiquete) |
| `tema_color` | Uno de los 8 temas (todas las pantallas, también antes del ingreso) |
| `encabezado_ticket`, `mensaje_ticket` | Encabezado y pie del tiquete |
| `ancho_papel_mm` | Tiquete de 58 u 80 mm |
| `impresion_escpos_activa` | Imprimir tiquete al cobrar y el corte al cerrar |
| `impresion_silenciosa` | Crea/borra `impresion_silenciosa.activar` (Edge con `--kiosk-printing`) |
| `sinpe_telefono_receptor` | Teléfono SINPE en la ventana de cobro |
| `limite_credito_default` | Aviso (no bloqueo) al fiar y en la cuenta del cliente |
| `fondo_inicial_sugerido` | Apertura cuando no hay turno anterior |
| `modulo_clientes_activo` | Muestra u oculta Clientes (F2) |
| `panel_botones_rapidos` | Muestra u oculta los Botones rápidos |
| `habilitar_bitacora_kardex` | Botón Historial de existencias (admin) |
| `sonidos_caja` | Sonidos al agregar, error y cobrar |
| `ruta_respaldo_local`, `ruta_respaldo_usb`, `ruta_reportes_csv`, `ruta_excel_diario` | Carpetas (rutas completas; nunca dentro de `public/`) |
| `asistente_completado` | Asistente pendiente o no |
| `ultimo_respaldo`, `ultimo_respaldo_diario`, `excel_diario_estado` | Resultado de respaldos y Excel (avisos en Ajustes) |

Preferencia por usuario (no es clave del sistema): `tema_preferido` (modo claro u oscuro).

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

### Windows (no se puede probar aquí)

| Código | Situación | Tipo | Prueba |
|---|---|---|---|
| S-WIN-01 | Puerto propio 8170 en scripts, instalador, actualizador y `.env` | N | B:WindowsTest::scripts_usan_el_puerto_8170 (revisión estática); **manual** en Windows |
| S-WIN-02 | Detener solo cierra el PHP de la carpeta de CajaPOS | P | B:WindowsTest::detener_solo_cierra… (estática); **manual** con PanPOS abierto |
| S-WIN-03 | El lanzador abre la ventana solo si responde CajaPOS | E | B:WindowsTest::estado_publico_identifica_a_cajapos; **manual** con el puerto ocupado |
| S-WIN-04 | Rutas con espacios; permisos de usuario sin administrador | L/P | **Manual** |
| S-WIN-05 | Reinstalar/actualizar nunca borra la base ni los respaldos | E | **Manual** (revisado en el `.iss`: base y `.env` solo si no existen; `storage\` excluido) |
| S-WIN-06 | Impresión real (térmica, silenciosa) y cajón | N | **Manual** (hardware) |

**Por qué hay situaciones manuales:** dependen de Windows (VBScript, PowerShell, Inno Setup, bloqueo de
archivos de Excel, rutas `C:\`), del hardware (impresora, cajón, lector físico, USB real) o de la vista humana
(legibilidad de los temas). Se listan, paso a paso, en `docs/INFORME_VERIFICACION.md`.
