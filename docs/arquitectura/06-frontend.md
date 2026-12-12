# 06 · Frontend (React 19 + TypeScript)

La interfaz vive en `frontend/`. Es una **aplicación de una sola página** compilada por Vite. En producción
se copia como `public/pos.html` y `public/assets/` dentro del backend, y Laravel la sirve en cualquier ruta
que no sea `/api` (`routes/web.php`). En desarrollo corre con `npm run dev` (Vite, puerto 5173) y llama a la
API en `http://127.0.0.1:8170/api`.

## Arranque

```mermaid
flowchart TD
    A[index.html] --> B[src/main.tsx]
    B --> C[aplicarTemaGuardado<br/>tema del último arranque, sin parpadeo]
    B --> D["StrictMode > ErrorBoundary > App"]
    D --> E[PosProvider<br/>estado global]
    E --> F{¿token guardado?}
    F -- sí --> G[GET /auth/me + recargarCatalogos]
    G -- turno abierto --> H["Pantalla: ¿continuar el turno?"]
    G -- sin turno o error --> I[Borra el token]
    F -- no --> J[GET /sistema/publico]
    I --> J
    J --> K[LoginTurnoModal<br/>ingreso / asistente / abrir turno]
    H --> L[MainLayout<br/>barra lateral + módulo activo]
    K --> L
```

1. **`index.html`**: título "CajaPOS - Punto de venta", íconos `icon-256.png`, `icon-64.png` y `favicon.ico`
   (de `frontend/public/`), y el contenedor `#root`.
2. **`src/main.tsx`**: importa Bootstrap, Bootstrap Icons, la fuente **Atkinson Hyperlegible Next**
   (empaquetada con `@fontsource-variable`, sin internet) y `theme.css`. Aplica el tema guardado en
   `localStorage` antes de pintar y monta `<App/>` dentro de `ErrorBoundary`.
3. **`src/App.tsx`**: `PosProvider` envuelve `MainLayout`, que dibuja:
   - `LoginTurnoModal`, que tapa todo mientras no haya usuario y turno;
   - la **barra lateral** (`cajapos-riel`) con logo, módulos, modo claro u oscuro, avatar y botón **Salir**;
   - la franja de aviso si el turno está abierto desde otro día (recomienda cerrarlo);
   - el módulo activo.
   - Con sesión iniciada, cerrar la ventana pide confirmación (`beforeunload`).
   - **Salir** con turno abierto pide el efectivo contado (`CuadreCaja`) y cierra el turno; sin turno, solo
     cierra la sesión.

## Estado global: `PosContext` (`src/context/PosContext.tsx`)

Un solo contexto de React guarda lo que comparten los módulos. No hay Redux ni otra librería de estado.

| Estado | Para qué |
|---|---|
| `usuario`, `turno` | Sesión y turno abierto. |
| `productos`, `departamentos`, `clientes`, `configuracion` | **Catálogos en memoria.** Buscar y agregar productos no consulta al servidor. |
| `carrito` | Líneas del tiquete en curso (`ItemCarrito`). |
| `decidirTurno` | Al volver a entrar con un turno en curso, mostrar "¿Continuar o abrir uno nuevo?". |
| `restaurandoSesion` | Mientras se verifica el token guardado al abrir. |

Funciones principales:

- **`recargarCatalogos()`**: pide en paralelo productos, departamentos, clientes, configuración y turno
  activo. Devuelve el turno (`null` si no hay, `undefined` si falló). Quien la llama no deja entrar con
  catálogos vacíos si falló.
- **`agregarAlCarrito(prod, cantidad)`**: suma a la línea existente o crea una nueva. Valida existencias
  con lo que hay en memoria y devuelve un mensaje de error o `null`.
- **`agregarArticuloComun(descripcion, precio, cantidad)`**: línea sin producto (`producto_id: null`,
  código `COMUN`).
