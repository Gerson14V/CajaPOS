# Revisión completa de CajaPOS

Rama: `revision/auditoria-completa` (sin merge a `main`).

## Estado inicial

- `php artisan test`: 54 pruebas, 440 aserciones, todas pasan.
- `npm run lint`: sin errores.
- `npm run build`: compila sin errores.

## Inventario

Cada archivo se marca [x] cuando se terminó de revisar. Los que se revisaron de forma dirigida o automatizada (y no línea por línea) lo dicen a su lado. `backend/resources/views/.gitkeep` es nuevo (la carpeta la necesita `artisan optimize`).

### Backend: rutas, controladores, middleware

- [x] `backend/app/Http/Controllers/Api/ClienteController.php`
- [x] `backend/app/Http/Controllers/Api/DepartamentoController.php`
- [x] `backend/app/Http/Controllers/Api/ProductoController.php`
- [x] `backend/app/Http/Controllers/Api/ProductoCsvController.php`
- [x] `backend/app/Http/Controllers/Api/ReporteBackupController.php`
- [x] `backend/app/Http/Controllers/Api/TurnoCajaController.php`
- [x] `backend/app/Http/Controllers/Api/UsuarioConfigController.php`
- [x] `backend/app/Http/Controllers/Api/VentaController.php`
- [x] `backend/app/Http/Controllers/Controller.php`
- [x] `backend/app/Http/Middleware/EnsureAdmin.php`
- [x] `backend/routes/api.php`
- [x] `backend/routes/console.php`
- [x] `backend/routes/web.php`

### Backend: servicios

- [x] `backend/app/Services/AsistenteService.php`
- [x] `backend/app/Services/BackupService.php`
- [x] `backend/app/Services/ClienteService.php`
- [x] `backend/app/Services/CsvService.php`
- [x] `backend/app/Services/InventarioService.php`
- [x] `backend/app/Services/LogoService.php`
- [x] `backend/app/Services/ProcesoSegundoPlano.php`
- [x] `backend/app/Services/ProductosCsvService.php`
- [x] `backend/app/Services/ReporteTurnoService.php`
- [x] `backend/app/Services/TurnoCajaService.php`
- [x] `backend/app/Services/VentaService.php`

### Backend: modelos y proveedores

- [x] `backend/app/Models/Cliente.php`
- [x] `backend/app/Models/ConfiguracionSistema.php`
- [x] `backend/app/Models/Departamento.php`
- [x] `backend/app/Models/DetalleVenta.php`
- [x] `backend/app/Models/MovimientoCaja.php`
- [x] `backend/app/Models/MovimientoInventario.php`
- [x] `backend/app/Models/PagoVenta.php`
- [x] `backend/app/Models/Producto.php`
- [x] `backend/app/Models/TurnoCaja.php`
- [x] `backend/app/Models/Usuario.php`
- [x] `backend/app/Models/Venta.php`
- [x] `backend/app/Providers/AppServiceProvider.php`

### Backend: migraciones y seeders

- [x] `backend/database/.gitignore`
- [x] `backend/database/migrations/2026_11_17_152759_create_usuarios_table.php`
- [x] `backend/database/migrations/2026_11_17_152800_create_configuracion_sistema_table.php`
- [x] `backend/database/migrations/2026_11_17_152801_create_departamentos_table.php`
- [x] `backend/database/migrations/2026_11_17_152802_create_productos_table.php`
- [x] `backend/database/migrations/2026_11_17_152803_create_movimientos_inventario_table.php`
- [x] `backend/database/migrations/2026_11_17_152804_create_clientes_table.php`
- [x] `backend/database/migrations/2026_11_17_152805_create_turnos_caja_table.php`
- [x] `backend/database/migrations/2026_11_17_152806_create_movimientos_caja_table.php`
- [x] `backend/database/migrations/2026_11_17_152807_create_ventas_table.php`
- [x] `backend/database/migrations/2026_11_17_152808_create_detalle_ventas_table.php`
- [x] `backend/database/migrations/2026_11_17_152809_create_pagos_venta_table.php`
- [x] `backend/database/migrations/2026_11_17_165833_create_personal_access_tokens_table.php`
- [x] `backend/database/migrations/2026_11_20_000001_add_performance_indexes_to_panpos.php`
- [x] `backend/database/migrations/2026_11_20_000002_harden_ventas_and_turnos_integrity.php`
- [x] `backend/database/migrations/2026_11_23_000001_add_idempotency_to_movimientos_caja.php`
- [x] `backend/database/migrations/2026_11_25_000001_add_numero_dia_to_ventas.php`
- [x] `backend/database/migrations/2026_11_29_000001_add_numero_dia_to_turnos_caja.php`
- [x] `backend/database/migrations/2026_12_02_000001_add_metodo_pago_index_to_pagos_venta.php`
- [x] `backend/database/seeders/DatabaseSeeder.php`

