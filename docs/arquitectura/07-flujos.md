# 07 · Flujos de punta a punta

Cada diagrama sigue una operación desde la pantalla (React) hasta la base (SQLite), pasando por la API y el
servicio. Nombres de archivos y métodos según el código.

## 1. Ingreso (login)

```mermaid
sequenceDiagram
    actor C as Cajero
    participant L as LoginTurnoModal
    participant X as PosContext
    participant A as UsuarioConfigController
    participant DB as SQLite
    C->>L: usuario + contraseña, Enter
    L->>A: POST /api/auth/login (timeout 60 s)
    A->>DB: busca username exacto, luego sin mayúsculas
    A->>A: Hash::check · ¿activo? · rehash si hace falta
    A->>DB: borra tokens previos, crea "cajapos-terminal"
    A-->>L: { usuario, token }
    L->>X: setAuthToken(token) en localStorage
    L->>X: recargarCatalogos()
    X->>A: GET productos, departamentos, clientes, configuracion, turnos/activo (en paralelo)
    A-->>X: catálogos
    alt falló alguna carga
        L->>X: borra el token y muestra error (no entra con datos vacíos)
    else hay turno abierto
        L->>L: "Turno N en curso": continuar o cerrarlo y abrir uno nuevo
    else sin turno
        L->>L: pantalla "Abrir turno"
    end
    Note over X,A: 3 s después: POST /sistema/respaldo-diario (proceso aparte si toca)
```

Al abrir el programa con un token guardado, `PosContext` llama a `GET /auth/me` y `recargarCatalogos()`.
Con turno abierto pregunta si continuarlo; sin turno cierra la sesión guardada y pide ingresar.

## 2. Asistente de primer arranque

```mermaid
sequenceDiagram
    actor Ad as Admin
    participant L as LoginTurnoModal
    participant W as AsistenteInicial
    participant U as UsuarioConfigController
    participant S as AsistenteService
    participant DB as SQLite
    Ad->>L: ingresa admin / admin123
    L->>L: configuracion.asistente_completado === '0' y rol admin
    L->>W: muestra 5 pasos
    W->>U: (paso Logo, opcional) POST /configuracion/logo
    U->>DB: LogoService guarda archivo y logo_archivo
    W->>W: paso Tema: aplicarTema() como vista previa
    Ad->>W: contraseña nueva ×2 (mínimo 6)
    W->>U: POST /sistema/asistente
    U->>U: valida nombre, tema, papel 58/80 y contraseña distinta de la temporal
    U->>S: completar(admin, datos)
    S->>DB: transacción: nombre, tema, papel, contraseña, asistente_completado = 1
    U-->>W: configuración completa
    W->>L: recargarCatalogos() y pasa a "Abrir turno"
```

Mientras el asistente esté pendiente, `TurnoCajaService::abrirTurno` rechaza abrir turno a cualquiera, y un
cajero ve "La caja todavía no está configurada".

## 3. Abrir turno

```mermaid
sequenceDiagram
    actor C as Cajero
    participant L as LoginTurnoModal
    participant T as TurnoCajaController
    participant S as TurnoCajaService
    participant DB as SQLite
    C->>L: fondo inicial (sugerido + botones de billetes), Enter
    L->>L: si ya se cerró un turno hoy, pide confirmar
    L->>T: POST /turnos/abrir { monto_inicial }
    T->>S: abrirTurno(usuario, monto)
    S->>S: ¿asistente pendiente? → 422
    S->>DB: transacción: ¿hay turno abierto? → 422 "Ya existe un turno abierto"
    S->>DB: numero_dia = máximo de hoy + 1, INSERT turnos_caja
    Note over DB: índice único parcial: imposible tener dos abiertos
    T-->>L: turno
    L->>L: setTurno → la caja queda lista (F1)
```

## 4. Venta con pago mixto

```mermaid
sequenceDiagram
    actor C as Cajero
    participant V as ModuloVentas
    participant X as PosContext
    participant API as VentaController
    participant S as VentaService
    participant I as InventarioService
    participant DB as SQLite
    C->>V: escanea códigos / "3*código" / botones rápidos
    V->>X: agregarAlCarrito (en memoria, valida existencias locales)
    X->>X: guarda el carrito en localStorage (debounce 500 ms)
    C->>V: F12
    V->>V: genera idempotency_key "venta-uuid"
    C->>V: Mixto: efectivo + SINPE + crédito (cliente), la suma debe cuadrar
    V->>API: postConReintento POST /ventas {items, pagos, cliente_id, idempotency_key}
    API->>S: procesarVenta()
    S->>DB: ¿ya existe esa idempotency_key? → devuelve la misma venta
    S->>DB: BEGIN IMMEDIATE · turno abierto
    S->>DB: numero_ticket = max+1 · numero_dia de hoy
    loop cada línea
        S->>DB: producto activo · precio y nombre de la base
    end
    S->>S: total > 0 · existencias suficientes (sumando líneas repetidas)
    S->>DB: INSERT ventas, detalle_ventas
    S->>I: registrarMovimiento(tipo venta) por producto con control de existencias
    I->>DB: UPDATE stock_actual + INSERT movimientos_inventario
    S->>DB: INSERT pagos_venta (crédito exige cliente activo)
    S->>S: |suma pagos − total| ≤ 0,05, si no → 422 y ROLLBACK
    S->>DB: ClienteService::recalcularSaldo (por el crédito)
    S->>DB: COMMIT
    API-->>V: venta + productos_actualizados + cliente_actualizado
    V->>X: quitarDelCarritoLoEnviado · aplicarStockActualizado · actualizarSaldoCliente
    V->>V: sonido "cobrado" · aviso con vuelto · imprime o ofrece "Imprimir tiquete"
```

