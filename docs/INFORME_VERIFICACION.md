# Informe de verificación funcional (versión 1.0.9)

Verificación completa antes de instalar CajaPOS en su primer negocio. Rama `verificacion/funcional-completa`
(sin fusionar a `main`), etiqueta `v1.0.9`. El detalle de cada elemento, situación y prueba está en
[`PRUEBAS_FUNCIONALES.md`](PRUEBAS_FUNCIONALES.md).

## Totales

| | Antes | Después |
|---|---|---|
| Elementos de pantalla inventariados (con N, L, E, P, I) | — | **79** (más 11 atajos, 28 grupos de rutas, 11 procesos y 17 claves de configuración) |
| Situaciones en el catálogo | — | **130** · 12 total o parcialmente manuales (Windows, hardware o vista) |
| Pruebas del backend (`php artisan test`) | 137 | **228** (1610 verificaciones) |
| Pruebas punta a punta (`npm run e2e`) | 0 | **125** (Chromium, backend real) |
| `npm run lint` / `npm run build` | sin errores | sin errores ni advertencias |
| Errores encontrados | — | **6** |
| Errores corregidos | — | **6** |

Resultados reales de la batería completa, corrida **dos veces seguidas** al final, sin fallos:

```
Corrida 1: backend 228 passed (1610 assertions) · lint 0 avisos · build 0 avisos · e2e 125 passed (3.8m)
Corrida 2: backend 228 passed (1610 assertions) · lint 0 avisos · build 0 avisos · e2e 125 passed (3.8m)
```

Línea base (antes de cambiar nada): 137 pruebas del backend pasaban; lint y build sin errores.

## Cómo se hizo

- **Lectura del código:** todas las pantallas del frontend, componente por componente (cada botón, campo,
  filtro, pestaña, ventana y atajo), y del backend todos los controladores, las rutas con su middleware, los
  comandos `artisan` y cada regla de negocio (validaciones y mensajes de error de todos los servicios).
- **Catálogo por elemento:** cada elemento tiene sus situaciones normales, límites, errores (incluido servidor
  sin respuesta), permisos e interacciones, con la prueba que las cubre o el motivo por el que no aplica.
- **Pruebas:** backend (permisos de las 53 rutas, reglas, límites, Windows) y punta a punta (flujos, cada
  elemento, servidor caído en 34 acciones, doble clic, registros desactivados, permisos por pantalla).
- **Cada error:** prueba que lo reproduce y falla → corrección mínima → batería completa → un commit.

## Errores corregidos

| # | Qué pasaba | Cómo se corrigió | Prueba | Commit |
|---|---|---|---|---|
| 1 | Un producto escaneado **mientras se guardaba una venta en espera** (o un cobro) aparecía en el tiquete y desaparecía sin aviso al responder el servidor: el cliente podía irse sin pagarlo. Pasa con la PC lenta. | Al responder, se quita del tiquete solo lo que se envió (por línea y cantidad); lo agregado después se conserva. | E: S-ESP-06 | `21d1658` |
| 2 | `Detener_CajaPOS.bat`, si fallaba PowerShell, ejecutaba `taskkill /F /IM php.exe` y **cerraba todos los PHP de la computadora** (PanPOS incluido); el instalador ejecutaba ese Detener viejo. | Detener, instalador y actualizador identifican el servidor por la ruta de su `php.exe` y por `-S` (puerto viejo o nuevo); si no se puede detener, avisan. | B: WindowsTest + manual | `cc848c9` |
| 3 | El lanzador abría la ventana con **cualquier servidor** que respondiera en el puerto. | `/api/sistema/publico` devuelve `"app": "CajaPOS"` y el lanzador lo exige; si responde otro programa, avisa. | B: WindowsTest | `09ab892` |
| 4 | CajaPOS usaba el **puerto 8000, el mismo de PanPOS**. | Puerto 8170 en lanzador, Detener, instalador, actualizador, `.env` del empaquetado, CORS, Sanctum, desarrollo y documentación. | B: WindowsTest | `39ee132` |
| 5 | Ajustes guardaba un **límite de crédito o fondo inicial negativo o con letras**: el aviso de límite se ignoraba sin decir nada y la apertura venía con un valor que luego se rechazaba. | Validación `numeric|min:0` (vacío sigue siendo "sin límite" / fondo por defecto) con mensaje del campo. | B: LimitesTest::configuracion_limites | `d493fbd` |
| 6 | Con el cursor fuera del lector (por ejemplo, tras tocar un botón), **Retroceso borraba dos caracteres** de la búsqueda. | Se evita la acción del navegador, igual que con las letras. | E: S-EL-VEN-02 | `12fd02c` |

Además (no son errores de la app): las pruebas punta a punta corren con su propio backend `php -S`, base y
`storage`, sin tocar los datos de desarrollo.

## Mejoras anotadas (no se hicieron)

1. **Etiquetas sin asociar a su campo** en Artículo común, Entrada/Salida, Clientes y casi todo Ajustes: los
   lectores de pantalla no anuncian qué campo es.
2. **Proveedores con nombres casi iguales**: a mano se permite "General" y "general" (el CSV sí los une);
   renombrar a un nombre de un proveedor eliminado se rechaza aunque crearlo sí se permite.
3. **Tolerancia de 5 céntimos** del servidor al sumar los pagos de una venta (la caja exige el monto exacto).
4. **Productos CSV tras un corte de luz** a mitad de una tarea: la sección muestra "Sigue procesando" cerca de 1,5
   minutos antes de liberarse.
5. **Clientes**: no se pueden editar nombre, teléfono ni notas desde la pantalla. **Productos**: no hay
   "desactivar", solo eliminar (que desactiva si tiene ventas).
