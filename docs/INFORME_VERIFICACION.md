# Informe de verificación funcional (versión 1.0.9)

Verificación completa antes de instalar CajaPOS en su primer negocio. Rama `verificacion/funcional-completa`
(sin fusionar a `main`), etiqueta `v1.0.9`. El detalle de cada situación y la prueba que la cubre está en
[`PRUEBAS_FUNCIONALES.md`](PRUEBAS_FUNCIONALES.md).

## Totales

| | Antes | Después |
|---|---|---|
| Situaciones en el catálogo | — | **115** (filas; algunas agrupan variantes) · 10 total o parcialmente manuales (Windows, hardware o vista) |
| Pruebas del backend (`php artisan test`) | 137 | **220** (1539 verificaciones) |
| Pruebas punta a punta (`npm run e2e`) | 0 | **67** (Chromium, backend real) |
| `npm run lint` / `npm run build` | sin errores | sin errores ni advertencias |
| Errores encontrados | — | **4** |
| Errores corregidos | — | **4** |

Resultados reales de la batería completa, corrida **dos veces seguidas** al final, sin fallos:

```
Corrida 1: backend 220 passed (1539 assertions) · lint 0 avisos · build ✓ · e2e 67 passed (2.1m)
Corrida 2: backend 220 passed (1539 assertions) · lint 0 avisos · build ✓ · e2e 67 passed (2.1m)
```

Línea base (antes de cambiar nada): 137 pruebas del backend pasaban; lint y build sin errores.

## Errores corregidos

| # | Qué pasaba | Cómo se corrigió | Prueba | Commit |
|---|---|---|---|---|
| 1 | Un producto escaneado **mientras se guardaba una venta en espera** (o un cobro) aparecía en el tiquete y desaparecía sin aviso al responder el servidor: el cliente podía irse sin pagarlo. Pasa con la PC lenta (en la prueba, 1,5 s). | Al responder, se quita del tiquete solo lo que se envió (por línea y cantidad); lo agregado después se conserva. | E: `espera-anulacion` S-ESP-06 (falla sin la corrección) | `21d1658` |
| 2 | `Detener_CajaPOS.bat`, si fallaba PowerShell, ejecutaba `taskkill /F /IM php.exe` y **cerraba todos los PHP de la computadora** (PanPOS incluido). El instalador ejecutaba ese mismo `Detener` viejo. | Detener, el instalador y el actualizador identifican el servidor por la ruta completa de su `php.exe` y por `-S`; si no se puede detener, avisan. Sirve para el puerto viejo y el nuevo, así actualizar desde la 1.0.8 apaga el servidor que está corriendo. | B: `WindowsTest::detener_solo_cierra…` (revisión estática) + manual | `cc848c9` |
| 3 | El lanzador daba por listo **cualquier servidor** que respondiera 200 en el puerto y le abría la ventana. | `/api/sistema/publico` devuelve `"app": "CajaPOS"` y el lanzador lo exige; si responde otro programa avisa que el puerto está ocupado. | B: `WindowsTest::estado_publico_identifica_a_cajapos` | `09ab892` |
| 4 | CajaPOS usaba el **puerto 8000, el mismo de PanPOS**: con los dos instalados, el segundo no arrancaba o abría la ventana del otro. | Puerto 8170 en el lanzador, Detener, instalador, actualizador, `.env` del empaquetado, CORS, Sanctum, desarrollo y documentación. | B: `WindowsTest::scripts_usan_el_puerto_8170` | `39ee132` |

Además (no son errores de la app): las pruebas punta a punta tienen su propio backend con `php -S`, base y
`storage` aislados, para no tocar los datos de desarrollo.

## Mejoras anotadas (no se hicieron)

1. **Etiquetas sin asociar a su campo** en Artículo común, Entrada/Salida, Clientes y casi todo Ajustes (2 `htmlFor`
   en 950 líneas): los lectores de pantalla no anuncian qué campo es. Las pruebas los ubican por el texto vecino.
2. **El tiquete en curso se restaura solo** al volver a abrir la ventana; `CLAUDE.md` dice "se ofrece recuperarlo".
   Funciona, pero sin preguntar.
3. **Proveedores con nombres casi iguales**: a mano se permite "General" y "general" (el CSV sí los une sin
   distinguir mayúsculas ni tildes); renombrar a un nombre de un proveedor eliminado se rechaza aunque crearlo sí
   se permite.
4. **Tolerancia de 5 céntimos** del servidor al sumar los pagos de una venta (la caja exige el monto exacto).
5. **Productos CSV tras un corte de luz** a mitad de una tarea: la sección muestra "Sigue procesando" cerca de 1,5
   minutos antes de liberarse.
6. **Clientes**: la pantalla no permite editar nombre, teléfono ni notas (la API sí).
7. **Permisos del cajero** (por diseño heredado): puede crear, editar y eliminar productos y proveedores, ajustar
   existencias, anular ventas y eliminar clientes. Conviene decidir si algo de eso debe ser solo del admin.