Si la red falla antes de la respuesta, `postConReintento` reintenta con la misma clave: si la venta sí se
guardó, el servidor devuelve la misma y no la duplica.

## 5. Fiado y abono

```mermaid
sequenceDiagram
    actor C as Cajero
    participant V as ModuloVentas
    participant K as ModuloClientes
    participant API as API
    participant TS as TurnoCajaService
    participant CS as ClienteService
    participant DB as SQLite
    C->>V: F12 → Crédito, elige cliente
    V->>V: avisa si supera limite_credito_default (no bloquea)
    V->>API: POST /ventas (pago metodo_pago=credito)
    API->>CS: recalcularSaldo(cliente) = fiados + préstamos − abonos
    CS->>DB: UPDATE clientes.saldo_deudor
    Note over C,K: Días después
    C->>K: F2 → cliente → Abono (efectivo / SINPE / tarjeta)
    K->>API: postConReintento POST /clientes/{id}/operacion-credito {tipo: abono_cliente, idempotency_key}
    API->>TS: registrarMovimientoCaja()
    TS->>DB: turno abierto · el cliente debe · abono ≤ deuda
    TS->>DB: INSERT movimientos_caja
    TS->>CS: recalcularSaldo(cliente)
    API-->>K: movimiento + cliente actualizado
```

Un **préstamo** (`prestamo_cliente`) es dinero que sale de la gaveta hacia el cliente: aumenta su deuda y,
en efectivo, no puede superar el efectivo disponible.

## 6. Anulación

```mermaid
sequenceDiagram
    actor C as Cajero
    participant V as ModuloVentas (Ventas del día)
    participant API as VentaController
    participant S as VentaService
    participant DB as SQLite
    C->>V: Anular el ticket N con motivo
    V->>API: POST /ventas/{id}/anular {motivo_anulacion}
    API->>S: anularVenta()
    S->>DB: ¿ya anulada? → 422 · ¿turno cerrado? → 422
    S->>S: si tuvo crédito: saldoLibro(sin esta venta) < 0 → 422 "ya realizó abonos"
    S->>DB: InventarioService: movimiento "anulacion" (devuelve existencias)
    S->>DB: estado=anulada, motivo, quién y cuándo
    S->>DB: recalcularSaldo(cliente) si hubo crédito
    API-->>V: venta anulada + existencias y saldo actualizados
```

## 7. Ticket en espera

```mermaid
sequenceDiagram
    actor C as Cajero
    participant V as ModuloVentas
    participant API as VentaController
    participant S as VentaService
    participant DB as SQLite
    C->>V: "En espera"
    V->>API: POST /ventas {estado: en_espera, items}
    S->>DB: venta en_espera, sin pagos ni movimiento de existencias
    V->>V: limpia el carrito (atiende a otro cliente)
    C->>V: F6 Recuperar
    V->>API: GET /ventas?turno_id=T&estado=en_espera
    C->>V: elige el ticket
    V->>V: precio vigente · omite eliminados o agotados · ajusta cantidades
    C->>V: F12 cobrar
    V->>API: POST /ventas {venta_en_espera_id, estado: completada, ...}
    S->>DB: debe seguir en espera y ser del mismo turno
    S->>DB: borra líneas y pagos viejos, conserva numero_ticket
    S->>DB: si es de otro día: numero_dia y fecha de hoy
    S->>DB: guarda como venta completa (descuenta existencias)
```

Al **cerrar el turno**, los tickets que siguen en espera se anulan con el motivo fijo
`MOTIVO_ESPERA_DESCARTADA` y no se cuentan como anulaciones en los reportes.

## 8. Movimientos de caja (entrada y salida)