### Backend: pruebas

- [x] `backend/phpunit.xml`
- [x] `backend/tests/Feature/AsistenteTest.php`
- [x] `backend/tests/Feature/CajaPosCoreTest.php`
- [x] `backend/tests/Feature/ClientesTest.php`
- [x] `backend/tests/Feature/ExampleTest.php`
- [x] `backend/tests/Feature/FlujosCajaTest.php`
- [x] `backend/tests/Feature/PersonalizacionTest.php`
- [x] `backend/tests/Feature/ProductosCsvTareaTest.php`
- [x] `backend/tests/Feature/ProductosCsvTest.php`
- [x] `backend/tests/Feature/ReporteTurnoCsvTest.php`
- [x] `backend/tests/Feature/RespaldoTest.php`
- [x] `backend/tests/TestCase.php`

### Backend: configuración y arranque

- [x] `backend/bootstrap/app.php`
- [x] `backend/bootstrap/cache/.gitignore`
- [x] `backend/bootstrap/providers.php`
- [x] `backend/config/app.php`
- [x] `backend/config/auth.php`
- [x] `backend/config/cache.php` — valores por defecto de Laravel; leídos los valores efectivos
- [x] `backend/config/cors.php`
- [x] `backend/config/database.php`
- [x] `backend/config/filesystems.php`
- [x] `backend/config/hashing.php`
- [x] `backend/config/logging.php` — leídos los canales; ver propuesta sobre la rotación de laravel.log
- [x] `backend/config/mail.php` — valores por defecto de Laravel (correo sin uso); leídos los valores efectivos
- [x] `backend/config/queue.php` — valores por defecto de Laravel (cola `sync` en .env); leídos los valores efectivos
- [x] `backend/config/sanctum.php`
- [x] `backend/config/services.php` — servicios externos de la plantilla, sin uso
- [x] `backend/config/session.php` — valores por defecto de Laravel (la API usa tokens, no sesión); leídos los valores efectivos
- [x] `backend/lang/es.json`
- [x] `backend/lang/es/validation.php`

### Backend: otros (public, resources, storage, raíz)

- [x] `backend/.editorconfig`
- [x] `backend/.env.example`
- [x] `backend/.gitattributes`
- [x] `backend/.gitignore`
- [x] `backend/.npmrc` — eliminado (resto sin uso)
- [x] `backend/README.md` — eliminado (resto sin uso)
- [x] `backend/artisan`
- [x] `backend/composer.json` — dependencias: todas en uso
- [x] `backend/composer.lock` — revisado con `composer audit` (5 avisos corregidos), no línea por línea
- [x] `backend/package.json` — eliminado (resto sin uso)
- [x] `backend/public/.htaccess`
- [x] `backend/public/index.php`
- [x] `backend/public/robots.txt`
- [x] `backend/resources/css/app.css` — eliminado (resto sin uso)
- [x] `backend/resources/js/app.js` — eliminado (resto sin uso)
- [x] `backend/resources/views/welcome.blade.php` — eliminado (resto sin uso)
- [x] `backend/server.php`
- [x] `backend/storage/app/.gitignore`
- [x] `backend/storage/app/private/.gitignore`
- [x] `backend/storage/app/public/.gitignore`
- [x] `backend/storage/framework/.gitignore`
- [x] `backend/storage/framework/cache/.gitignore`
- [x] `backend/storage/framework/cache/data/.gitignore`
- [x] `backend/storage/framework/cache/locks/.gitignore`
- [x] `backend/storage/framework/sessions/.gitignore`
- [x] `backend/storage/framework/testing/.gitignore`
- [x] `backend/storage/framework/views/.gitignore`
- [x] `backend/storage/logs/.gitignore`
- [x] `backend/vite.config.js` — eliminado (resto sin uso)

