<?php

use App\Services\BackupService;
use Illuminate\Support\Facades\Artisan;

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
