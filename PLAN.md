# Plan de trabajo — CajaPOS 1.0.0

Marcar cada tarea con `[x]` al terminarla. Una tarea = un commit.
Al final de cada fase: `php artisan test`, `npm run lint` y `npm run build` sin errores.

## Fase 0 — Preparación (manual, antes de usar Claude Code)

- [x] Borrar la carpeta `.git` heredada de PanPOS y ejecutar `git init`.
- [x] Borrar `backend/CLAUDE.md` y `backend/AGENTS.md` (son plantillas de Laravel Boost que piden instalar paquetes).
- [x] Copiar `CLAUDE.md` y `PLAN.md` a la raíz del proyecto.
- [x] Revisar `.gitignore` de la raíz, `backend/` y `frontend/` según la sección "Repositorio" de `CLAUDE.md`.
- [x] Borrar `backend/database/database.sqlite` y `backend/.env` locales que vengan de PanPOS (contienen datos reales).
- [x] Correr las pruebas actuales y anotar si alguna falla (línea base).
- [x] Primer commit, crear el repositorio público en GitHub (sin licencia) y hacer push.

## Fase 1 — Quitar todo lo de panadería

- [x] Renombrar PanPOS → CajaPOS en `windows/` (lanzador, detener, actualización, `php-*.ini`), `empaquetar_*.sh`, `scripts/` y `iniciar.sh`.
- [x] Instalador: `CajaPOS_Setup.iss` con **AppId nuevo**, nombre "CajaPOS", publicador genérico, carpeta `C:\CajaPOS`, versión 1.0.0.
- [x] Reemplazar `assets/panpos.ico` y `assets/logo.jpg` por el logo genérico (`assets/cajapos.ico`, `assets/cajapos-logo.svg`) y los íconos de `frontend/public/`.
- [x] `index.html`: título "CajaPOS - Punto de venta" (el lanzador busca la ventana por ese título exacto).
- [x] Renombrar clases `panpos-*` → `cajapos-*` y el plugin de Vite `panpos-iconos-incrustados`.
- [x] Renombrar `PanPosCoreTest` → `CajaPosCoreTest`.
- [x] Textos de interfaz: "Botones rápidos de panadería" → "Botones rápidos"; quitar cualquier otra mención a panadería.
- [x] Buscar al final: `grep -rniE "panader|don paco|bakery|panpos|reposter"` debe salir vacío (excepto `node_modules`/`vendor`).

## Fase 2 — Quitar lo que ya no aplica

- [x] Eliminar la sección de **Impuestos (IVA)** de Configuración y sus claves.
- [x] Eliminar el **Excel diario**: `ReporteExcelDiarioService`, sus rutas, la clave `ruta_excel_maestro` y la UI asociada.
- [x] Eliminar la sección de **Facturación electrónica** de Configuración y sus claves `fe_*` (fuera de alcance).
- [x] Seeder: solo configuración base, departamento "General" y usuario admin temporal. Sin productos ni departamentos de ejemplo.

## Fase 3 — Temas y personalización

- [x] Pasar `theme-bakery.css` a `theme.css` con variables neutras (`--color-primario`, `--color-fondo`, …).
- [x] Definir 8 temas predefinidos (azul neutro por defecto) y selector en Configuración; se aplican al iniciar.
- [x] Mantener el modo claro/oscuro por usuario funcionando con los 8 temas.
- [x] Subida de logo en Configuración (guardado en `storage`, validar tipo y tamaño); mostrar en barra superior. **No** en el tiquete.
- [x] Tiquete: agregar la leyenda "Comprobante interno - no válido como factura".

## Fase 3B — Reestructuración visual (ver "Identidad visual propia" en `CLAUDE.md`)

Objetivo: que CajaPOS no se vea igual a PanPOS. Proponer cada pantalla y esperar aprobación antes de implementarla.

- [x] Definir la nueva línea visual: tipografía (empaquetada local), espaciados, bordes, sombras, estilo de botones, tarjetas y tablas.
- [x] Nueva estructura de navegación (barra superior / lateral, ubicación de usuario, turno y atajos).
- [x] Rediseñar pantalla de **ventas** (la más importante: mismos atajos, mismos pasos para cobrar, respuesta instantánea).
- [x] Rediseñar login y apertura/cierre de turno.
- [x] Rediseñar clientes/fiados, productos/inventario y proveedores.
- [x] Rediseñar corte y reportes.
- [x] Rediseñar configuración, modales y avisos flotantes.
- [x] Revisar los 8 temas en claro y oscuro y en 1366×768.
- [x] Verificar que ningún atajo de teclado ni flujo se haya perdido.

## Fase 4 — Asistente de primer arranque

- [x] El asistente se diseña ya con la nueva línea visual de la fase 3B.
- [x] Clave de configuración `asistente_completado`.
- [x] Pantalla paso a paso: nombre del negocio → logo (opcional) → tema → ancho de papel → nueva contraseña de admin.
- [x] Mientras no esté completado, el sistema no permite vender.
- [x] Pruebas del flujo completo.

## Fase 5 — Confiabilidad de datos

- [ ] SQLite con `journal_mode=WAL` y `synchronous=FULL` (verificar cómo está hoy en `config/database.php` / `AppServiceProvider`).
- [ ] Carrito en `localStorage` con debounce; ofrecer recuperarlo al abrir; borrarlo al cobrar o cancelar.
- [ ] Respaldos: comando `artisan` que copia la base, guarda local + USB y conserva los últimos 30.
- [ ] Respaldo automático al cerrar turno, lanzado como **proceso aparte** (no dentro de la petición).
- [ ] Botón "Respaldar ahora" en Configuración.
- [ ] Revisar que el respaldo al iniciar del lanzador siga funcionando con los nuevos nombres.

## Fase 6 — CSV

- [ ] Utilidad común para escribir/leer CSV (UTF-8 con BOM, separador `;`).
- [ ] Reporte de turno en CSV generado automáticamente al cerrar turno (proceso aparte), en carpeta configurable.
- [ ] Exportar productos desde Configuración.
- [ ] Importar productos: vista previa con errores por fila → confirmar → aplicar en una transacción.
- [ ] Pruebas de exportar → importar ida y vuelta sin perder datos.

## Fase 7 — Rendimiento

- [ ] Revisar todas las peticiones que dispara la pantalla de ventas; ninguna debe tardar más de ~100 ms.
- [ ] Confirmar que ninguna tarea pesada quede en el flujo de cobro.

## Fase 8 — Pruebas finales y entrega

- [ ] Instalación limpia en una PC con Windows: asistente, venta, cierre de turno, respaldo, CSV.
- [ ] Simular corte de luz (apagar a la fuerza) durante una venta y verificar que nada se pierde ni se corrompe.
- [ ] README para GitHub con capturas, stack y nota de "todos los derechos reservados".
- [ ] Etiqueta `v1.0.0` y generar el instalador.