8. **El supervisor de Windows** usa `EnableDelayedExpansion`: una carpeta de instalación con `!` en el nombre lo
   rompería. Recomendado instalar en `C:\CajaPOS` (el valor por defecto).
9. **`APP_URL`** de las instalaciones existentes queda con el puerto 8000 en su `.env` (el actualizador no toca el
   `.env`); en producción no se usa, así que no afecta.

## Riesgos

- **Nada de Windows se pudo ejecutar aquí** (VBScript, PowerShell, Inno Setup, bloqueo de archivos de Excel,
  rutas `C:\`, impresora, cajón, lector físico y USB reales). Se revisó el código y hay revisiones estáticas,
  pero hay que probarlo en Windows antes de instalar (lista abajo).
- **Al actualizar de la 1.0.8 a la 1.0.9 cambia el puerto**: el navegador de la caja ve otra dirección, así que
  hay que volver a ingresar y no se recupera un tiquete en curso (el LEEME lo pide: terminar la venta antes).
- La corrección 1 cambia cómo se vacía el tiquete después de cobrar o poner en espera. En el caso normal queda
  igual (vacío); está cubierta por las 67 pruebas punta a punta, pero conviene verla en la caja real.
- En `backend/storage/app/importaciones` de esta PC de desarrollo quedaron archivos de pruebas anteriores al
  aislamiento (no van al instalador).

## Qué probar en Windows antes de instalar (paso a paso)

Preparación: una PC con Windows 11 (idealmente la del negocio o una parecida, 4 GB), con **PanPOS instalado y
abierto**, Microsoft Excel, la impresora térmica y una USB.

1. **Instalación nueva**: compilar `CajaPOS_Setup.iss` (1.0.9) e instalar en `C:\CajaPOS` con un usuario sin
   permisos de administrador. Abrir CajaPOS desde el ícono del Escritorio: debe abrir en `127.0.0.1:8170` y
   PanPOS debe seguir funcionando en el 8000.
2. **Asistente**: completar nombre, logo, tema, 58/80 mm y contraseña. Probar una contraseña que no coincide.
3. **Puerto ocupado**: con CajaPOS cerrado (Detener), abrir otro programa en el 8170 (p. ej.
   `python -m http.server 8170`) y abrir CajaPOS: debe avisar que otro programa usa el puerto, **sin abrir
   ninguna ventana**. Cerrar ese programa y abrir CajaPOS de nuevo.
4. **Detener con PanPOS abierto**: ejecutar "Detener CajaPOS": CajaPOS se cierra y **PanPOS sigue
   funcionando**. Repetir con un respaldo en curso (botón Respaldar ahora justo antes): el respaldo debe terminar.
5. **Venta completa** con el lector físico (Enter inmediato), efectivo con vuelto, tarjeta, SINPE, mixto y fiado;
   imprimir el tiquete en la térmica: leyenda "Comprobante interno - no válido como factura", sin logo.
6. **Impresión silenciosa** (Ajustes › Impresora): activarla, cerrar y abrir CajaPOS, cobrar: imprime sin diálogo.
7. **Cerrar turno** con conteo de billetes y "Dejar en caja"; verificar el tiquete de cierre y que se crean el
   respaldo (en la carpeta y en la USB) y el `Ventas_Diarias_CajaPOS.xlsx`.
8. **Excel abierto**: abrir el Excel diario en Microsoft Excel, cerrar otro turno: Ajustes › Respaldos debe avisar
   que quedó pendiente; cerrar Excel y usar "Regenerar Excel diario": se actualiza. Revisar colores y total.
9. **USB**: configurar la ruta de la USB (`E:\...`), respaldar con la USB conectada y luego desconectada: el
   respaldo local se hace igual y no aparece error.
10. **Rutas de Windows** en Ajustes › Respaldos: `C:\Users\Public\Respaldos CajaPOS` (con espacio) se guarda; una
    ruta relativa se rechaza.
11. **Recargar y cerrar a mitad de venta**: con productos en el tiquete, cerrar la ventana y abrir CajaPOS: el
    tiquete vuelve.
12. **Reinstalar encima** (mismo instalador) con ventas hechas: las ventas, clientes, productos, respaldos y la
    configuración siguen ahí.
13. **Actualizar desde la 1.0.8** (en una copia de la PC o con una base de prueba): con la 1.0.8 abierta,
    ejecutar `Actualizar_CajaPOS.bat` de la 1.0.9: debe detener el servidor viejo (puerto 8000), conservar los
    datos, migrar y abrir en el 8170 pidiendo ingresar de nuevo. PanPOS no debe cerrarse.
14. **Desinstalar**: la base, `storage\` y `respaldos_actualizacion\` quedan en la carpeta.
15. **Temas**: mirar los 8 temas en claro y oscuro en la pantalla de la caja (1366×768) y confirmar que todo se lee.