### Frontend: código

- [x] `frontend/src/App.tsx`
- [x] `frontend/src/api/client.ts`
- [x] `frontend/src/components/AsistenteInicial.tsx`
- [x] `frontend/src/components/AvisoFlotante.tsx`
- [x] `frontend/src/components/BotonAccion.tsx`
- [x] `frontend/src/components/CuadreCaja.tsx`
- [x] `frontend/src/components/ErrorBoundary.tsx`
- [x] `frontend/src/components/LoginTurnoModal.tsx`
- [x] `frontend/src/components/ModuloClientes.tsx`
- [x] `frontend/src/components/ModuloConfiguracion.tsx`
- [x] `frontend/src/components/ModuloCorteReportes.tsx`
- [x] `frontend/src/components/ModuloProductosInventario.tsx`
- [x] `frontend/src/components/ModuloProveedores.tsx`
- [x] `frontend/src/components/ModuloVentas.tsx`
- [x] `frontend/src/components/ProductosCsv.tsx`
- [x] `frontend/src/context/PosContext.tsx`
- [x] `frontend/src/main.tsx`
- [x] `frontend/src/theme.css` — revisión dirigida: búsqueda de colores fijos (solo en @media print), medición de contraste de 384 combinaciones y lectura de las reglas de las pantallas nuevas; no línea por línea
- [x] `frontend/src/types/models.ts`
- [x] `frontend/src/types/reportes.ts`
- [x] `frontend/src/utils/fechaLocal.ts`
- [x] `frontend/src/utils/sonidos.ts`
- [x] `frontend/src/utils/tema.ts`
- [x] `frontend/src/utils/ticket.ts`

### Frontend: configuración

- [x] `frontend/.gitignore`
- [x] `frontend/README.md` — eliminado (resto sin uso)
- [x] `frontend/eslint.config.js`
- [x] `frontend/index.html`
- [x] `frontend/package-lock.json` — revisado con `npm audit` (0 vulnerabilidades), no línea por línea
- [x] `frontend/package.json` — dependencias: todas en uso
- [x] `frontend/tsconfig.app.json`
- [x] `frontend/tsconfig.json`
- [x] `frontend/tsconfig.node.json`
- [x] `frontend/vite.config.ts`

### Windows y empaquetado

- [x] `empaquetar_actualizacion.sh`
- [x] `empaquetar_windows.sh`
- [x] `iniciar.sh`
- [x] `scripts/preparar_app.sh`
- [x] `windows/CajaPOS_Setup.iss`
- [x] `windows/Detener_CajaPOS.bat`
- [x] `windows/Iniciar_CajaPOS.vbs`
- [x] `windows/Instalar_Acceso_Directo.bat`
- [x] `windows/actualizacion/Actualizar_CajaPOS.bat`
- [x] `windows/actualizacion/LEEME_ACTUALIZACION.txt`
- [x] `windows/actualizacion/actualizar_cajapos.ps1`
- [x] `windows/actualizacion/verificar_bd.php`
- [x] `windows/php-cajapos.ini`

### Raíz y documentación

- [x] `.gitignore`
- [x] `CLAUDE.md`
- [x] `PLAN.md`
- [x] `README.md`

### Alcance de la lectura

- Leídos completos: rutas, middleware, todos los controladores, servicios, modelos, migraciones, seeder, comandos, `server.php`, `api/client.ts`, `PosContext.tsx`, `App.tsx`, `ModuloVentas.tsx`, utilidades, componentes compartidos, lanzador `.vbs`, `.bat`, `.iss`, `.ini`, actualizador `.ps1`, `verificar_bd.php` y los `.sh`.
- En `ModuloConfiguracion.tsx`, `ModuloCorteReportes.tsx`, `ModuloClientes.tsx`, `ModuloProductosInventario.tsx`, `ModuloProveedores.tsx` y `LoginTurnoModal.tsx` se leyó completa la lógica (estado, efectos, llamadas a la API, atajos). El marcado JSX se revisó por partes y además se probó en el navegador.
- En las pruebas, las de `CajaPosCoreTest.php` se leyeron por sus aserciones; las demás, completas.
- Archivos marcados como revisión dirigida o automatizada: `theme.css`, los `.lock` y los `config/*.php` con valores por defecto de Laravel.
- Los scripts de Windows se revisaron leyéndolos, **sin ejecutarlos**: no hay Windows en este equipo.

