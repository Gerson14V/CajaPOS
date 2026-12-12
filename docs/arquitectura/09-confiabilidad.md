# 09 · Confiabilidad

Una caja no puede perder una venta cobrada ni quedarse trabada en hora pico. Este documento reúne todo lo
que el código hace para eso.

## El punto de partida: un servidor de un solo hilo

En la caja, PHP corre con su servidor integrado: `php -S 127.0.0.1:8170`. Ese servidor **atiende una
petición a la vez**: si una petición tarda 3 segundos, todo lo demás (incluido el botón de cobrar) espera
3 segundos.

Se eligió igual porque viene dentro de PHP portable y no hay que instalar ni configurar Apache, Nginx ni
PHP-FPM en una PC de 4 GB. Pero obliga a varias decisiones:

| Consecuencia | Decisión |
|---|---|
| Nada pesado puede correr dentro de una petición. | Respaldos, Excel diario y productos CSV corren como **procesos `artisan` aparte** (`ProcesoSegundoPlano`). La petición responde de inmediato (202) y la pantalla consulta el estado. |
| Buscar productos no puede depender del servidor. | El **catálogo vive en memoria** del navegador (`PosContext`). Solo el cobro va al servidor, y su respuesta trae las existencias actualizadas, sin volver a descargar el catálogo. |
| Las consultas frecuentes deben ser rápidas. | Catálogo, clientes y reportes usan `DB::table` en lugar de modelos Eloquent; hay índices para cada filtro frecuente. |
| Cada escritura a disco cuesta (con `synchronous=FULL`). | Sanctum no escribe `last_used_at` en cada petición. |
| Una petición de la fuente de íconos podía perderse en la primera carga. | La fuente se incrusta en el CSS (plugin de Vite). |
| Las tareas de fondo no deben competir con el ingreso. | El respaldo diario se pide 3 s después de ingresar. |

```mermaid
sequenceDiagram
    participant UI as Navegador
    participant S as php -S (un hilo)
    participant P as php artisan (proceso aparte)
    participant DB as SQLite (WAL)
    UI->>S: POST /turnos/5/cerrar
    S->>DB: cierra el turno (milisegundos)
    S->>P: start /B php artisan cajapos:respaldo cierre_turno
    S-->>UI: 200 (no espera el respaldo)
    UI->>S: siguiente petición, atendida de inmediato
    P->>DB: VACUUM INTO … (segundos, en paralelo)
```

`ProcesoSegundoPlano::artisan` usa `start "" /B` en Windows y `&` en Linux; pasa el mismo `php.ini` que el
servidor y apaga OPcache para el proceso hijo. WAL permite que el respaldo lea mientras la caja escribe, y
`busy_timeout` más `transaction_mode IMMEDIATE` evitan errores de bloqueo si ambos coinciden.

## Corte de luz

| Capa | Protección |
|---|---|
| Base de datos | `journal_mode=WAL` + `synchronous=FULL`: una transacción confirmada ya está en disco. Toda operación de dinero corre en una transacción (`DB::transaction`): o se guarda completa o no se guarda. |
| Archivos CSV | `CsvService::escribir` escribe un `.tmp` y lo renombra; el Excel diario escribe `Ventas_Diarias_CajaPOS_pendiente.xlsx` y lo renombra, y se regenera completo en cada cierre: nunca queda un archivo a medias ni con días duplicados. Si está abierto en Excel, el pendiente conserva los datos y Configuración lo avisa. |
| Estado de tareas | `tarea.json` se escribe con `.tmp` + renombrar. Una tarea "en proceso" de más de 120 s se da por caída y se puede reintentar. |
| Respaldo en USB | Se copia a `.tmp` y se renombra; si falla, se borra el temporal. |
| Carrito | Se guarda en `localStorage` (ver abajo). |
| Venta a mitad de envío | Claves de idempotencia (ver abajo). |

## Carrito recuperable

- `PosContext` guarda el carrito en `localStorage` (`cajapos_carrito_respaldo`) con **debounce de 500 ms**
  (escanear rápido no escribe en disco en cada lectura) y al instante en `pagehide` (cerrar o recargar la
  ventana).
- Se guarda junto con el `turno_id`: si al volver el turno es otro, el carrito viejo se descarta.
- Al volver a abrir con el turno en curso, la pantalla "Turno N en curso" muestra **"Venta sin terminar"**
  (artículos y total) con **Descartar esa venta**; al continuar, el carrito se recupera tal como quedó.
- El carrito se borra al cobrar o ponerlo en espera (solo lo que se envió: lo que el lector agregó mientras el
  servidor respondía se conserva), al cerrar el turno o desde el `ErrorBoundary` ("Limpiar carrito y recargar").
