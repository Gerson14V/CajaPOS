# 04 · Base de datos

CajaPOS guarda todo en **un solo archivo SQLite**: `backend/database/database.sqlite`. No hay servidor de
base de datos que instalar, arrancar ni mantener; respaldar es copiar un archivo.

Fuentes: `backend/database/migrations/*.php`, `backend/app/Models/*.php`, `backend/config/database.php`,
`backend/app/Providers/AppServiceProvider.php` y `backend/database/seeders/DatabaseSeeder.php`.

## Diagrama entidad-relación

```mermaid
erDiagram
    usuarios ||--o{ turnos_caja : "abre"
    usuarios ||--o{ ventas : "registra"
    usuarios ||--o{ ventas : "anula (anulada_por_usuario_id)"
    usuarios ||--o{ movimientos_caja : "registra"
    usuarios ||--o{ movimientos_inventario : "registra"
    usuarios ||--o{ personal_access_tokens : "tokenable"
    departamentos ||--o{ productos : "agrupa"
    productos ||--o{ movimientos_inventario : "kardex"
    productos |o--o{ detalle_ventas : "producto_id (nulo = artículo común)"
    turnos_caja ||--o{ ventas : "contiene"
    turnos_caja ||--o{ movimientos_caja : "contiene"
    clientes |o--o{ ventas : "fiado"
    clientes |o--o{ movimientos_caja : "préstamo / abono"
    ventas ||--|{ detalle_ventas : "líneas"
    ventas ||--o{ pagos_venta : "pagos"

    usuarios {
        bigint id PK
        string nombre
        string username UK
        string password "bcrypt (cast hashed)"
        enum rol "admin | cajero"
        bool activo
        enum tema_preferido "light | dark"
    }
    configuracion_sistema {
        bigint id PK
        string clave UK
        text valor
        string descripcion
    }
    departamentos {
        bigint id PK
        string nombre UK
        bool activo
    }
    productos {
        bigint id PK
        bigint departamento_id FK
        string codigo_barras UK
        string nombre
        decimal precio_compra
        decimal precio_venta
        bool controlar_stock
        int stock_actual
        int stock_minimo
        bool mostrar_boton_rapido
        bool activo
    }
    movimientos_inventario {
        bigint id PK
        bigint producto_id FK
        bigint usuario_id FK
        enum tipo "entrada|ajuste|merma|venta|anulacion"
        int cantidad "con signo"
        int stock_anterior
        int stock_nuevo
        string motivo
        timestamp created_at
    }
    clientes {
        bigint id PK
        string nombre
        string telefono
        text notas
        decimal saldo_deudor "calculado desde el libro"
        bool activo
    }
    turnos_caja {
        bigint id PK
        bigint usuario_id FK
        int numero_dia
        datetime fecha_apertura
        datetime fecha_cierre
        enum estado "abierto | cerrado"
        decimal monto_inicial
        decimal total_efectivo_esperado
        decimal total_efectivo_contado
        decimal diferencia_arqueo
        decimal efectivo_dejado_caja "nullable"
        decimal diferencia_apertura "nullable"
        text observaciones
    }
    movimientos_caja {
        bigint id PK
        bigint turno_id FK
        bigint usuario_id FK
        bigint cliente_id FK "nullable"
        enum tipo "entrada|salida|prestamo_cliente|abono_cliente"
        enum metodo_pago "efectivo|tarjeta|sinpe"
        decimal monto
        string concepto
        string idempotency_key UK
        timestamp created_at
    }
    ventas {
        bigint id PK
        bigint numero_ticket UK "folio global"
        int numero_dia "número visible del día"
        string idempotency_key UK
        bigint turno_id FK
        bigint usuario_id FK
        bigint cliente_id FK "nullable"
        decimal total
        enum estado "completada|en_espera|anulada"
        string motivo_anulacion
        bigint anulada_por_usuario_id FK
        datetime fecha_anulacion
    }
    detalle_ventas {
        bigint id PK
        bigint venta_id FK
        bigint producto_id FK "nullable"
        string descripcion_producto
        int cantidad
        decimal costo_unitario_historico
        decimal precio_unitario
        decimal subtotal
    }
    pagos_venta {
        bigint id PK
        bigint venta_id FK
        enum metodo_pago "efectivo|tarjeta|sinpe|credito"
        decimal monto
        decimal monto_recibido
        decimal vuelto_entregado
    }
```

