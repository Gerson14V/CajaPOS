# 02 · Tecnologías

Versiones según `backend/composer.json` y `frontend/package.json`.

> **Sobre las alternativas:** el repositorio no deja registro de qué otras opciones se evaluaron cuando se
> eligió cada tecnología (varias se heredaron de PanPOS). La columna "Alternativas y por qué no" explica por
> qué las opciones habituales chocan con los requisitos de CajaPOS. Es un razonamiento a partir de esos
> requisitos, no una decisión documentada.

## Backend

| Tecnología | Para qué se usa | Por qué | Alternativas y por qué no |
|---|---|---|---|
| **PHP 8.3+** | Lenguaje del backend. | Existe en versión **portable para Windows** (un ZIP, sin instalar nada) y trae servidor web integrado y SQLite. | Node.js o Python exigirían empaquetar su propio entorno y no traen un servidor y un ORM tan completos de fábrica. |
| **Laravel 13** (`laravel/framework ^13.17`) | Rutas, validación, ORM Eloquent, migraciones, comandos `artisan`, traducciones y manejo de errores. | Ofrece todo lo que necesita una API de negocio sin piezas sueltas. Las migraciones permiten actualizar bases de clientes sin perder datos. | Un micro-framework (Slim, Lumen) obligaría a armar migraciones, validación y CLI a mano. |
| **Laravel Sanctum** (`^4.0`) | Tokens Bearer para la API. | Simple, guarda tokens en la misma base SQLite y no depende de cookies ni sesiones. Se configuró sin guard de sesión, con vencimiento de 20 h y sin escribir `last_used_at`. | JWT o Passport son más complejos de lo necesario para una sola caja local. |
| **SQLite** | Base de datos en un archivo. | Sin servidor, sin servicio de Windows, sin consumo de RAM en reposo. Respaldar es copiar un archivo (`VACUUM INTO`). Con **WAL** y `synchronous=FULL` resiste cortes de luz. | MySQL o PostgreSQL agregan un servicio que instalar, mantener y respaldar, y RAM que no sobra en 4 GB; no aportan nada con una sola caja. |
| **`php -S`** (servidor integrado) | Sirve la API y la interfaz en `127.0.0.1:8170`. | Viene con PHP portable: cero configuración. | Apache o Nginx con PHP-FPM consumen más RAM y complican la instalación. Su límite (un hilo) se compensa con el diseño (ver [09](09-confiabilidad.md)). |
| **OPcache** | Caché de bytecode de PHP. | Es lo que más acelera las respuestas en Windows (`validate_timestamps=0`). | — |
| **PHPUnit 12, Mockery, Collision** | Pruebas de feature. | Estándar de Laravel. | — |
| **Laravel Pint** | Formato del código PHP. | Estándar de Laravel; excluye las migraciones publicadas. | — |

## Frontend

| Tecnología | Para qué se usa | Por qué | Alternativas y por qué no |
|---|---|---|---|
| **React 19** | Interfaz de una sola página. | Estado en memoria (catálogo, carrito) con re-render rápido; `useEffectEvent` permite un solo listener de teclado para el lector de códigos. | Páginas renderizadas por el servidor (Blade) harían una petición por cada acción, y con `php -S` de un hilo la caja no respondería al instante. |
| **TypeScript** (`~6.0`, `strict`) | Tipos para los datos de la API y el estado. | Detecta errores al compilar, sobre todo en montos que llegan como texto (`decimal:2`). | JavaScript puro: más errores en tiempo de ejecución. |
| **Vite 8** | Servidor de desarrollo y compilación. | Rápido; el resultado es HTML, JS y CSS estáticos que `php -S` sirve. Un plugin propio incrusta la fuente de íconos en el CSS. | Webpack o Create React App: más lentos y pesados de configurar. |
| **Bootstrap 5.3** | Base de componentes (grillas, formularios, modales, `data-bs-theme` para modo oscuro). | Liviano y sin JavaScript obligatorio. El aspecto propio de CajaPOS se hace con **CSS propio** (`theme.css`) y variables. | Librerías de componentes pesadas (MUI, Ant Design): demasiado peso para hardware modesto; el proyecto pide preferir CSS propio. |
| **Bootstrap Icons** | Íconos. | Fuente local, sin internet. | Íconos desde CDN: prohibido (sin internet). |
| **Atkinson Hyperlegible Next** (`@fontsource-variable`) | Tipografía. | Diseñada para leerse rápido (distingue 0/O y 1/l); va empaquetada. | Fuentes de Google por internet: prohibido. |
| **axios** | Cliente HTTP. | Interceptores para el token y los errores globales, *timeout* y soporte de `FormData`. | `fetch` nativo: habría que reimplementar interceptores y *timeouts*. |
| **ESLint** + `typescript-eslint` + React Hooks | Calidad del código. | Reglas de hooks y de TypeScript. | — |
| **Playwright** (`@playwright/test`, solo desarrollo) | Pruebas punta a punta. | Maneja Chromium real contra el backend real con `php -S`: prueba teclado, lector, ventanas e impresión como en la caja. No entra al build ni al instalador. | Cypress: más pesado y sin varias pestañas; solo pruebas de componentes no verían el flujo completo de la caja. |
| **Web Audio API** | Sonidos de caja. | Tonos generados en el navegador, sin archivos de audio. | — |

## Ejecución en Windows

| Tecnología | Para qué se usa | Por qué | Alternativas y por qué no |
|---|---|---|---|
| **Edge / Chrome en modo `--app`** | Ventana de la caja. | Edge viene con Windows 11: no hay que instalar nada. `--app` muestra una ventana sin barra de direcciones; un **perfil propio** (`browser_profile`) aísla la caja del navegador personal; las opciones de bajo consumo ahorran RAM. `--kiosk-printing` imprime sin diálogo. | Electron o Tauri: un segundo motor de navegador (más RAM y tamaño) o una cadena de compilación nativa. |
| **VBScript** (`Iniciar_CajaPOS.vbs`) | Lanzador: inicia PHP sin ventana de consola, regenera cachés, migra, vigila el proceso y abre el navegador. | `wscript.exe` viene con Windows y ejecuta sin mostrar consola. | Un `.bat` mostraría una consola negra; un ejecutable propio requeriría compilar en Windows. |
| **Batch (`.bat`/`.cmd`)** | Supervisor, detener, acceso directo y entrada del actualizador. | Nativo de Windows. | — |
| **PowerShell 5.1** | Actualizador (`actualizar_cajapos.ps1`) y búsqueda de procesos por línea de comandos. | Viene con Windows; permite robocopy, CIM/WMI, elevación a administrador y manejo de errores. | — |
| **Inno Setup 6** | Instalador `.exe`. | Gratuito, genera un instalador clásico en español, con reglas para no reemplazar datos existentes (`onlyifdoesntexist`, `uninsneveruninstall`). | MSI/WiX es más complejo; un ZIP sin instalador no crea accesos directos ni desinstalador. |
| **Bash + rsync + Composer + npm** | Empaquetado desde Linux. | El desarrollo ocurre en Linux; los scripts arman paquetes repetibles y verifican la versión con etiquetas git. | — |

## Lo que no se usa, a propósito

- Ningún servicio en la nube, CDN, telemetría ni API externa.
- Ninguna librería de gráficos: el gráfico de reportes se dibuja con el propio React y CSS.
- Ningún gestor de estado externo (Redux, Zustand): alcanza con un contexto de React.
- Ninguna cola de trabajos (Redis, colas de Laravel): las tareas de fondo son procesos `artisan` sueltos
  (`QUEUE_CONNECTION=sync`).