- La sesión (token) también queda en `localStorage`, así cerrar la ventana a mitad de turno no obliga a
  ingresar de nuevo. Vence a las 20 h.

## Operaciones que se pueden reintentar sin duplicarse

El cobro, las entradas, las salidas, los préstamos y los abonos envían una `idempotency_key` (UUID creado
en el navegador). El servidor:

1. Busca la clave **antes** de la transacción y otra vez **dentro**: si ya existe, devuelve el registro
   guardado.
2. La columna tiene índice único: dos peticiones simultáneas con la misma clave no pueden crear dos filas.

En el navegador, `postConReintento` reintenta **solo si no hubo respuesta** (red caída o tiempo agotado),
hasta 2 veces. Si la primera petición sí llegó, el reintento devuelve la misma venta.

`BotonAccion` bloquea el botón mientras procesa (evita el doble clic) y, pasados 4 s, avisa que sigue
procesando.

## Respaldos

| Cuándo | Quién lo lanza | Motivo en el nombre |
|---|---|---|
| Al iniciar el sistema | `Iniciar_CajaPOS.vbs` | `inicio` |
| Una vez al día, al primer ingreso | `PosContext` → `POST /sistema/respaldo-diario` | `diario` |
| Al cerrar cada turno | `TurnoCajaController::cerrar` | `cierre_turno` |
| Botón manual | Configuración › Respaldos → `POST /sistema/backup` | `manual` |
| Antes de migrar tras instalar o actualizar | `Iniciar_CajaPOS.vbs` (copia de archivos) | `respaldos_actualizacion\antes_de_iniciar_<fecha>.sqlite` |
| Antes de actualizar | `actualizar_cajapos.ps1` | `respaldos_actualizacion\<fecha>\app` completa |

Cómo se hace (`BackupService::generarRespaldo`):

1. **Destino local:** `ruta_respaldo_local`, o `storage/app/backups` si está vacía (o si es una ruta Unix
   en Windows, por ejemplo la del equipo donde se armó el instalador).
2. **`VACUUM INTO 'cajapos_AAAA-MM-DD_HH-MM-SS_<motivo>.sqlite'`**: copia íntegra y compactada, consistente
   aunque WAL esté activo y la caja siga escribiendo. Si ya existe un archivo con ese nombre (dos respaldos
   en el mismo segundo), se agrega `-2`, `-3`…
3. **Rotación:** se conservan los **30 más recientes** por fecha de modificación (sin `glob()`, que fallaba
   con corchetes en la ruta).
4. **USB:** si `ruta_respaldo_usb` está configurada: si la carpeta no existe pero la unidad está conectada y
   se puede escribir, la crea; copia a `.tmp`, renombra y rota a 30. Si la USB no está, lo anota en
   `laravel.log` y el respaldo local sigue siendo válido.
5. **Resultado:** `ultimo_respaldo` guarda archivo, ruta, si se copió a la USB, motivo y fecha, **o el
   error**. Configuración lo muestra.

Restaurar un respaldo es manual: detener CajaPOS y reemplazar `app\database\database.sqlite` por la copia
(no hay una función de restauración en la interfaz).

## Integridad de los datos

- **Transacciones** en todo lo que mueve dinero o existencias. `DB::transaction(…, 3)` reintenta hasta 3
  veces el cobro y la anulación ante un bloqueo.
- **Claves foráneas** activas (`PRAGMA foreign_keys = ON`) con `restrictOnDelete`: no se puede borrar algo
  con historial.
- **Índice único parcial**: un solo turno abierto.
- **Borrado lógico** (`activo = false`) para usuarios, clientes, productos y departamentos con historial.
- **Saldos derivados**: el saldo del cliente se recalcula desde el libro y el kardex guarda la existencia
  anterior y la nueva.

## Frontend resistente

- `ErrorBoundary`: un error de pantalla no deja la caja en blanco; ofrece recargar.
- Si falla la carga de catálogos al ingresar, no entra con datos vacíos.
- Un 401 vuelve al ingreso conservando el carrito; un error de turno consulta el turno real.
- Un fallo de audio o del diálogo de impresión nunca interrumpe el cobro, y la impresión devuelve el foco a
  la caja.

## Proceso del servidor

- El **supervisor** reinicia `php -S` si se cae (hasta 5 veces). `Detener` y el actualizador borran
  `servidor_activo.flag` primero, para que no lo reinicie al detenerlo a propósito.
- El lanzador detecta un servidor colgado (proceso vivo que no responde) y lo reinicia.
- `php_error.log` rota al pasar de 2 MB.
