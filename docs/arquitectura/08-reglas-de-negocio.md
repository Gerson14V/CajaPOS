# 08 · Reglas de negocio

Todas las reglas que impone el código, con el lugar donde viven. Las del backend son las que valen: el
frontend repite algunas para responder al instante, pero el servidor vuelve a validarlas siempre.

## Cantidades, precios y montos

| Regla | Dónde |
|---|---|
| Cantidades y existencias son **enteras**. No hay venta por peso ni decimales. | `integer` en las migraciones; `items.*.cantidad: integer\|min:1`; `Math.floor` en `PosContext`. |
| Montos con 2 decimales (`decimal(10,2)`), redondeados con `round(…, 2)`. | Migraciones y servicios. |
| El precio de un producto de catálogo **siempre sale de la base** al cobrar; el que manda el navegador se ignora. | `VentaService::procesarVenta`. |
| `subtotal = round(cantidad × precio, 2)`; `total = suma de subtotales`. | `VentaService`. |
| Una venta cobrada debe tener **total mayor a ₡0**. | `VentaService`. |
| La suma de los pagos debe igualar el total, con **tolerancia de ₡0,05**. | `VentaService`. |
| Cada línea guarda `costo_unitario_historico` (el `precio_compra` del momento): la ganancia histórica no cambia si cambia el costo. | `VentaService`, reportes. |
| Ganancia = `subtotal − cantidad × costo_unitario_historico`. | `TurnoCajaService`, `ReporteBackupController`. |
| Sin impuestos (IVA) ni facturación electrónica. El tiquete dice **"Comprobante interno - no válido como factura"**. | `utils/ticket.ts`. |

## Numeración

| Regla | Dónde |
|---|---|
| `numero_ticket`: folio global único y creciente (`max + 1`), para auditoría. | `VentaService`. |
| `numero_dia`: número visible del tiquete, reinicia cada día (`max del día + 1`). | `VentaService::siguienteNumeroDia`. |
| Un ticket en espera cobrado o vuelto a guardar **otro día** toma el número y la fecha de ese día. | `VentaService`. |
| Turnos: `numero_dia` 1, 2… reinicia cada día. | `TurnoCajaService::abrirTurno`. |
| En pantalla y en el tiquete se muestra el número del día; el folio aparece como "Folio". | `numeroTicket`, `numeroTurno` en `ticket.ts`. |

## Turnos y caja

| Regla | Dónde |
|---|---|
| **Un solo turno abierto** en todo el sistema (una caja por negocio). | `abrirTurno` + índice único parcial en SQLite. |
| No se abre turno mientras el **asistente** esté pendiente. | `abrirTurno`. |
| No se vende, anula ni registra movimientos con el turno **cerrado**. | `VentaService`, `TurnoCajaService`. |
| **Efectivo esperado** = fondo + ventas en efectivo + entradas + abonos en efectivo − salidas − préstamos en efectivo. Tarjeta, SINPE y crédito no entran en la gaveta. | `calcularEfectivoDisponible`. |
| Una **salida o préstamo en efectivo** no puede superar el efectivo disponible. | `registrarMovimientoCaja`. |
| Montos de movimientos: mínimo ₡1; concepto obligatorio. | `TurnoCajaController`, `ClienteController`. |
| **Arqueo**: `diferencia = contado − esperado` (positivo = sobrante, negativo = faltante). | `cerrarTurno`. |
| Al cerrar, los tickets en espera se anulan con un motivo fijo y **no** cuentan como anulaciones. | `cerrarTurno`, `sinEsperasDescartadas`. |
| Un turno puede seguir abierto varios días; el **corte del día** usa la fecha real de cada venta y, como efectivo inicial, el que tenía el **primer** turno al empezar el día. La apertura de los turnos siguientes no se suma (es el efectivo que dejó el anterior); su diferencia al abrir sí entra en lo esperado, aparte. Contado del día = esperado + suma de las diferencias de cada turno. La interfaz recomienda cerrar el turno a diario. | `obtenerResumenDia`, `App.tsx`. |
| Al cerrar se guarda lo contado y lo que se **deja en caja** (vacío: todo lo contado); el resto va a la caja fuerte y no es salida F8 ni cambia el arqueo del turno. La apertura siguiente se prellena con lo dejado por el último turno cerrado (una sola caja) y, si el cajero pone otro monto, la diferencia queda como **alerta entre turnos**, separada de las ventas y del faltante/sobrante. | `cerrarTurno`, `abrirTurno`, `efectivoDejadoPorUltimoTurno`. |

## Existencias (inventario)