> En la interfaz, la tabla `departamentos` se presenta como **"Proveedores"** (módulo Proveedores y
> mensajes como "No se puede eliminar el proveedor…"). En la base y el código se llama departamento.

## Tablas

Todas las tablas con `timestamps()` tienen `created_at` y `updated_at`. Los montos son `decimal(10,2)`;
**las cantidades y existencias son enteras** por regla de negocio (ver [08](08-reglas-de-negocio.md)).

### `usuarios`
| Columna | Tipo | Notas |
|---|---|---|
| `id` | bigint PK | |
| `nombre` | string | Nombre visible. |
| `username` | string, único | El login compara sin distinguir mayúsculas ni espacios (`UsuarioConfigController::login`). |
| `password` | string | Hash bcrypt: el modelo `Usuario` usa el cast `hashed`. Oculto en JSON (`$hidden`). |
| `rol` | enum `admin`/`cajero` | Por defecto `cajero`. |
| `activo` | bool | Un usuario "eliminado" con historial queda `activo = false` y su username se renombra con sufijo `_del_{id}_{time}`. |
| `tema_preferido` | enum `light`/`dark` | Modo claro u oscuro de cada usuario. |

El modelo `Usuario` extiende `Authenticatable` y usa `HasApiTokens` (Sanctum).

### `configuracion_sistema`
Almacén clave → valor (texto). Lo leen el backend y el frontend (`GET /api/configuracion`).

| Clave | Quién la crea | Uso |
|---|---|---|
| `nombre_negocio` | seeder (`Mi negocio`), asistente | Barra lateral, login, tiquete. |
| `asistente_completado` | seeder (`0`), asistente (`1`) | Mientras sea `0` no se puede abrir turno. Si la clave no existe se da por completado. |
| `tema_color` | seeder (`azul`) | Uno de 8 temas: `azul, verde, turquesa, morado, vino, terracota, cafe, grafito`. |
| `modulo_clientes_activo` | seeder (`1`) | Muestra u oculta Clientes (F2). |
| `panel_botones_rapidos` | seeder (`1`) | Muestra u oculta los Botones rápidos en caja. |
| `impresion_escpos_activa` | seeder (`0`) | Imprimir tiquete al cobrar. |
| `ancho_papel_mm` | seeder (`80`) | 58 u 80 mm. |
| `ruta_respaldo_local` | seeder (vacío) | Vacío = `storage/app/backups`. |
| `ruta_respaldo_usb` | seeder (vacío) | Copia opcional en USB. |
| `ruta_reportes_csv`, `cedula_negocio`, `telefono_negocio`, `direccion_negocio`, `encabezado_ticket`, `mensaje_ticket`, `sinpe_telefono_receptor`, `limite_credito_default`, `fondo_inicial_sugerido`, `impresion_silenciosa`, `sonidos_caja`, `habilitar_bitacora_kardex` | Configuración | Solo existen si el administrador las guarda. Lista blanca en `UsuarioConfigController::CLAVES_CONFIG_PERMITIDAS`. |
| `logo_archivo` | `LogoService` | Nombre del archivo del logo en `storage/app/private/logo`. |
| `ultimo_respaldo` | `BackupService::ejecutar` | JSON con el resultado del último respaldo (o su error). |
| `ultimo_respaldo_diario` | `BackupService::ejecutar('diario')` | Fecha del último respaldo diario exitoso. |

### `departamentos`
`nombre` único y `activo`. El seeder crea **"General"** para poder vender desde el primer minuto. Uno que
tuvo productos no se borra: queda inactivo (`DepartamentoController::destroy`).

### `productos`
| Columna | Notas |
|---|---|
| `departamento_id` | FK con `restrictOnDelete`: no se puede borrar un departamento con productos. |
| `codigo_barras` | Único. Los códigos de 2 dígitos (`01`–`99`) son "códigos cortos" para teclear rápido (`Producto::siguienteCodigoCortoDisponible`). Al eliminar un producto con ventas se le agrega el sufijo `_DEL_{id}_{time}` para liberar el código. |
| `precio_compra` | Costo; se copia a `detalle_ventas.costo_unitario_historico` al vender. |
| `precio_venta` | Precio autoritativo: el servidor lo usa al cobrar, no el que manda el navegador. |
| `controlar_stock` | Si es falso, no se validan ni descuentan existencias. |
| `stock_actual`, `stock_minimo` | Enteros. Solo cambian mediante `InventarioService::registrarMovimiento`. |
| `mostrar_boton_rapido` | Aparece en el panel de Botones rápidos. |
| `activo` | Borrado lógico. |