## Errores corregidos

| # | Archivo | Problema | Cómo se corrigió | Prueba | Commit |
|---|---|---|---|---|---|
| 1 | `backend/database/seeders/DatabaseSeeder.php` | El instalador 1.0.2 traía como carpeta de respaldos la ruta temporal de Linux donde se armó (`/tmp/tmp…/CajaPOS 1.0.2 Instalador/…`). Funcionaba por un descarte para Windows, pero Configuración mostraba esa ruta y revelaba la del equipo de empaquetado. | Valor inicial vacío (= `storage/app/backups` de cada instalación) y texto de ayuda en el campo. | `AsistenteTest::test_instalacion_nueva_no_trae_rutas_del_equipo_donde_se_armo` | `458108f` |
| 2 | `backend/app/Services/CsvService.php` | Inyección de fórmulas: un producto, cliente o concepto que empieza con `= + - @` se ejecutaba en Excel al abrir el catálogo o el CSV del turno. | Al exportar se antepone un apóstrofo a esos textos; al importar se quita (la ida y vuelta queda idéntica). Los números negativos no se tocan. | `ProductosCsvTest::test_exportar_neutraliza_formulas_y_la_importacion_las_devuelve_igual` + recorrido de punta a punta | `58a9d22` |
| 3 | `backend/app/Services/CsvService.php` | `"1.500"` (punto de miles) se importaba como ₡1,50: precio mil veces menor. | Grupos de tres dígitos con punto y sin coma se leen como entero. | `ProductosCsvTest::test_leer_numero_entiende_el_punto_de_miles` + recorrido de punta a punta | `a7922dd` |
| 4 | `frontend/src/theme.css` | Contraste insuficiente: `.text-danger` en modo oscuro (~3,5:1) y el botón "Descartar esa venta" (3,13–4,34:1) en los 8 temas. | `.text-danger`/`.text-success` usan los colores de texto del tema; el botón toma el color del aviso. 384 combinaciones medidas ≥ 4,61:1. | Medición en el navegador (8 temas × claro/oscuro) | `845bda0` |
| 5 | `frontend/src/components/ModuloCorteReportes.tsx` | Billetes y monedas del corte escritos a mano como `₡20,000` (el resto de la caja muestra `₡20 000`). | Etiquetas generadas con `toLocaleString('es-CR')`. | lint + build | `6c1b4db` |
| 6 | `backend/` (esqueleto de Laravel) | `welcome.blade.php` (cargaba fuentes por CDN), README, `package.json`, `vite.config.js`, `resources/js`, `resources/css` y `.npmrc` sin uso. | Eliminados; se conserva `resources/views/` (la usa `artisan optimize`) y se limpian exclusiones del empaquetado. | `artisan optimize` + pruebas | `688b18d` |
| 7 | `frontend/README.md` | Texto de la plantilla de Vite en inglés. | Eliminado. | — | `7e260aa` |
| 8 | `iniciar.sh` | Ruta fija `~/Proyectos/CajaPOS`. | Toma la carpeta del propio script. | `bash -n` | `9a7f5c1` |
| 9 | `empaquetar_windows.sh`, `windows/actualizacion/LEEME_ACTUALIZACION.txt` | El LEEME del instalador mandaba cambiar la contraseña en Cajeros (ahora lo hace el asistente); las novedades venían del proyecto anterior y nombraban secciones inexistentes. | Textos actualizados con los nombres reales de Ajustes. | — | `8739af1` |
| 10 | `frontend/tsconfig.app.json` | TypeScript sin modo estricto (no revisaba nulos ni tipos implícitos). | `"strict": true` (el código ya cumplía: 0 errores). | `tsc` + build | `4a7842c` |

Verificación final: `php artisan test` (57 pruebas, 453 aserciones, dos rondas), `npm run lint` y `npm run build` sin errores; recorrido de punta a punta contra `php -S` real con base nueva (42/42 controles: asistente, todas las formas de cobro, ticket en espera, anulación, abonos, préstamos, CSV de productos, respaldos, permisos del cajero, cierre de dos turnos); sonda de 77 peticiones mal formadas + 3 archivos como admin: 0 errores 500.