| Regla | Dónde |
|---|---|
| Las existencias **solo cambian con un movimiento** de kardex (`entrada`, `ajuste`, `merma`, `venta`, `anulacion`); nunca se editan directo. | `InventarioService::registrarMovimiento`; `ProductoController::update` no acepta `stock_actual`. |
| `entrada` y `anulacion` suman; `merma` y `venta` restan; `ajuste` lleva su signo. | `InventarioService`. |
| Si el producto controla existencias, **no pueden quedar negativas**. | `InventarioService`. |
| Al cobrar, las existencias deben alcanzar **sumando todas las líneas** del mismo producto. | `VentaService`. |
| Productos con `controlar_stock = false` se venden sin límite y sin movimientos. | `VentaService`. |
| El stock inicial de un producto nuevo entra como movimiento `entrada`; el de uno importado por CSV, como `ajuste`. | `ProductoController::store`, `ProductosCsvService::aplicar`. |
| La importación CSV **no cambia las existencias de productos que ya existen** (la vista previa lo avisa). | `ProductosCsvService::validarFila` y `aplicar`. |
| Importar: código, nombre y precio de venta son obligatorios; existencias enteras de 0 o más; precios de 0 o más en cualquier formato (`1.500,50`, `1,500.50`, `₡1 500`); un código repetido en el archivo es error; una sola fila con error impide aplicar. Departamentos iguales sin importar mayúsculas ni tildes. | `ProductosCsvService::analizar`, `validarFila`. |
| Importar: campos sin asignar toman valores por defecto (departamento General o el que ya tiene, costo 0, controlar existencias solo si el archivo las trae, activo sí). Antes de aplicar se respalda la base. | `ProductosCsvService`. |
| El Excel diario tiene una fila por día de **apertura** de turno (un turno que pasa la medianoche es del día de apertura), con las ventas completadas y el arqueo de todos sus turnos cerrados (mismo criterio que el corte del día, sin contar dos veces la apertura; columna F con la alerta entre turnos). Estado: contado − esperado redondeado a céntimos: menor a 0 faltante, 0 exacto, mayor a 0 sobrante. Se regenera completo en cada cierre. | `ExcelDiarioService::filas`. |
| Un producto inactivo no se puede vender. | `VentaService`. |
| "Por agotarse" = controla existencias y quedan `max(5, stock_minimo)` o menos; "agotado" = 0. | `ModuloProductosInventario`, botones rápidos. |
| Códigos cortos: `01`–`99` para teclear rápido; un dígito suelto se completa con 0. | `Producto::siguienteCodigoCortoDisponible`, `ModuloVentas`. |

## Crédito (fiado), préstamos y abonos

| Regla | Dónde |
|---|---|
| **Saldo del cliente = fiados de ventas completadas + préstamos − abonos**, mínimo 0. Siempre se recalcula desde el libro; nunca se suma o resta a mano. | `ClienteService::recalcularSaldo`. |
| Un pago `credito` exige **cliente activo**. | `VentaService`. |
| El cliente solo se asocia a una venta si hay crédito (o si queda en espera). | `ModuloVentas::confirmarVenta`. |
| `limite_credito_default` **solo advierte**, no bloquea; 0 o vacío = sin límite; negativo o con letras se rechaza al guardar. | `ModuloVentas`, `ModuloClientes`, `actualizarConfiguracion`. |
| Abono: el cliente debe tener deuda y el abono no puede superarla. | `registrarMovimientoCaja`. |
| Un cliente inactivo no recibe préstamos ni fiados. | `TurnoCajaService`, `VentaService`. |
| **No se anula un fiado sobre el que ya hubo abonos** (el saldo quedaría negativo y se ocultaría). | `VentaService::anularVenta` con `saldoLibro`. |
| No se desactiva ni elimina un cliente con deuda. Con historial se desactiva; sin historial se borra. | `ClienteController`. |

## Anulaciones

- Requieren motivo (máx. 255). No se anula dos veces ni en un turno cerrado.
- Devuelven las existencias (movimiento `anulacion`) y recalculan el saldo del cliente.
- Guardan quién y cuándo anuló.

## Usuarios y permisos

Solo dos roles: **`admin`** y **`cajero`**.

| Acción | Admin | Cajero |
|---|:-:|:-:|
| Vender, cobrar, poner en espera, anular | ✔ | ✔ |
| Entradas, salidas, préstamos, abonos | ✔ | ✔ |
| Abrir y cerrar turno, ver corte y reportes | ✔ | ✔ |
| Clientes, productos, proveedores, ajustes de existencias | ✔ | ✔ |
| Ver la **ganancia** en Corte, Reportes y Proveedores | ✔ | ✖ (oculta en la interfaz) |
| Ajustes (Configuración), usuarios, logo, tema | ✔ | ✖ (`EnsureAdmin`, 403) |
| Asistente, respaldo manual, productos CSV, bitácora de kardex | ✔ | ✖ |
| Cambiar su propio modo claro u oscuro | ✔ | ✔ |

Notas:

- El cajero **sí ve el costo** (`precio_compra`) y la ganancia por unidad en Productos **por decisión del
  negocio** (puede crear y editar productos). La interfaz solo le oculta la ganancia general en Corte,
  Reportes y Proveedores; la API le envía el costo igual (registrado en `docs/REVISION_CLAUDE.md`).
- El sistema siempre conserva **al menos un administrador activo**: no se puede degradar, desactivar ni
  eliminar al último.
- Nadie puede desactivarse ni eliminarse a sí mismo, ni a quien tiene el turno abierto.
- Username único **sin distinguir mayúsculas** y sin espacios a los lados. Contraseña: mínimo 4 al crear o
  editar un usuario, mínimo 6 en el asistente.
- Un ingreso nuevo **revoca las sesiones anteriores** del mismo usuario; los tokens vencen a las 20 h.
- Usuarios, clientes, productos y departamentos con historial **no se borran**: se desactivan (los
  usuarios y productos además liberan su username o código con un sufijo).

## Configuración

- Solo se guardan claves de la lista blanca `CLAVES_CONFIG_PERMITIDAS`, y todo en una transacción.
- `tema_color` debe ser uno de los 8 temas.
- Las rutas de respaldo y reportes deben ser absolutas, sin `..` y fuera de `public/`.
- El logo: PNG, JPG o WEBP de hasta 1 MB (SVG no, porque puede llevar scripts). Nunca se imprime.
