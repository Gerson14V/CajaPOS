<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

/**
 * Respaldos completos de la base SQLite (carpeta local y, si está conectada, la USB).
 * Se ejecutan con `php artisan cajapos:respaldo {motivo}`, nunca dentro de una petición.
 */
class BackupService
{
    private const MAX_RESPALDOS = 30;

    public function __construct(private ProcesoSegundoPlano $procesos) {}

    /** Inicia el comando de respaldo como proceso aparte y vuelve de inmediato. */
    public function lanzarEnSegundoPlano(string $motivo): void
    {
        $this->procesos->artisan('cajapos:respaldo', $motivo);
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
            Log::error("No se pudo generar el respaldo ({$motivo}): ".$e->getMessage());
            $resultado = ['error' => $e->getMessage()];
        }

        $resultado += ['motivo' => $motivo, 'fecha' => now()->toDateTimeString()];
        ConfiguracionSistema::updateOrCreate(
            ['clave' => 'ultimo_respaldo'],
            ['valor' => json_encode($resultado, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]
        );
        if ($motivo === 'diario' && ! isset($resultado['error'])) {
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

        $rutaLocalDir = trim($config['ruta_respaldo_local'] ?? '');
        if ($rutaLocalDir === '' || (PHP_OS_FAMILY === 'Windows' && str_starts_with($rutaLocalDir, '/'))) {
            $rutaLocalDir = storage_path('app/backups');
        }
        if (! File::exists($rutaLocalDir)) {
            File::makeDirectory($rutaLocalDir, 0755, true);
        }

        // VACUUM INTO falla si el archivo existe: dos respaldos en el mismo segundo llevan -2, -3...
        $base = 'cajapos_'.now()->format('Y-m-d_H-i-s')."_{$motivo}";
        $nombreArchivo = "{$base}.sqlite";
        for ($n = 2; File::exists($rutaLocalDir.DIRECTORY_SEPARATOR.$nombreArchivo); $n++) {
            $nombreArchivo = "{$base}-{$n}.sqlite";
        }
        $rutaArchivoLocal = rtrim($rutaLocalDir, '/\\').DIRECTORY_SEPARATOR.$nombreArchivo;

        // VACUUM INTO crea una copia íntegra y compactada de SQLite incluso en modo WAL activo
        $rutaEscapada = str_replace("'", "''", $rutaArchivoLocal);
        DB::statement("VACUUM INTO '{$rutaEscapada}';");

        $this->rotarRespaldosAntiguos($rutaLocalDir);

        $copiadoUsb = false;
        $rutaUsbDir = trim($config['ruta_respaldo_usb'] ?? '');

        if ($rutaUsbDir !== '') {
            $temporalUsb = null;
            try {
                if (! File::isDirectory($rutaUsbDir) && $this->unidadUsbDisponible($rutaUsbDir)) {
                    File::makeDirectory($rutaUsbDir, 0755, true);
                }

                if (File::isDirectory($rutaUsbDir) && File::isWritable($rutaUsbDir)) {
                    $destinoUsb = rtrim($rutaUsbDir, '/\\').DIRECTORY_SEPARATOR.$nombreArchivo;
                    $temporalUsb = $destinoUsb.'.tmp';
                    File::copy($rutaArchivoLocal, $temporalUsb);
                    File::move($temporalUsb, $destinoUsb);
                    $this->rotarRespaldosAntiguos($rutaUsbDir);
                    $copiadoUsb = true;
                } else {
                    Log::warning("USB de respaldos no disponible o sin permiso de escritura ({$rutaUsbDir}).");
                }
            } catch (\Throwable $e) {
                if ($temporalUsb !== null && File::exists($temporalUsb)) {
                    @unlink($temporalUsb);
                }
                Log::warning("No se pudo copiar respaldo a USB ({$rutaUsbDir}): ".$e->getMessage());
            }
        }

        return [
            'archivo' => $nombreArchivo,
            'ruta_local' => $rutaArchivoLocal,
            'copiado_usb' => $copiadoUsb,
        ];
    }

    /**
     * Comprueba si la unidad/carpeta padre de la USB está montada y escribible,
     * para poder crear la subcarpeta configurada (ej. E:\Respaldos_CajaPOS) sin
     * crear falsos directorios cuando la llave USB no está conectada.
     */
    private function unidadUsbDisponible(string $rutaUsbDir): bool
    {
        if (preg_match('/^[A-Za-z]:[\\\\\/]/', $rutaUsbDir)) {
            $raizUnidad = substr($rutaUsbDir, 0, 2).DIRECTORY_SEPARATOR;

            return File::isDirectory($raizUnidad) && File::isWritable($raizUnidad);
        }

        $padre = dirname(rtrim($rutaUsbDir, '/\\'));

        return $padre !== '' && $padre !== $rutaUsbDir && File::isDirectory($padre) && File::isWritable($padre);
    }

    private function rotarRespaldosAntiguos(string $directorio): void
    {
        try {
            // Sin glob(): trataría los [ ] de la ruta como patrón y no encontraría nada
            $archivos = array_map(fn ($f) => $f->getPathname(), array_filter(
                File::files($directorio),
                fn ($f) => preg_match('/^cajapos_.*\.sqlite$/', $f->getFilename())
            ));
            if (! $archivos || count($archivos) <= self::MAX_RESPALDOS) {
                return;
            }

            // Por fecha de modificación: también ordena respaldos con nombres de versiones anteriores
            usort($archivos, fn ($a, $b) => filemtime($b) <=> filemtime($a));
            foreach (array_slice($archivos, self::MAX_RESPALDOS) as $viejo) {
                @unlink($viejo);
            }
        } catch (\Throwable $e) {
            Log::warning('Error al rotar respaldos antiguos: '.$e->getMessage());
        }
    }
}