## Mejoras propuestas que NO hice

| Propuesta | Motivo para no hacerla |
|---|---|
| Renombrar la migración `2026_11_20_000001_add_performance_indexes_to_panpos.php` (menciona "panpos"). | Regla de CLAUDE.md: no editar migraciones publicadas; renombrarla haría que una base ya migrada intente crear los índices otra vez. |
| Migración `add_numero_dia_to_ventas` usa `chunk()` filtrando por la columna que actualiza (con más de 500 ventas sin número se saltaría filas). | Ya publicada. En una instalación nueva no hay filas que rellenar, así que no afecta a CajaPOS. |
| Rotar `laravel.log` (canal `single`, crece sin límite; solo registra errores). | Cambio de configuración de producción; bajo impacto con `LOG_LEVEL=error`. Se haría con `LOG_CHANNEL=daily` en el `.env` del instalador. |
| Avisar en Configuración cuando la USB está configurada pero desconectada. | Mejora de interfaz (hoy solo falta el texto "también en la USB"); requiere guardar un campo nuevo en `ultimo_respaldo`. |
| Límite de largo para los valores de Configuración (el nombre del negocio acepta 5 000 caracteres; el asistente lo limita a 100). | Solo lo puede cambiar el admin; habría que decidir el límite de cada campo. |
| Máximo para precios (la columna es `decimal(10,2)` pero SQLite no lo impone). | Bajo riesgo; requiere decidir el tope. |
| El catálogo envía `precio_compra` también a los cajeros (la interfaz solo oculta la ganancia). | Cambiaría el contrato de la API; en una sola caja el riesgo es bajo. |
| Leer celdas CSV con saltos de línea dentro de comillas (Alt+Enter en Excel). | Hoy esa fila sale como error en la vista previa (no es silencioso); corregirlo exige reescribir el lector. |
| Reactivar productos desactivados desde la pantalla de Productos (hoy solo por CSV). | Funcionalidad nueva. |
| Renombrar un departamento a un nombre que ya usa uno eliminado da "Ya existe" aunque no se vea. | Caso raro; la solución (reactivar o renombrar el eliminado) es una decisión de producto. |

## Riesgos o dudas que necesitan tu decisión

1. **Importar CSV reemplaza las existencias.** El CSV exportado trae `stock_actual`. Si se exporta a las 9:00, se cambian precios en Excel y se importa a las 17:00, las existencias de todos los productos vuelven a las de las 9:00 y el inventario pierde las ventas del día. La vista previa lo muestra como un cambio, pero es fácil pasarlo por alto. Opciones: (a) ignorar `stock_actual` en productos existentes (solo cuenta en productos nuevos; las existencias se ajustan con Entradas/Ajustes), (b) mantenerlo pero con una advertencia destacada en la vista previa, (c) dejarlo así. Recomiendo (a).
2. **`Detener_CajaPOS.bat`**: si el comando de PowerShell falla (por ejemplo, acceso denegado), el respaldo hace `taskkill /F /IM php.exe` y cierra **todos** los PHP del equipo, aunque el comentario dice lo contrario. No lo cambié porque no puedo probarlo en Windows. Propuesta: quitar ese respaldo o limitarlo a `php.exe` de la carpeta de CajaPOS.
3. **Supervisor del servidor** (`cajapos_supervisor.cmd`, lo genera `Iniciar_CajaPOS.vbs`): el contador `FALLOS` nunca vuelve a 0, así que cuenta caídas totales y no seguidas. Con cinco caídas espaciadas en el día, el servidor queda detenido hasta reiniciar CajaPOS. Propuesta: reiniciar el contador si PHP corrió más de 60 segundos. Tampoco lo cambié sin poder probarlo en Windows.
4. **`APP_KEY` compartida**: el instalador genera la clave una vez por ZIP, así que todas las cajas instaladas con el mismo ZIP la comparten. Hoy no se usa para cifrar datos (Sanctum guarda los tokens con hash), pero conviene generarla en el primer arranque si en el futuro se cifra algo.
5. **Instaladores ya generados**: los ZIP 1.0.0–1.0.2 del Escritorio traen la ruta de respaldos de Linux (error 1) y no tienen estas correcciones. Si esta rama se aprueba, habría que sacar la 1.0.3.