Índices: `(activo, mostrar_boton_rapido)`, `(departamento_id, activo)`.

### `movimientos_inventario` (kardex)
Cada cambio de existencias deja una fila con `stock_anterior`, `cantidad` (con signo) y `stock_nuevo`.
Solo tiene `created_at` (`UPDATED_AT = null`): es un libro de solo agregar. Índice `(producto_id, created_at)`.

### `clientes`
`saldo_deudor` **no se edita a mano**: lo recalcula `ClienteService::recalcularSaldo` desde el libro
(fiados + préstamos − abonos). Índice `(activo, nombre)`.

### `turnos_caja`
Un turno = el periodo de trabajo de una caja, desde la apertura con fondo hasta el cierre con arqueo.
`total_efectivo_esperado`, `total_efectivo_contado` y `diferencia_arqueo` se llenan al cerrar, junto con
`efectivo_dejado_caja` (lo que queda en la gaveta para el turno siguiente; lo demás fue a la caja fuerte).
`diferencia_apertura` = lo que puso el cajero al abrir − lo que dejó el turno anterior (alerta de arqueo
entre turnos; vacía en el primer turno). Ambas quedan vacías en los turnos anteriores a este cambio:
sin `efectivo_dejado_caja` se entiende que se dejó todo lo contado.
`numero_dia` es el número visible (1, 2…) que reinicia cada día. Índice `(estado, fecha_apertura)` y un
**índice único parcial** `turnos_caja_un_solo_abierto_idx ON turnos_caja (estado) WHERE estado = 'abierto'`,
que hace imposible a nivel de base tener dos turnos abiertos.

### `movimientos_caja`
Dinero que entra o sale de la caja sin ser una venta: `entrada`, `salida`, `prestamo_cliente`,
`abono_cliente`. `idempotency_key` único evita duplicados al reintentar. Índices `(turno_id, tipo)` y
`(cliente_id, tipo)`.

### `ventas`
| Columna | Notas |
|---|---|
| `numero_ticket` | Folio global único y creciente (auditoría). |
| `numero_dia` | Número que ve el cliente; reinicia cada día. |
| `idempotency_key` | Única: un reintento del mismo cobro devuelve la venta ya guardada. |
| `estado` | `completada`, `en_espera` (ticket apartado sin cobrar) o `anulada`. |
| `motivo_anulacion`, `anulada_por_usuario_id`, `fecha_anulacion` | Se llenan al anular. Los tickets en espera que quedan al cerrar el turno se anulan con el motivo fijo `TurnoCajaService::MOTIVO_ESPERA_DESCARTADA` y no cuentan como anulaciones en los reportes. |

Índices: `(turno_id, estado)`, `(cliente_id, estado)`, `(estado, created_at)`, `created_at`.

### `detalle_ventas`
Una fila por línea del tiquete. `producto_id` nulo = **Artículo común** (venta de algo sin código, con
precio escrito a mano). `descripcion_producto` y `precio_unitario` se copian al vender, así el tiquete
histórico no cambia si el producto cambia después. `cascadeOnDelete` desde `ventas`. Índices `venta_id` y
`producto_id`.

### `pagos_venta`
Una venta puede tener varios pagos (pago mixto). `metodo_pago`: `efectivo`, `tarjeta`, `sinpe`, `credito`
(fiado). `monto_recibido` y `vuelto_entregado` solo se guardan para efectivo. Índices `(venta_id, metodo_pago)`
y `(metodo_pago, venta_id)`.

### `personal_access_tokens`
Tabla estándar de Laravel Sanctum para los tokens Bearer.

## Migraciones en orden

