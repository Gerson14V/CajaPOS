# 12 · Glosario, límites y fuera de alcance

## Glosario

| Término | Significado en CajaPOS |
|---|---|
| **Turno** | Periodo de trabajo de la caja, desde que se abre con un fondo hasta que se cierra con el conteo de efectivo. Solo puede haber uno abierto. Tabla `turnos_caja`. |
| **Fondo inicial** | Efectivo con que se abre la gaveta (`monto_inicial`). Hay un valor sugerido en Configuración. |
| **Gaveta** | Cajón del dinero en efectivo. "Efectivo esperado" es lo que debería haber en ella. |
| **Arqueo** | Contar el efectivo al cerrar y compararlo con el esperado. `diferencia_arqueo` = contado − esperado. |
| **Sobrante / faltante** | Diferencia positiva o negativa del arqueo. |
| **Corte** | Resumen de un turno o de un día: ventas por método de pago, gaveta, departamentos, productos, movimientos y anulaciones. |
| **Fiado / crédito** | Venta que el cliente paga después (`metodo_pago = credito`). Suma a su deuda. |
| **Abono** | Pago de un cliente a su deuda (`abono_cliente`), en efectivo, tarjeta o SINPE. |
| **Préstamo** | Dinero que sale de la gaveta hacia un cliente (`prestamo_cliente`); suma a su deuda. |
| **Saldo deudor** | Deuda de un cliente, siempre calculada como fiados + préstamos − abonos. |
| **Entrada / salida** | Dinero que entra o sale de la caja sin ser venta (cambio, pago a un proveedor, retiro). F7 y F8. |
| **SINPE Móvil** | Transferencia bancaria inmediata por número de teléfono, muy usada en Costa Rica. |
| **Ticket / tiquete** | Comprobante de la venta. Es interno, **no** es una factura. |
| **Ticket en espera** | Venta guardada sin cobrar para atender a otro cliente; se recupera con F6. |
| **Artículo común** | Línea sin producto de catálogo, con descripción y precio escritos a mano. |
| **Código corto** | Código de barras de 2 dígitos (`01`–`99`) para productos sin código o de uso frecuente. |
| **Botones rápidos** | Productos que aparecen como botones en la pantalla de ventas. |
| **Departamento / proveedor** | Grupo de productos. En la base se llama `departamentos`; en pantalla, "Proveedores". |
| **Kardex** | Historial de cada cambio de existencias (`movimientos_inventario`), con la existencia anterior y la nueva. |
| **Merma** | Producto perdido, vencido o dañado que se descuenta del inventario. |
| **Anulación** | Dejar sin efecto una venta: devuelve las existencias y, si era fiada, la deuda. |
| **Folio / número del día** | `numero_ticket` es el folio global; `numero_dia` es el número visible, que reinicia cada día. |
| **Asistente** | Configuración guiada de primer arranque (nombre, logo, tema, papel, contraseña). |
| **Idempotencia** | Una operación repetida con la misma clave se registra una sola vez. |
| **Proceso en segundo plano** | `php artisan …` lanzado aparte para no bloquear al servidor de un solo hilo. |
| **WAL** | *Write-Ahead Logging*, modo de diario de SQLite resistente a cortes. |
| **PanPOS** | Sistema para una panadería del que nació CajaPOS. Solo queda en el nombre de una migración ya publicada. |

## Límites conocidos

Comportamientos reales del código actual (versión 1.0.5) que conviene conocer:

| Límite | Detalle |
|---|---|
| **Un solo hilo** | `php -S` atiende una petición a la vez; el diseño lo compensa, pero una consulta lenta retrasa todo lo demás. |
| **`APP_KEY` compartida** | La genera el empaquetado: todas las cajas instaladas con el mismo ZIP comparten la clave. Laravel la usa para cifrar, pero el código de CajaPOS no cifra nada con ella (no hay `Crypt` ni `encrypt` en `app/`) y la autenticación es por token Sanctum, que no depende de esa clave. |
| **`Detener_CajaPOS.bat`** | Si PowerShell falla, cierra **todos** los `php.exe` del equipo. |
| **Supervisor** | El contador de fallos no se reinicia: 5 caídas en total (no seguidas) dejan el servidor detenido hasta volver a abrir CajaPOS. |
| **Reinstalar encima** | El instalador no borra los bundles viejos de `public\assets` (el actualizador sí). |
| **Actualizador** | No espera a procesos `artisan` de fondo que sigan corriendo (por ejemplo un respaldo recién lanzado). |
| **El cajero ve el costo** | En Productos, por decisión del negocio; la API también le envía `precio_compra`. |
| **Restauración** | No hay botón para restaurar un respaldo; se hace a mano reemplazando `database.sqlite`. |
| **Saldo a favor** | No existe: el saldo del cliente nunca baja de 0, y por eso no se puede anular un fiado ya abonado. |
| **Límite de crédito** | Solo advierte; no bloquea la venta. |
| **CSV** | Las existencias de productos que ya existen no se importan (solo un aviso). Los departamentos de PanPOS (`departamento_id`) no se pueden traducir: los productos nuevos van a General. Una importación muy grande mantiene el bloqueo de escritura alrededor de un segundo por cada 5000 productos: mejor hacerla con la caja sin clientes. |
| **Reportes** | Las fechas disponibles en Corte cubren los últimos 120 días (máximo 90 días con datos); la bitácora de kardex muestra los últimos 200 movimientos. |
| **Pruebas** | El frontend, los scripts de Windows y la impresión no tienen pruebas automáticas (ver [11](11-pruebas.md)). |
| **Precios** | No hay un tope de precio: la columna es `decimal(10,2)`, pero SQLite no lo impone. |

Las decisiones abiertas y mejoras pospuestas están detalladas en `docs/REVISION_CLAUDE.md` y
`docs/REVISION_ANTIGRAVITY.md`.

## Fuera de alcance, a propósito

Estas exclusiones las fija la definición del proyecto (restricciones de `CLAUDE.md`, el archivo de reglas
del proyecto, que no está versionado). La columna "Por qué" explica el motivo según los requisitos; donde
la definición no da un motivo explícito, es la razón que se desprende de ellos.

| Fuera de alcance | Por qué |
|---|---|
| **IVA o cualquier impuesto** | El público son negocios pequeños que no necesitan desglosar impuestos en un comprobante interno. Agregarlos complica cada cálculo, el tiquete y los reportes. |
| **Factura electrónica de Hacienda** | Requiere internet, certificados y una integración que contradice "100 % sin internet". El tiquete lo aclara. |
| **Cantidades decimales / venta por peso** | Mantiene enteras las existencias y el kardex. Un "1,5 kg de arroz" se registra como un producto propio. |
| **Varias cajas / red** | Una PC por negocio: evita sincronización, conflictos y servidores de red. Un solo turno abierto. |
| **Nube / sincronización** | Sin internet; los respaldos van a disco local y USB. |
| **Más roles** | Solo `admin` y `cajero`. |
| **Datos de ejemplo** | La instalación arranca vacía, para no mezclar datos de prueba con los reales. |
| **Selector libre de colores** | Ocho temas predefinidos con contraste verificado en modo claro y oscuro. |
| **Logo en el tiquete** | El logo es solo de pantalla; la impresión térmica se mantiene simple y rápida. |