- **`cambiarCantidadCarrito`**, **`eliminarDelCarrito`**, **`reemplazarCarrito`**, **`limpiarCarrito`**.
- **`quitarDelCarritoLoEnviado(enviados)`**: tras cobrar o poner en espera, quita solo esas líneas y
  cantidades; lo agregado mientras el servidor respondía (el siguiente cliente) se conserva.
- **`aplicarStockActualizado(lista)`**: aplica las existencias que devuelve el servidor tras un cobro o
  anulación, **sin volver a descargar el catálogo**.
- **`actualizarSaldoCliente(cliente)`**: igual para el saldo de un cliente.
- **`sincronizarCarritoConProductos`** (interna): al cambiar el catálogo, actualiza precios, nombres y
  existencias del carrito; quita productos que ya no existen o se agotaron y recorta cantidades.

Detalles de diseño:

- **`carritoRef`**: copia síncrona del carrito. El lector de códigos manda caracteres y Enter muy rápido;
  leer del `ref` evita trabajar con un estado de React viejo entre dos lecturas.
- **Carrito en `localStorage`** (`cajapos_carrito_respaldo`): se guarda con **debounce de 500 ms** y al
  instante en `pagehide`, junto con el `turno_id`. Al abrir de nuevo se carga solo; si el turno cambió, se
  descarta. La pantalla "Turno en curso" muestra "Venta sin terminar" con el botón **Descartar esa venta**.
  Se borra al cobrar, al poner en espera o al cerrar el turno.
- **Eventos globales** (`cajapos:sesion-expirada`, `cajapos:turno-desactualizado`): los emite el cliente de
  la API. Ante un 401 se vuelve al ingreso, conservando el carrito; ante un 422 con error de turno se
  consulta el turno real.
- **Respaldo diario:** 3 s después de ingresar se llama a `POST /sistema/respaldo-diario`, para no
  competir con las primeras peticiones en el servidor de un solo hilo.
- **Tema:** aplica `tema_color` (global) y `tema_preferido` (por usuario) cuando cambian.

## Cliente de la API (`src/api/client.ts`)

- Instancia de **axios** con `baseURL` `/api` (o `http://127.0.0.1:8170/api` en desarrollo) y
  **timeout de 20 s**.
- El token se guarda en `localStorage` (`cajapos_auth_token`), para que cerrar la ventana a mitad de turno
  no obligue a ingresar de nuevo. Se borra al cerrar el turno o salir. Todas las peticiones lo envían como
  `Authorization: Bearer`.
- Interceptor de respuesta: 401 → borra el token y emite `cajapos:sesion-expirada` (salvo en el login);
  422 con error de `turno` → emite `cajapos:turno-desactualizado`.
- **`generarClaveIdempotencia(prefijo)`**: `crypto.randomUUID()`, o fecha + azar si no existe.
- **`postConReintento(url, datos)`**: reintenta hasta 2 veces (esperando 0,8 s y 1,6 s) **solo si no hubo
  respuesta del servidor**. Solo se usa con operaciones que llevan `idempotency_key` (cobro, entradas,
  salidas, abonos, préstamos): si el primer intento sí se guardó, el servidor devuelve el mismo registro.
- **`esErrorDeConexion(err)`** y **`mensajeError(err, porDefecto)`**: traducen cualquier error a un mensaje
  para el cajero (sin conexión, tiempo agotado, 401, 403, 429, 5xx o el primer error de validación).
- **`urlLogo(archivo)`**: URL del logo con el nombre del archivo como parámetro, para romper la caché.

## Componentes y módulos (`src/components/`)