```mermaid
sequenceDiagram
    actor C as Cajero
    participant V as ModuloVentas
    participant API as TurnoCajaController
    participant S as TurnoCajaService
    participant DB as SQLite
    C->>V: F8 Salida
    V->>API: GET /turnos/{id}/efectivo (muestra lo disponible)
    C->>V: monto + concepto, Enter
    V->>API: postConReintento POST /turnos/{id}/movimientos {tipo: salida, idempotency_key}
    API->>S: registrarMovimientoCaja()
    S->>DB: turno abierto · salida en efectivo ≤ efectivo disponible
    S->>DB: INSERT movimientos_caja
    API-->>V: 201
```

F7 (entrada) es igual, sin el límite de efectivo.

## 9. Cierre de turno con respaldo y CSV

```mermaid
sequenceDiagram
    actor C as Cajero
    participant UI as App (Salir) / ModuloCorteReportes
    participant T as TurnoCajaController
    participant S as TurnoCajaService
    participant P as ProcesoSegundoPlano
    participant B as artisan cajapos:respaldo
    participant R as artisan cajapos:excel-diario
    participant DB as SQLite
    C->>UI: Salir o Corte → contar billetes
    UI->>T: GET /turnos/{id}/efectivo → "Debería haber"
    C->>UI: efectivo contado (CuadreCaja muestra sobra o falta)
    UI->>T: POST /turnos/{id}/cerrar {total_efectivo_contado} (timeout 60 s)
    T->>S: cerrarTurno()
    S->>DB: tickets en espera → anulados (motivo fijo)
    S->>DB: esperado = fondo + ventas efectivo + entradas + abonos − salidas − préstamos
    S->>DB: diferencia = contado − esperado · estado cerrado
    T->>P: artisan cajapos:respaldo cierre_turno
    T->>P: artisan cajapos:excel-diario
    T-->>UI: turno cerrado (sin esperar a los procesos)
    UI->>UI: Corte: imprime el corte con GET /turnos/{id}/resumen (cifras definitivas)
    UI->>T: POST /auth/logout · vuelve al ingreso
    par en segundo plano
        B->>DB: VACUUM INTO cajapos_<fecha>_cierre_turno.sqlite, rota a 30, copia a USB
        B->>DB: ultimo_respaldo = resultado
    and
        R->>DB: ventas y arqueo de todos los turnos cerrados, por día de apertura
        R->>R: escribe Ventas_Diarias_CajaPOS_pendiente.xlsx y lo renombra (si está abierto en Excel, avisa)
    end
```

## 10. Exportar e importar productos (CSV)

```mermaid
sequenceDiagram
    actor Ad as Admin
    participant P as ProductosCsv
    participant API as ProductoCsvController
    participant S as ProductosCsvService
    participant J as tarea.json
    participant A as artisan cajapos:productos-csv
    participant DB as SQLite
    Ad->>P: Elegir archivo CSV
    P->>API: POST /productos-csv/subir (multipart, máx. 5 MB)
    API->>S: iniciar('analizar', guarda productos.csv)
    S->>J: {accion: analizar, estado: en_proceso}
    S->>A: lanza proceso aparte
    API-->>P: 202
    loop cada 700 ms
        P->>API: GET /productos-csv/tarea
    end
    A->>S: ejecutar('analizar') → detecta codificación, separador y encabezado
    alt formato de CajaPOS o PanPOS
        S->>J: estado listo + filas (crear / actualizar / sin cambios / error) + avisos
    else archivo de otro sistema
        S->>J: requiere_asignacion + columnas, ejemplos y asignación sugerida
        P->>Ad: paso "Asignar columnas"
        Ad->>P: elige columnas (código, nombre y precio son obligatorios)
        P->>API: POST /productos-csv/analizar {encabezado, asignacion}
        API->>S: reanalizar(): guarda asignacion.json y lanza el análisis
        A->>S: ejecutar('analizar') con la asignación
        S->>J: estado listo + filas + avisos
    end
    P->>Ad: vista previa con errores y avisos por fila
    Ad->>P: Aplicar cambios (solo si no hay errores)
    P->>API: POST /productos-csv/aplicar
    API->>S: iniciar('aplicar') exige un análisis listo y sin errores
    A->>S: ejecutar('aplicar')
    S->>DB: respaldo VACUUM INTO …_importacion_csv.sqlite
    S->>DB: transacción: vuelve a analizar
    S->>DB: crea departamentos que falten, reactiva inactivos
    S->>DB: inserta productos nuevos por lotes (existencias con movimiento "ajuste")
    S->>DB: actualiza solo lo que cambia en los existentes, SIN tocar sus existencias
    S->>J: resultado (creados, actualizados, omitidos, departamentos, respaldo) · borra productos.csv y asignacion.json
    P->>P: recargarCatalogos() (la caja ve los precios nuevos)
```

**Exportar** es igual: `POST /productos-csv/exportar` → el proceso escribe
`productos_<fecha>.csv` en la carpeta de reportes (UTF-8 con BOM, `;`, coma decimal, fórmulas neutralizadas)
y `tarea.json` informa la ruta.
