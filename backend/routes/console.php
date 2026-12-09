<?php

use App\Models\TurnoCaja;
use App\Services\BackupService;
use App\Services\ProductosCsvService;
use App\Services\ReporteTurnoService;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;

// Lo lanzan el cierre de turno, el botón de Configuración y el lanzador de Windows
Artisan::command('cajapos:respaldo {motivo=manual}', function (BackupService $respaldos, string $motivo) {
    if (! preg_match('/^[a-z_]{1,20}$/', $motivo)) {
        $this->error('Motivo inválido: use solo letras minúsculas y guion bajo.');

        return 1;
    }

    $resultado = $respaldos->ejecutar($motivo);
    if (isset($resultado['error'])) {
        $this->error('No se pudo generar el respaldo: '.$resultado['error']);

        return 1;
    }

    $this->info("Respaldo guardado en {$resultado['ruta_local']}".($resultado['copiado_usb'] ? ' y en la USB' : ''));

    return 0;
})->purpose('Copia completa de la base de datos (carpeta local + USB), conserva los últimos 30');

// Lo lanza el cierre de turno como proceso aparte: regenera el reporte del día en que abrió ese turno
Artisan::command('cajapos:reporte-turno {turno}', function (ReporteTurnoService $reportes, string $turno) {
    $modelo = TurnoCaja::find($turno);
    if (! $modelo) {
        $this->error("No existe el turno {$turno}.");

        return 1;
    }

    try {
        $this->info('Reporte guardado en '.$reportes->generarCsv($modelo));
    } catch (Throwable $e) {
        Log::error("No se pudo generar el reporte CSV del día del turno {$turno}: ".$e->getMessage());
        $this->error('No se pudo generar el reporte: '.$e->getMessage());

        return 1;
    }

    return 0;
})->purpose('Reporte CSV del día del turno (todos sus turnos: ventas y movimientos de caja) en la carpeta de reportes');

// Lo lanza Configuración > Productos CSV como proceso aparte
Artisan::command('cajapos:productos-csv {accion} {usuario?}', function (ProductosCsvService $productosCsv, string $accion, ?string $usuario = null) {
    if (! in_array($accion, ['exportar', 'analizar', 'aplicar'], true)) {
        $this->error('Acción inválida: use exportar, analizar o aplicar.');

        return 1;
    }

    $tarea = $productosCsv->ejecutar($accion, $usuario ? (int) $usuario : null);
    if ($tarea['estado'] === 'error') {
        $this->error($tarea['error']);

        return 1;
    }
    $this->info("Tarea {$accion} terminada.");

    return 0;
})->purpose('Exportar, analizar o aplicar la importación del catálogo de productos en CSV');