6. **Permisos del cajero** (por diseño heredado): crea, edita y elimina productos y proveedores, ajusta
   existencias, anula ventas y elimina clientes. Conviene decidir si algo de eso debe ser solo del admin.
7. **Clientes sin conexión**: si no se puede consultar el efectivo de la caja, el aviso de préstamo dice "₡0
   disponibles" (el servidor igual valida).
8. **El botón "Compactar (VACUUM)"** de Base de datos lanza el mismo respaldo manual; el nombre promete más.
9. **Supervisor de Windows** con `EnableDelayedExpansion`: una carpeta con `!` en el nombre lo rompería
   (recomendado `C:\CajaPOS`, el valor por defecto).
10. **`APP_URL`** de las instalaciones existentes queda con el puerto 8000 en su `.env` (no se usa en producción).

Corrección respecto al informe anterior: decía que el tiquete en curso "se restaura solo, sin preguntar". No es
así: la pantalla "Turno en curso" muestra **"Venta sin terminar"** con el botón **"Descartar esa venta"**
(prueba S-EL-ING-02).

## Riesgos

- **Nada de Windows se pudo ejecutar aquí** (VBScript, PowerShell, Inno Setup, bloqueo de archivos de Excel,
  rutas `C:\`, impresora, cajón, lector físico, USB, teclado y parlantes). Hay revisiones estáticas, pero hay que
  probarlo en Windows antes de instalar (lista abajo).
- **Al actualizar de la 1.0.8 a la 1.0.9 cambia el puerto**: hay que volver a ingresar y no se recupera un
  tiquete en curso (el LEEME pide terminar la venta antes).
- **Validación nueva en Ajustes**: si una caja ya tuviera guardado un límite o fondo negativo, al guardar
  cualquier sección el mensaje pedirá corregir ese campo primero.
- La corrección 1 cambia cómo se vacía el tiquete después de cobrar o poner en espera; en el caso normal
  queda igual (vacío) y está cubierta por las pruebas, pero conviene verla en la caja real.
- En `backend/storage/app/importaciones` de esta PC de desarrollo quedaron archivos de pruebas anteriores al
  aislamiento (no van al instalador).

## Qué probar en Windows antes de instalar (paso a paso)

Preparación: una PC con Windows 11 (idealmente la del negocio o una parecida, 4 GB), con **PanPOS instalado y
abierto**, Microsoft Excel, la impresora térmica con su cajón, el lector de códigos y una USB.

1. **Instalación nueva**: compilar `CajaPOS_Setup.iss` (1.0.9) e instalar en `C:\CajaPOS` con un usuario sin
   permisos de administrador. Abrir CajaPOS desde el ícono: debe abrir en `127.0.0.1:8170` y PanPOS debe seguir
   funcionando en el 8000.
2. **Asistente**: completar nombre, logo, tema, 58/80 mm y contraseña; probar una contraseña que no coincide.
3. **Ingreso**: con Bloq Mayús activado aparece el aviso; con Bloq Num apagado, el teclado numérico avisa.
4. **Puerto ocupado**: con CajaPOS detenido, abrir otro programa en el 8170 (p. ej. `python -m http.server
   8170`) y abrir CajaPOS: debe avisar que otro programa usa el puerto, **sin abrir ninguna ventana**.
5. **Detener con PanPOS abierto**: "Detener CajaPOS" cierra CajaPOS y **PanPOS sigue funcionando**; repetir
   justo después de "Respaldar ahora": el respaldo termina.
6. **Venta completa** con el lector físico (Enter inmediato), efectivo con vuelto, tarjeta, SINPE, mixto y
   fiado; tiquete en la térmica con la leyenda "Comprobante interno - no válido como factura", sin logo; los
   sonidos se escuchan; el cajón se abre con la impresora.
7. **Impresión silenciosa**: activarla en Ajustes › Impresora, cerrar y abrir CajaPOS, cobrar: imprime sin
   diálogo.
8. **Cerrar turno** con conteo de billetes y "Dejar en caja": tiquete de cierre correcto, respaldo en la carpeta
   y en la USB, y `Ventas_Diarias_CajaPOS.xlsx` actualizado.
9. **Excel abierto**: con el Excel diario abierto en Microsoft Excel, cerrar otro turno: Ajustes › Respaldos
   avisa que quedó pendiente; cerrar Excel y "Regenerar Excel diario": se actualiza. Revisar colores y total.
10. **USB**: ruta `E:\...`, respaldar con la USB conectada y desconectada: el respaldo local se hace igual.
11. **Rutas de Windows**: `C:\Users\Public\Respaldos CajaPOS` (con espacio) se guarda; una ruta relativa se
    rechaza; un límite de crédito negativo se rechaza.
12. **Cerrar la ventana a mitad de venta**: pide confirmación; al volver aparece "Venta sin terminar" y se
    puede continuar o descartar.
13. **Reinstalar encima** con ventas hechas: ventas, clientes, productos, respaldos y configuración siguen ahí.
14. **Actualizar desde la 1.0.8** (copia de la PC o base de prueba): con la 1.0.8 abierta, ejecutar
    `Actualizar_CajaPOS.bat` de la 1.0.9: detiene el servidor viejo (8000), conserva los datos, migra y abre en
    el 8170 pidiendo ingresar. PanPOS no se cierra.
15. **Desinstalar**: la base, `storage\` y `respaldos_actualizacion\` quedan en la carpeta.
16. **Temas**: los 8 temas en claro y oscuro se leen bien en la pantalla de la caja (1366×768).
