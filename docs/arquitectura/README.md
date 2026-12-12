# Documentación técnica de CajaPOS

Documentación de arquitectura de **CajaPOS 1.0.5**, escrita a partir del código (la fuente de verdad).
Donde el código no permite saber algo con certeza, se dice "no determinado".

## Resumen en una página

**Qué es.** Un punto de venta para pulperías, panaderías y negocios pequeños de Costa Rica. Corre
**100 % sin internet** en **una sola PC con Windows** (desde 4 GB de RAM) y se instala con un `.exe`.

**Cómo está hecho.**

```mermaid
flowchart LR
    U[Cajero] --> E["Edge --app<br/>React 19 + TS<br/>catálogo y carrito en memoria"]
    E -->|JSON + token| P["php -S 127.0.0.1:8170<br/>Laravel 13 API"]
    P --> D[("SQLite<br/>WAL + synchronous=FULL")]
    P -->|procesos aparte| B["artisan: respaldos y CSV"]
    B --> D
    L["Iniciar_CajaPOS.vbs<br/>supervisor"] --> P
    L --> E
```

- **Backend:** Laravel 13 como API REST, Sanctum (tokens). La lógica vive en `app/Services/`; los
  controladores son delgados.
- **Frontend:** React 19 + TypeScript estricto + Vite, Bootstrap 5 con CSS propio y 8 temas en modo claro y
  oscuro.
- **Datos:** un archivo SQLite con WAL y `synchronous=FULL`; respaldos `VACUUM INTO` al iniciar, a diario,
  al cerrar cada turno y manuales; se conservan los últimos 30, en la PC y en la USB.
- **Windows:** PHP portable, lanzador VBScript con supervisor, Edge en modo aplicación con perfil propio,
  instalador Inno Setup y actualizador PowerShell que respalda, verifica y restaura solo.

**Las cinco decisiones que explican el resto.**

1. **Sin internet** → todo empaquetado, base local.
2. **Servidor de un solo hilo** (`php -S`) → catálogo en el navegador y tareas pesadas en procesos aparte.
3. **No perder una venta** → WAL + `synchronous=FULL`, transacciones, claves de idempotencia y carrito en
   `localStorage`.
4. **Hardware modesto** → SQLite, sin librerías pesadas, navegador con opciones de bajo consumo, OPcache.
5. **Una sola caja y genérico** → un turno abierto a la vez, arranque vacío y asistente de configuración.

**Calidad.** 228 pruebas de feature (PHPUnit), 125 pruebas punta a punta (Playwright), TypeScript estricto,
ESLint y Pint.

## Índice

| # | Documento | Contenido |
|---|---|---|
| 01 | [Visión general](01-vision-general.md) | Qué es, para quién, requisitos y diagrama de componentes. |
| 02 | [Tecnologías](02-tecnologias.md) | Cada tecnología: para qué, por qué y alternativas. |
| 03 | [Estructura](03-estructura.md) | Árbol comentado de todos los archivos. |
| 04 | [Base de datos](04-base-de-datos.md) | Diagrama ER, tablas, índices, migraciones, WAL. |
| 05 | [Backend](05-backend.md) | Rutas, controladores, servicios, modelos, errores. |
| 06 | [Frontend](06-frontend.md) | Arranque, estado, API, componentes, temas, atajos. |
| 07 | [Flujos](07-flujos.md) | Diagramas de secuencia de punta a punta. |
| 08 | [Reglas de negocio](08-reglas-de-negocio.md) | Cálculos, numeración, existencias, crédito, permisos. |
| 09 | [Confiabilidad](09-confiabilidad.md) | Respaldos, cortes de luz, idempotencia, un solo hilo. |
| 10 | [Windows](10-windows.md) | Empaquetado, instalador, lanzador, actualizador. |
| 11 | [Pruebas](11-pruebas.md) | Qué se prueba, cómo y qué no. |
| 12 | [Glosario y límites](12-glosario-y-limites.md) | Términos, límites conocidos y fuera de alcance. |

## Cómo leer esta documentación

- **Si vas a mantener el sistema:** 01 → 03 → 04 → 05 → 06 → 08, y luego 07 cuando toques un flujo. Antes
  de tocar respaldos, procesos o la instalación, lee 09 y 10. Antes de dar algo por terminado:
  `php artisan test`, `npm run lint` y `npm run build`.
- **Si estás evaluando el proyecto (entrevista técnica):** este resumen, luego 01, 02 y 09. Son los que
  explican las decisiones y sus consecuencias. 07 muestra cómo encaja todo en un cobro real.
- Los nombres de archivos, clases y métodos coinciden con el código; las rutas son relativas a la raíz del
  repositorio.
- Los diagramas usan [Mermaid](https://mermaid.js.org/); GitHub los muestra directamente.

## Otros documentos del repositorio

- [`README.md`](../../README.md): presentación del proyecto y capturas.
- [`docs/PLAN.md`](../PLAN.md): plan por fases con el que CajaPOS se separó de PanPOS.
- [`docs/REVISION_CLAUDE.md`](../REVISION_CLAUDE.md) y
  [`docs/REVISION_ANTIGRAVITY.md`](../REVISION_ANTIGRAVITY.md): auditorías del código, hallazgos y decisiones.