| Componente | Qué hace |
|---|---|
| `LoginTurnoModal` | Pantalla completa antes de vender, con cuatro estados: **ingreso** (avisa de Bloq Mayús y del teclado numérico con Bloq Num apagado, y espera hasta 60 s la primera petición en frío), **asistente** (si está pendiente y entra un admin), **turno en curso** (resumen de ventas y efectivo, "Continuar este turno" o cerrarlo con conteo y abrir uno nuevo, y la venta sin terminar) y **abrir turno** (fondo sugerido, botones para sumar billetes, aviso si ya se cerró un turno hoy). Muestra hora, fecha y último cierre. |
| `AsistenteInicial` | Asistente de 5 pasos: Nombre, Logo, Tema (vista previa en vivo), Papel (58/80 mm) y Contraseña (mínimo 6, repetida). Envía `POST /sistema/asistente`. |
| `ModuloVentas` (F1) | La caja (ver abajo). |
| `ModuloClientes` (F2) | Lista con filtro "con deuda", último movimiento, estado de cuenta (fiados, abonos y préstamos en una sola línea de tiempo), alta de clientes y préstamo o abono (con idempotencia). Avisa del límite de crédito. Se oculta si `modulo_clientes_activo = 0`. |
| `ModuloProductosInventario` (F3) | Catálogo con filtros por existencia (agotado; por agotarse = quedan `max(5, stock_minimo)` o menos), alta y edición (con código corto sugerido y ganancia por unidad), eliminación, ajuste de existencias (entrada, ajuste, merma con motivo) y bitácora de kardex (solo admin y solo si `habilitar_bitacora_kardex = 1`). |
| `ModuloProveedores` (F4) | Administra los departamentos (llamados "proveedores" en pantalla) y muestra el ranking de ventas por proveedor y producto en un periodo. La ganancia solo la ve el admin. |
| `ModuloCorteReportes` | **Corte**: del turno actual o de cualquier día (con alerta si un turno abrió con un monto distinto al que dejó el anterior). El cierre del turno (conteo de billetes y monedas, cuadre, "dejar en caja" e impresión del corte con las cifras definitivas del servidor) es el último bloque, a todo el ancho, debajo de los reportes y movimientos. **Reportes**: día, semana, mes o intervalo, con gráfico de ventas, desglose por método de pago, departamentos, top de productos y anulaciones. La ganancia solo la ve el admin. |
| `ModuloConfiguracion` (Ajustes, solo admin) | Menú por secciones: Datos y logo, Tema de color, Tiquete, Formas de pago y crédito, Corte de caja, Módulos y opciones, Impresora, Lector de códigos, Cajón de dinero, Cajeros (usuarios), Respaldos (rutas, botón manual que consulta `ultimo_respaldo` hasta ver uno nuevo, carpeta del Excel diario con su aviso si no se pudo guardar y el botón "Regenerar Excel diario"), Productos CSV y Base de datos (información). **Ctrl+S** guarda la sección. Avisa si hay cambios sin guardar al cambiar de sección. |
| `ProductosCsv` | Dentro de Ajustes: exportar el catálogo y subir un CSV (de CajaPOS, de otro sistema o de Excel). Con un formato ajeno muestra el paso **Asignar columnas** (`AsignarColumnas`): un selector por dato de CajaPOS con las columnas del archivo y un ejemplo de cada una, la casilla "la primera fila tiene los títulos" y "Revisar con estas columnas" (`POST /productos-csv/analizar`). Luego la vista previa (nuevos, cambian, sin cambios, errores y avisos por fila; muestra hasta 200 filas, errores primero) y "Aplicar cambios", que se bloquea si se cambiaron las columnas sin volver a revisar. Al terminar informa nuevos, actualizados, omitidos, departamentos nuevos y el respaldo hecho (o avisa si falló). Consulta `GET /productos-csv/tarea` cada 700 ms (máximo 120 veces) y deja de consultar al salir de la pantalla. |
| `CuadreCaja` | "Debería haber en la gaveta" contra "Efectivo contado", con la diferencia en vivo (cuadra, sobran o faltan). |
| `BotonAccion` | Botón para acciones pesadas: se bloquea mientras procesa (evita el doble cobro), muestra un indicador y, pasados 4 s, "Sigue procesando, por favor espere…". |
| `AvisoFlotante` | Aviso que flota sobre la caja sin empujar la tabla. Éxitos 6 s, advertencias 9 s, errores 15 s. Puede llevar un botón (por ejemplo "Imprimir tiquete"). |
| `ErrorBoundary` | Si un error de React rompe la pantalla, muestra "Sus ventas ya cobradas están seguras" con **Recargar** o **Limpiar carrito y recargar**. |

