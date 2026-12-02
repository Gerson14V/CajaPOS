<?php

use App\Models\TurnoCaja;
use App\Services\BackupService;
use App\Services\ReporteTurnoService;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;

// Lo lanzan el cierre de turno, el botón de Configuración y el lanzador de Windows
Artisan::command('cajapos:respaldo {motivo=manual}', function (BackupService $respaldos, string $motivo) {
    if (!preg_match('/^[a-z_]{1,20}$/', $motivo)) {
        $this->error('Motivo inválido: use solo letras minúsculas y guion bajo.');

        return 1;
    }

    $resultado = $respaldos->ejecutar($motivo);
    if (isset($resultado['error'])) {
        $this->error('No se pudo generar el respaldo: ' . $resultado['error']);

        return 1;
    }

    $this->info("Respaldo guardado en {$resultado['ruta_local']}" . ($resultado['copiado_usb'] ? ' y en la USB' : ''));

    return 0;
})->purpose('Copia completa de la base de datos (carpeta local + USB), conserva los últimos 30');

// Lo lanza el cierre de turno como proceso aparte
Artisan::command('cajapos:reporte-turno {turno}', function (ReporteTurnoService $reportes, string $turno) {
    $modelo = TurnoCaja::find($turno);
    if (!$modelo) {
        $this->error("No existe el turno {$turno}.");

        return 1;
    }

    try {
        $this->info('Reporte guardado en ' . $reportes->generarCsv($modelo));
    } catch (\Throwable $e) {
        Log::error("No se pudo generar el CSV del turno {$turno}: " . $e->getMessage());
        $this->error('No se pudo generar el reporte: ' . $e->getMessage());

        return 1;
    }

    return 0;
})->purpose('CSV del turno (ventas y movimientos de caja) en la carpeta de reportes');
