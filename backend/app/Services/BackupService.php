<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

/**
 * Respaldos completos de la base SQLite (carpeta local y, si está conectada, la USB).
 * Se ejecutan con `php artisan cajapos:respaldo {motivo}`: el servidor (`php -S`)
 * atiende una petición a la vez, así que nunca se respalda dentro de una petición.
 */
class BackupService
{
    private const MAX_RESPALDOS = 30;

    /** Inicia el comando de respaldo como proceso aparte y vuelve de inmediato. */
    public function lanzarEnSegundoPlano(string $motivo): void
    {
        $partes = [escapeshellarg(PHP_BINARY)];
        // El proceso hijo usa el mismo php.ini que el servidor (extensiones como pdo_sqlite)
        if ($ini = php_ini_loaded_file()) {
            $partes[] = '-c ' . escapeshellarg($ini);
        }
        array_push($partes, escapeshellarg(base_path('artisan')), 'cajapos:respaldo', escapeshellarg($motivo));
        $comando = implode(' ', $partes);

        if (PHP_OS_FAMILY === 'Windows') {
            pclose(popen('start "" /B ' . $comando . ' > NUL 2>&1', 'r'));
        } else {
            exec($comando . ' > /dev/null 2>&1 &');
        }
    }

    /**
     * Genera el respaldo y deja registrado el resultado en `ultimo_respaldo`
     * (Configuración lo muestra), también cuando falla.
     */
    public function ejecutar(string $motivo): array
    {
        try {
            $resultado = $this->generarRespaldo($motivo);
        } catch (\Throwable $e) {
            Log::error("No se pudo generar el respaldo ({$motivo}): " . $e->getMessage());
            $resultado = ['error' => $e->getMessage()];
        }

        $resultado += ['motivo' => $motivo, 'fecha' => now()->toDateTimeString()];
        ConfiguracionSistema::updateOrCreate(
            ['clave' => 'ultimo_respaldo'],
            ['valor' => json_encode($resultado, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]
        );
        if ($motivo === 'diario' && !isset($resultado['error'])) {
            ConfiguracionSistema::updateOrCreate(['clave' => 'ultimo_respaldo_diario'], ['valor' => now()->toDateString()]);
        }

        return $resultado;
    }

    /**
     * Respaldo automático una vez al día (al iniciar sesión): protege los datos
     * aunque un turno quede abierto varios días sin cerrarse.
     */
    public function respaldoDiarioPendiente(): bool
    {
        return ConfiguracionSistema::where('clave', 'ultimo_respaldo_diario')->value('valor') !== now()->toDateString();
    }

    public function generarRespaldo(string $motivo = 'manual'): array
    {
        $config = ConfiguracionSistema::pluck('valor', 'clave');
        $nombreArchivo = 'cajapos_' . now()->format('Y-m-d_H-i-s') . "_{$motivo}.sqlite";

        $rutaLocalDir = trim($config['ruta_respaldo_local'] ?? '');
        if ($rutaLocalDir === '' || (PHP_OS_FAMILY === 'Windows' && str_starts_with($rutaLocalDir, '/'))) {
            $rutaLocalDir = storage_path('app/backups');
        }
        if (!File::exists($rutaLocalDir)) {
            File::makeDirectory($rutaLocalDir, 0755, true);
        }

        $rutaArchivoLocal = rtrim($rutaLocalDir, '/\\') . DIRECTORY_SEPARATOR . $nombreArchivo;

        // VACUUM INTO crea una copia íntegra y compactada de SQLite incluso en modo WAL activo
        $rutaEscapada = str_replace("'", "''", $rutaArchivoLocal);
        DB::statement("VACUUM INTO '{$rutaEscapada}';");

        $this->rotarRespaldosAntiguos($rutaLocalDir);

        $copiadoUsb = false;
        $rutaUsbDir = trim($config['ruta_respaldo_usb'] ?? '');

        if ($rutaUsbDir !== '') {
            try {
                if (File::isDirectory($rutaUsbDir) && File::isWritable($rutaUsbDir)) {
                    File::copy($rutaArchivoLocal, rtrim($rutaUsbDir, '/\\') . DIRECTORY_SEPARATOR . $nombreArchivo);
                    $this->rotarRespaldosAntiguos($rutaUsbDir);
                    $copiadoUsb = true;
                }
            } catch (\Throwable $e) {
                Log::warning("No se pudo copiar respaldo a USB ({$rutaUsbDir}): " . $e->getMessage());
            }
        }

        return [
            'archivo' => $nombreArchivo,
            'ruta_local' => $rutaArchivoLocal,
            'copiado_usb' => $copiadoUsb,
        ];
    }

    private function rotarRespaldosAntiguos(string $directorio): void
    {
        try {
            $archivos = glob(rtrim($directorio, '/\\') . DIRECTORY_SEPARATOR . 'cajapos_*.sqlite');
            if (!$archivos || count($archivos) <= self::MAX_RESPALDOS) {
                return;
            }

            // Por fecha de modificación: también ordena respaldos con nombres de versiones anteriores
            usort($archivos, fn ($a, $b) => filemtime($b) <=> filemtime($a));
            foreach (array_slice($archivos, self::MAX_RESPALDOS) as $viejo) {
                @unlink($viejo);
            }
        } catch (\Throwable $e) {
            Log::warning('Error al rotar respaldos antiguos: ' . $e->getMessage());
        }
    }
}
