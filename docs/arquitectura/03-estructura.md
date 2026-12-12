# 03 · Estructura del repositorio

Árbol de todos los archivos versionados (`git ls-files`), comentado. Las carpetas que no se versionan
(`vendor/`, `node_modules/`, `dist/`, `.env`, bases de datos, respaldos) aparecen al final.

```
CajaPOS/
├── README.md                     Presentación del proyecto (portafolio): qué es, stack, decisiones, cómo correrlo.
├── .gitignore                    Excluye datos reales (*.sqlite, respaldos, reportes, .env), empaquetados
│                                 (CajaPOS_Windows/, *.exe, *.zip, php/, browser_profile/) y CLAUDE.md.
├── iniciar.sh                    Desarrollo: levanta backend (8170) y frontend (Vite) a la vez.
├── empaquetar_windows.sh         Arma el ZIP del instalador (ver 10-windows).
├── empaquetar_actualizacion.sh   Arma el ZIP del actualizador; corre las pruebas antes.
├── scripts/
│   └── preparar_app.sh           Copia el backend de producción + frontend compilado + VERSION_CAJAPOS.txt.
├── assets/
│   ├── cajapos.ico               Ícono genérico: instalador, accesos directos y favicon.
│   └── cajapos-logo.svg          Logo genérico en vectores (archivo de origen; ningún script lo referencia).
│
├── backend/                      API Laravel 13 (ver 05-backend)
│   ├── artisan                   CLI de Laravel.
│   ├── server.php                Enrutador de `php -S`: sirve archivos de public/ o pasa a Laravel.
│   ├── composer.json / .lock     Dependencias PHP.
│   ├── phpunit.xml               Suite Feature con SQLite en memoria.
│   ├── pint.json                 Formato PHP; excluye migraciones.
│   ├── .env.example              Plantilla del .env de desarrollo.
│   ├── .editorconfig, .gitattributes, .gitignore
│   ├── app/
│   │   ├── Http/
│   │   │   ├── Controllers/Controller.php      Clase base vacía.
│   │   │   ├── Controllers/Api/
│   │   │   │   ├── UsuarioConfigController.php Login, sesión, usuarios, configuración, logo, asistente.
│   │   │   │   ├── ProductoController.php      Catálogo, alta/edición/baja, ajustes de existencias, kardex.
│   │   │   │   ├── ProductoCsvController.php   Exportar/subir/aplicar CSV (procesos aparte, 202).
│   │   │   │   ├── DepartamentoController.php  Departamentos ("proveedores" en pantalla).
│   │   │   │   ├── ClienteController.php       Clientes, estado de cuenta, préstamos y abonos.
│   │   │   │   ├── TurnoCajaController.php     Abrir, movimientos, corte por turno y por día, cerrar.
│   │   │   │   ├── VentaController.php         Cobro, en espera, anulación, listado.
│   │   │   │   └── ReporteBackupController.php Reporte por periodo y respaldo manual.
│   │   │   └── Middleware/EnsureAdmin.php      403 si no es admin activo.
│   │   ├── Models/               Usuario, ConfiguracionSistema, Departamento, Producto, MovimientoInventario,
│   │   │                         Cliente, TurnoCaja, MovimientoCaja, Venta, DetalleVenta, PagoVenta.
│   │   ├── Providers/AppServiceProvider.php    PRAGMA de SQLite en cada conexión.
│   │   └── Services/             Lógica de negocio:
│   │       ├── VentaService.php              Cobro y anulación.
│   │       ├── TurnoCajaService.php          Turnos, movimientos de caja, cortes.
│   │       ├── ClienteService.php            Lista con último movimiento; saldo desde el libro.
│   │       ├── InventarioService.php         Único camino para cambiar existencias (kardex).
│   │       ├── BackupService.php             Respaldos VACUUM INTO, rotación, USB.
│   │       ├── ProductosCsvService.php       Exportar e importar el catálogo (cualquier sistema, asignar columnas).
│   │       ├── ExcelDiarioService.php        Excel diario Ventas_Diarias_CajaPOS.xlsx (ZipArchive, sin librerías).
│   │       ├── CsvService.php                Formato CSV común y lector flexible (codificación, separador).
│   │       ├── AsistenteService.php          Asistente de primer arranque.
│   │       ├── LogoService.php               Logo del negocio.
│   │       └── ProcesoSegundoPlano.php       Lanza `php artisan …` como proceso aparte.
│   ├── bootstrap/
│   │   ├── app.php               Rutas, errores en JSON para /api.
│   │   ├── providers.php         Registra AppServiceProvider.
│   │   └── cache/.gitignore      Carpeta de cachés (se generan en la caja).
│   ├── config/                   Configuración de Laravel. Propios de CajaPOS: database.php (WAL, FULL,
│   │                             IMMEDIATE), sanctum.php (20 h, sin last_used_at), cors.php (orígenes de
│   │                             desarrollo), app.php (Costa Rica, es), auth.php (modelo Usuario). El resto
│   │                             (cache, filesystems, hashing, logging, mail, queue, services, session) es
│   │                             la plantilla de Laravel.
│   ├── database/
│   │   ├── .gitignore            Excluye *.sqlite*.
│   │   ├── migrations/           18 migraciones (ver 04-base-de-datos).
│   │   └── seeders/DatabaseSeeder.php   Admin temporal, configuración base y departamento "General".
│   ├── lang/
│   │   ├── es.json               Textos sueltos de Laravel en español.
│   │   └── es/validation.php     Mensajes de validación y nombres de campos en español.
│   ├── public/
│   │   ├── index.php             Punto de entrada de Laravel.
│   │   └── .htaccess             Para Apache (no se usa con php -S).
│   │                             (En producción: pos.html, assets/, íconos; los copia preparar_app.sh.)
│   ├── resources/views/.gitkeep  Carpeta vacía que `artisan optimize` necesita.
│   ├── routes/
│   │   ├── api.php               Todas las rutas /api (ver tabla en 05-backend).
│   │   ├── web.php               Cualquier ruta que no sea /api → public/pos.html.
│   │   └── console.php           Comandos cajapos:respaldo, cajapos:excel-diario, cajapos:productos-csv.
│   ├── storage/**/.gitignore     Mantienen la estructura de storage/ vacía en git.
│   └── tests/
│       ├── TestCase.php          Base: simula ProcesoSegundoPlano en todas las pruebas.
│       └── Feature/              17 archivos, 228 pruebas (ver 11-pruebas).
│
├── frontend/                     React 19 + TypeScript (ver 06-frontend)
│   ├── index.html                Título "CajaPOS - Punto de venta" (el lanzador busca la ventana por él).
│   ├── package.json / package-lock.json
│   ├── vite.config.ts            Plugin que incrusta la fuente de íconos.
│   ├── tsconfig.json, tsconfig.app.json, tsconfig.node.json   TypeScript estricto.
│   ├── eslint.config.js
│   ├── playwright.config.ts      Pruebas punta a punta: backend de prueba (8181) e interfaz compilada (4181).
│   ├── e2e/                      16 archivos, 125 pruebas punta a punta; preparar_base.php recrea la base
│   │                             de prueba; ayudantes.ts; .tmp/ (base, storage, respaldos; fuera de git).
│   ├── .gitignore
│   ├── public/                   favicon.ico, icon-64.png, icon-256.png.
│   └── src/
│       ├── main.tsx              Arranque: estilos, fuente, tema guardado, ErrorBoundary.
│       ├── App.tsx               Barra lateral, módulos, F1–F4, Salir con cierre de turno.
│       ├── theme.css             Variables de los 8 temas, modo claro/oscuro y todo el estilo propio.
│       ├── api/client.ts         axios, token, reintentos idempotentes, mensajes de error.
│       ├── context/PosContext.tsx  Estado global: sesión, turno, catálogos, carrito.
│       ├── components/
│       │   ├── LoginTurnoModal.tsx           Ingreso, turno en curso, abrir turno.
│       │   ├── AsistenteInicial.tsx          Asistente de 5 pasos.
│       │   ├── ModuloVentas.tsx              La caja (F1).
│       │   ├── ModuloClientes.tsx            Clientes y fiados (F2).
│       │   ├── ModuloProductosInventario.tsx Productos e inventario (F3).
│       │   ├── ModuloProveedores.tsx         Proveedores (F4).
│       │   ├── ModuloCorteReportes.tsx       Corte y reportes.
│       │   ├── ModuloConfiguracion.tsx       Ajustes (admin).
│       │   ├── ProductosCsv.tsx              Exportar/importar productos.
│       │   ├── CuadreCaja.tsx                Esperado vs. contado.
│       │   ├── BotonAccion.tsx               Botón con estado de carga.
│       │   ├── AvisoFlotante.tsx             Avisos sobre la caja.
│       │   └── ErrorBoundary.tsx             Pantalla de error recuperable.
│       ├── types/models.ts, types/reportes.ts   Tipos del JSON de la API.
│       └── utils/ticket.ts, sonidos.ts, tema.ts, fechaLocal.ts
│
├── windows/                      Todo lo que corre en la caja (ver 10-windows)
│   ├── CajaPOS_Setup.iss         Instalador Inno Setup 6; define la versión (MyAppVersion).
│   ├── Iniciar_CajaPOS.vbs       Lanzador, supervisor y navegador.
│   ├── Detener_CajaPOS.bat       Detiene el servidor del puerto 8170.
│   ├── Instalar_Acceso_Directo.bat  Acceso directo sin instalador.
│   ├── php-cajapos.ini           Configuración de PHP portable (extensiones, OPcache, límites).
│   └── actualizacion/
│       ├── Actualizar_CajaPOS.bat       Entrada del actualizador.
│       ├── actualizar_cajapos.ps1       Actualizador seguro en 7 pasos con restauración.
│       ├── verificar_bd.php             quick_check + conteo de registros (solo lectura).
│       └── LEEME_ACTUALIZACION.txt      Instrucciones para el usuario.
│
└── docs/
    ├── arquitectura/             Esta documentación.
    ├── capturas/                 ajustes.png, cobro.png, corte.png, turno.png, ventas.png (README).
    ├── PLAN.md                   Plan de trabajo por fases con el que se construyó CajaPOS desde PanPOS.
    ├── REVISION_CLAUDE.md        Informe de la auditoría completa del código (hallazgos y decisiones).
    ├── REVISION_ANTIGRAVITY.md   Segunda auditoría (27 hallazgos), base de las versiones 1.0.4 y 1.0.5.
    ├── PRUEBAS_FUNCIONALES.md    Inventario de pantallas, atajos, rutas, procesos y claves con la prueba de cada situación.
    └── INFORME_VERIFICACION.md   Verificación de la 1.0.9: errores corregidos, riesgos y qué probar en Windows.
```

## No versionado (se genera o es propio de cada caja)

| Ruta | Qué es |
|---|---|
| `backend/vendor/`, `frontend/node_modules/` | Dependencias (`composer install`, `npm install`). |
| `frontend/dist/` | Compilación de Vite. |
| `backend/.env` | Configuración local (en Windows lo genera el empaquetado). |
| `backend/database/database.sqlite*` | La base de datos. |
| `backend/storage/app/{backups,reportes,importaciones,private/logo}` | Respaldos, CSV, tareas CSV y logo. |
| `CLAUDE.md` | Instrucciones de trabajo del asistente de código (ignorado). |
| `C:\CajaPOS\php`, `browser_profile`, `respaldos_actualizacion`, logs | Solo existen en la caja instalada. |