### La caja: `ModuloVentas`

- **Buscador / lector de códigos:** siempre recibe el foco. Lo que se teclee fuera de un campo se redirige
  al buscador. Enter busca:
  1. código exacto (un dígito suelto se completa a `0N`, el código corto);
  2. si no, nombre: con una sola coincidencia la agrega; con varias muestra sugerencias (máximo 6),
     navegables con ↑ ↓;
  3. `3*código` agrega 3 unidades.
- **Botones rápidos:** productos con `mostrar_boton_rapido` (se ocultan con `panel_botones_rapidos = 0`).
  Ignora el segundo clic si llega en menos de 250 ms (mouse gastado o doble clic).
- **Artículo común:** línea con descripción y precio escritos a mano.
- **Cobro (F12):** efectivo (con "paga con" y vuelto), tarjeta, SINPE, crédito (exige cliente) o mixto (la
  suma debe cuadrar). Advierte si el fiado supera `limite_credito_default`, pero no lo bloquea. Envía
  `POST /ventas` con `postConReintento` y una clave de idempotencia creada al abrir la ventana de cobro.
  Si `impresion_escpos_activa = 1` imprime al cobrar; si no, ofrece "Imprimir tiquete" en el aviso.
- **En espera:** guarda el tiquete sin cobrarlo. **Recuperar (F6)** lista los del turno. Al recuperar se usa
  el precio vigente; los productos eliminados o agotados se omiten con aviso (nunca se convierten en
  artículo común) y las cantidades se ajustan a las existencias.
- **Entrada (F7) / Salida (F8):** movimiento de caja con monto y concepto; antes de una salida se muestra el
  efectivo disponible (`GET /turnos/{id}/efectivo`).
- **Ventas del día:** lista por fecha real, filtrable por estado, con reimpresión ("COPIA") y anulación con
  motivo.
- **Sonidos:** agregado, error y cobrado (`utils/sonidos.ts`), si `sonidos_caja` no es `0`.
- El teclado global se registra **una sola vez** con `useEffectEvent`, para no volver a registrar el
  listener en cada carácter que envía el lector de códigos.

## Atajos de teclado

| Tecla | Dónde | Acción |
|---|---|---|
| F1 / F2 / F3 / F4 | Global (sin ventanas abiertas) | Ventas / Clientes / Productos / Proveedores. |
| F6 | Ventas | Recuperar tiquete en espera. |
| F7 / F8 | Ventas | Entrada / Salida de dinero. |
| F12 | Ventas | Cobrar. |
| Enter | Buscador, ventanas | Agregar producto / confirmar. |
| Esc | Ventanas | Cerrar (no mientras se procesa un cobro, movimiento o anulación). |
| ↑ ↓ | Buscador | Moverse entre sugerencias. |
| `N*` | Buscador | Cantidad antes del código. |
| Ctrl+S | Ajustes | Guardar la sección. |

F5, F9, F10 y F11 no tienen función en la caja. Las teclas de función no escriben texto, por eso funcionan
aunque el cursor esté en el buscador.

## Temas (`src/theme.css`, `src/utils/tema.ts`)

- **8 temas** en `tema.ts` (`azul` Azul neutro, que es el de defecto; `verde` Verde bosque; `turquesa`;
  `morado`; `vino`; `terracota`; `cafe`; `grafito`). Cada uno es un tono y una saturación
  (`[data-tema="…"] { --tema-h; --tema-s }`); la luminosidad depende del modo.
