<?php

use App\Services\BackupService;
use App\Services\ExcelDiarioService;
use App\Services\ProductosCsvService;
use Illuminate\Support\Facades\Artisan;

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

// Lo lanzan el cierre de turno y el botón de Configuración: regenera el Excel diario completo
Artisan::command('cajapos:excel-diario', function (ExcelDiarioService $excel) {
    try {
        $resultado = $excel->generar();
    } catch (Throwable $e) {
        $resultado = $excel->registrarError($e);
    }
    if ($resultado['estado'] === 'error' || $resultado['estado'] === 'pendiente') {
        $this->error($resultado['mensaje']);

        return 1;
    }
    $this->info('Excel diario guardado en '.$resultado['ruta']);

    return 0;
})->purpose('Excel diario (Ventas_Diarias_CajaPOS.xlsx): una fila por día con ventas y arqueo, en la carpeta configurada');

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