| # | Archivo | Qué hace |
|---|---|---|
| 1 | `2026_11_17_152759_create_usuarios_table` | Tabla `usuarios`. |
| 2 | `2026_11_17_152800_create_configuracion_sistema_table` | Tabla clave/valor. |
| 3 | `2026_11_17_152801_create_departamentos_table` | Departamentos. |
| 4 | `2026_11_17_152802_create_productos_table` | Productos e índices. |
| 5 | `2026_11_17_152803_create_movimientos_inventario_table` | Kardex. |
| 6 | `2026_11_17_152804_create_clientes_table` | Clientes. |
| 7 | `2026_11_17_152805_create_turnos_caja_table` | Turnos. |
| 8 | `2026_11_17_152806_create_movimientos_caja_table` | Movimientos de caja. |
| 9 | `2026_11_17_152807_create_ventas_table` | Ventas. |
| 10 | `2026_11_17_152808_create_detalle_ventas_table` | Líneas de venta. |
| 11 | `2026_11_17_152809_create_pagos_venta_table` | Pagos. |
| 12 | `2026_11_17_165833_create_personal_access_tokens_table` | Tokens de Sanctum. |
| 13 | `2026_11_20_000001_add_performance_indexes_to_panpos` | Índices `ventas(estado, created_at)` y `detalle_ventas(producto_id)`. El nombre del archivo conserva "panpos" (proyecto del que nació CajaPOS) porque una migración publicada no se renombra. |
| 14 | `2026_11_20_000002_harden_ventas_and_turnos_integrity` | `ventas.idempotency_key` único e índice parcial de un solo turno abierto (solo en SQLite). |
| 15 | `2026_11_23_000001_add_idempotency_to_movimientos_caja` | `movimientos_caja.idempotency_key` e índice `(cliente_id, tipo)`. Idempotente (`hasColumn`/`hasIndex`). |
| 16 | `2026_11_25_000001_add_numero_dia_to_ventas` | `ventas.numero_dia` y numeración retroactiva por día de las ventas existentes (por lotes de 500). |
| 17 | `2026_11_29_000001_add_numero_dia_to_turnos_caja` | `turnos_caja.numero_dia` con numeración retroactiva. |
| 18 | `2026_12_02_000001_add_metodo_pago_index_to_pagos_venta` | Índice `(metodo_pago, venta_id)`. |

Regla del proyecto: **nunca se edita una migración publicada**; todo cambio es una migración nueva. Por eso
`backend/pint.json` excluye `database/migrations` del formateador.

## Seeder (arranque vacío)

`DatabaseSeeder` crea solo lo indispensable, con `firstOrCreate` (se puede correr varias veces sin duplicar):

1. Usuario `admin` / contraseña temporal `admin123`, rol `admin`. El asistente obliga a cambiarla y no
   acepta la misma.
2. Las claves de configuración de la tabla anterior.
3. El departamento **"General"**.

No crea productos, clientes ni datos de ejemplo.

## Modo seguro de SQLite: WAL + `synchronous=FULL`

Configurado en `backend/config/database.php`, conexión `sqlite`:

```php
'busy_timeout' => 5000,
'journal_mode' => 'WAL',
'synchronous' => 'FULL',
'transaction_mode' => 'IMMEDIATE',
```

Y en cada conexión nueva (`AppServiceProvider::boot`, evento `ConnectionEstablished`):
`PRAGMA foreign_keys = ON`, `temp_store = MEMORY` y `cache_size = -8000` (8 MB, pensado para 4 GB de RAM).

**Por qué:**

- **WAL (Write-Ahead Logging):** las escrituras van a un archivo `-wal` y luego se integran. Lecturas y
  escritura no se bloquean entre sí, y un corte a mitad de escritura no corrompe el archivo principal.
- **`synchronous=FULL`:** SQLite espera a que el sistema operativo confirme que los datos están en disco
  antes de dar la transacción por hecha. Es más lento que `NORMAL`, pero en una caja **una venta cobrada
  no puede perderse** si se va la luz un segundo después. El costo se compensa con otras decisiones:
  Sanctum no escribe `last_used_at` en cada petición (`config/sanctum.php`) y el catálogo vive en el
  navegador.
- **`transaction_mode = IMMEDIATE`:** la transacción toma el bloqueo de escritura desde el inicio y evita
  errores "database is locked" a mitad de un cobro cuando corre a la vez un proceso de fondo (respaldo,
  CSV). `busy_timeout = 5000` hace esperar hasta 5 s en lugar de fallar.
- **Bloqueos de fila:** los servicios usan `lockForUpdate()` en turno, producto, venta y cliente. SQLite no
  tiene bloqueo por fila y la gramática SQLite de Laravel no agrega `FOR UPDATE`; la protección real viene
  de la transacción `IMMEDIATE`, que serializa las escrituras. El código queda listo si algún día se usa
  otro motor.

## Respaldos de la base

Los respaldos usan `VACUUM INTO` (copia íntegra y compactada, válida aunque WAL esté activo). Detalle en
[09-confiabilidad.md](09-confiabilidad.md).