- **Modo claro u oscuro** por usuario, con el atributo `data-bs-theme` de Bootstrap 5.
- `theme.css` define unas 60 variables (`--color-primario`, `--color-fondo`, `--color-tarjeta`,
  `--color-texto`, `--color-peligro-texto`…) para cada modo y **reasigna las variables de Bootstrap**
  (`--bs-primary`, etc.), porque Bootstrap fija el azul al compilar. Regla del proyecto: **ningún color
  fijo**, todo por variables.
- Se ajustaron el rojo y el verde para tener contraste de 4,5:1 o más en modo oscuro.
- Base de 15 px pensada para 1366×768, cifras de ancho fijo en montos, superficies planas (borde en lugar
  de sombra), teclas `<kbd>` dibujadas dentro de cada botón y estilos `@media print` para el corte.
- El logo se muestra sobre fondo blanco en ambos modos.

## Utilidades (`src/utils/`)

| Archivo | Qué hace |
|---|---|
| `ticket.ts` | `generarHtmlTicket` (tiquete de 58 u 80 mm con datos del negocio, líneas, total, pagos con recibido y vuelto, mensaje, SINPE y la leyenda **"Comprobante interno - no válido como factura"**; nunca el logo), `generarHtmlCorte`, `imprimirTicket` e `imprimirCorte`. Imprime desde un **iframe oculto** (una sola instancia) y devuelve el foco a la caja, porque si queda dentro del iframe dejan de funcionar F12, Esc y el lector. Todo texto se escapa contra HTML. También `numeroTicket` y `numeroTurno` (número del día o, si no hay, el folio o id). |
| `sonidos.ts` | Tonos con Web Audio (sin archivos de sonido): `agregado`, `error` y `cobrado`. Un fallo de audio nunca interrumpe el cobro. `sonidosActivos(config)`. |
| `tema.ts` | `TEMAS`, `TEMA_POR_DEFECTO`, `aplicarTema` (lo guarda en `localStorage` como `cajapos_tema`), `aplicarTemaGuardado` y `aplicarModo`. |
| `fechaLocal.ts` | `fechaLocalISO()`: fecha `AAAA-MM-DD` en hora local (no UTC), para no cambiar de día a las 6 p. m. en Costa Rica. |

## Tipos (`src/types/`)

- `models.ts`: `Usuario`, `Departamento`, `Producto`, `Cliente`, `TurnoCaja`, `ItemCarrito`, `PagoItem`,
  `StockActualizado`, `ClienteActualizado`, `RespuestaVenta`, `Monto`, `RegistroNombrado`, `DetalleVenta`,
  `Venta` y relacionados, que reflejan el JSON de la API.
- `reportes.ts`: `MetodoPagoTotales`, `TurnoDelDia`, `DepartamentoVendido`, `CorteTurno`, `CorteDia`,
  `CorteSinDatos`, `ResumenCorte`, `ProductoProveedor`, `ProveedorRanking` y `ReportePeriodo`.

## Compilación y calidad

| Archivo | Qué hace |
|---|---|
| `package.json` | Scripts `dev`, `build` (`tsc -b && vite build`), `lint` y `preview`. Dependencias: React 19, axios, Bootstrap 5, Bootstrap Icons y la fuente Atkinson. |
| `vite.config.ts` | Plugin propio `iconosIncrustados`: deja solo el `woff2` de Bootstrap Icons y lo **incrusta en el CSS**. Con `php -S` de un solo hilo, la petición de la fuente a veces se perdía en la primera carga y los íconos salían como cuadros. |
| `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json` | TypeScript en modo `strict`, con `noUnusedLocals` y `noUnusedParameters`. |
| `eslint.config.js` | ESLint con las reglas recomendadas de JS, TypeScript, React Hooks y React Refresh. |
| `.gitignore` | Excluye `node_modules`, `dist` y archivos de editor. |
| `public/` | `favicon.ico`, `icon-64.png` e `icon-256.png` (logo genérico de CajaPOS). |
