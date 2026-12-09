# 01 · Visión general

## Qué es CajaPOS

CajaPOS es un **punto de venta** para negocios pequeños de Costa Rica: pulperías, minisúper, panaderías,
sodas y similares. Registra ventas con lector de códigos de barras, controla existencias, lleva las cuentas
de clientes que compran fiado y hace el corte de caja al final del turno.

Nació como copia de un sistema hecho para una panadería en particular (PanPOS) y se convirtió en un
producto **genérico**: nada del código se refiere a un negocio o rubro; nombre, logo, tema, datos del
tiquete y rutas salen de la configuración. También se rediseñó toda la interfaz, conservando el mismo
flujo de trabajo, atajos y cantidad de pasos para cobrar.

## Para quién

- **El dueño o administrador** (`admin`): configura la caja, ve ganancias, administra usuarios y respaldos.
- **El cajero** (`cajero`): vende, cobra, recibe abonos, registra entradas y salidas y cierra su turno.
- Negocios con **una sola computadora**, muchas veces sin internet estable y con poca experiencia técnica:
  la instalación es un `.exe` y el uso diario es un ícono en el Escritorio.

## Requisitos que definen la arquitectura

| Requisito | Qué implica |
|---|---|
| **100 % sin internet** | Todo va empaquetado: PHP, librerías, fuente tipográfica, íconos. Sin CDN, APIs externas ni telemetría. Base de datos local. |
| **Hardware modesto** (Windows 11, desde 4 GB de RAM) | PHP portable con servidor integrado en lugar de un servidor web; SQLite en lugar de un motor de base de datos; navegador con opciones de bajo consumo; sin librerías de interfaz pesadas. |
| **Respuesta instantánea** | El catálogo vive en memoria del navegador; las tareas pesadas corren fuera de la petición. |
| **Una sola caja** | Sin red ni sincronización: un archivo SQLite, un turno abierto a la vez, el servidor escucha solo en `127.0.0.1`. |
| **No perder ventas** | SQLite en modo WAL con `synchronous=FULL`, transacciones, idempotencia, carrito recuperable y respaldos automáticos. |
| **Genérico** | Arranque vacío (solo el admin y el departamento "General") y asistente de primer arranque. |
| **Fuera de alcance, a propósito** | IVA o cualquier impuesto, factura electrónica de Hacienda, cantidades decimales o venta por peso, varias cajas, nube. |

## Funciones

- **Ventas**: lector de códigos, búsqueda por nombre, `3*código`, códigos cortos, botones rápidos, artículo
  común, pago en efectivo, tarjeta, SINPE Móvil, crédito o mixto, tickets en espera, ventas del día,
  reimpresión y anulación.
- **Caja**: apertura con fondo, entradas y salidas, préstamos y abonos de clientes, corte por turno y por
  día con conteo de billetes, sobrante o faltante.
- **Clientes**: saldo, estado de cuenta, límite de crédito como advertencia.
- **Productos e inventario**: existencias con kardex, entradas, ajustes, mermas, alertas.
- **Proveedores**: agrupación de productos (departamentos) y ranking de ventas por proveedor.
- **Reportes**: por día, semana, mes o intervalo; métodos de pago, departamentos, productos y horas.
- **Configuración**: datos del negocio, logo, 8 temas en modo claro y oscuro, tiquete de 58 u 80 mm,
  impresión silenciosa, usuarios, respaldos, importar productos desde cualquier sistema o Excel y exportarlos
  en CSV.

## Diagrama de componentes

```mermaid
flowchart TB
    subgraph PC["PC de la caja (Windows 11)"]
        direction TB
        L["Iniciar_CajaPOS.vbs<br/>lanzador + supervisor"]
        subgraph NAV["Edge / Chrome --app (perfil propio)"]
            R["React 19 + TypeScript<br/>PosContext: catálogo y carrito en memoria"]
            LS[("localStorage<br/>carrito · token · tema")]
            R <--> LS
        end
        subgraph PHP["PHP portable · php -S 127.0.0.1:8000 (un hilo)"]
            API["Laravel 13 API<br/>Controllers → Services"]
            WEB["routes/web.php → pos.html"]
        end
        BG["php artisan (procesos aparte)<br/>respaldo · reporte CSV del día · productos CSV"]
        DB[("SQLite<br/>database.sqlite<br/>WAL + synchronous=FULL")]
        BK[("Respaldos<br/>storage/app/backups (30)")]
        USB[("USB opcional")]
        CSV[("Reportes CSV")]
        IMP["Impresora térmica<br/>predeterminada de Windows"]
    end
    L -->|inicia y vigila| PHP
    L -->|abre| NAV
    L -->|al iniciar| BG
    R -->|HTTP JSON + Bearer| API
    NAV -->|carga la app| WEB
    API --> DB
    API -->|lanza| BG
    BG --> DB
    BG --> BK
    BG --> USB
    BG --> CSV
    R -->|iframe + window.print| IMP
```

## Cómo se ejecuta

1. El usuario hace doble clic en **CajaPOS** (Escritorio).
2. `Iniciar_CajaPOS.vbs` arranca PHP con un supervisor que lo reinicia si se cae, migra si hace falta,
   lanza el respaldo de inicio y abre Edge (o Chrome) en modo aplicación.
3. La interfaz React llama a la API Laravel en `/api`. La base es un archivo SQLite en el disco local.
4. Las tareas pesadas corren como procesos `php artisan` aparte, para no bloquear al servidor de un solo
   hilo.

En desarrollo, el mismo código corre con `php artisan serve` y Vite (`iniciar.sh`).
