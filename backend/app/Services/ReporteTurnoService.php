<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use App\Models\TurnoCaja;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

/**
 * Reporte CSV del día: un solo archivo (reporte_AAAA-MM-DD.csv) con todos los turnos
 * cerrados que se abrieron ese día; una fila por venta y por movimiento de caja.
 * Lo regenera completo `php artisan cajapos:reporte-turno {turno}` al cerrar cada turno.
 */
class ReporteTurnoService
{
    public const ENCABEZADOS = [
        'turno', 'tipo', 'numero', 'fecha', 'hora', 'usuario', 'cliente', 'concepto', 'estado',
        'total', 'efectivo', 'tarjeta', 'sinpe', 'credito',
    ];

    public function __construct(private CsvService $csv) {}

    public function carpeta(): string
    {
        $ruta = trim((string) ConfiguracionSistema::where('clave', 'ruta_reportes_csv')->value('valor'));
        if ($ruta === '' || (PHP_OS_FAMILY === 'Windows' && str_starts_with($ruta, '/'))) {
            return storage_path('app/reportes');
        }

        return rtrim($ruta, '/\\');
    }

    /** El turno pertenece al día en que se abrió, aunque se cierre después de medianoche. */
    public function generarCsv(TurnoCaja $turno): string
    {
        return $this->generarCsvDia($turno->fecha_apertura->toDateString());
    }

    /**
     * Regenera el archivo del día desde la base de datos (nunca agrega filas al final:
     * así no hay duplicados ni archivos a medias). Devuelve la ruta donde quedaron los datos.
     */
    public function generarCsvDia(string $fecha): string
    {
        $turnos = TurnoCaja::where('estado', 'cerrado')
            ->whereBetween('fecha_apertura', ["{$fecha} 00:00:00", "{$fecha} 23:59:59"])
            ->orderBy('fecha_apertura')->orderBy('id')
            ->get();
        $texto = $this->csv->aTexto(self::ENCABEZADOS, $this->filas($turnos));

        $carpeta = $this->carpeta();
        try {
            File::ensureDirectoryExists($carpeta);
        } catch (\Throwable $e) {
            // Carpeta configurada no disponible (p. ej. una USB desconectada): el reporte no se pierde
            Log::error("No se pudo usar la carpeta de reportes {$carpeta}: {$e->getMessage()}. Se guarda en la de CajaPOS.");
            $carpeta = storage_path('app/reportes');
            File::ensureDirectoryExists($carpeta);
        }

        // Se escribe al lado y luego se reemplaza: un corte de luz nunca deja el reporte a medias
        $ruta = $carpeta.DIRECTORY_SEPARATOR."reporte_{$fecha}.csv";
        $pendiente = $carpeta.DIRECTORY_SEPARATOR."reporte_{$fecha}_pendiente.csv";
        File::put($pendiente, $texto);
        if (! @rename($pendiente, $ruta)) {
            Log::error("No se pudo reemplazar {$ruta} (¿está abierto en Excel?). Los datos del día quedaron en {$pendiente}; el próximo cierre de turno lo vuelve a intentar.");

            return $pendiente;
        }
        Log::info("Reporte CSV del día {$fecha}: {$ruta}");

        return $ruta;
    }

    /** @param  Collection<int, TurnoCaja>  $turnos */
    private function filas(Collection $turnos): \Generator
    {
        foreach ($turnos as $turno) {
            $numeroTurno = $turno->numero_dia ?? $turno->id;
            // Los tickets en espera no son ventas (tampoco los que se descartaron al cerrar)
            $ventas = $turno->ventas()
                ->where('estado', '!=', 'en_espera')
                ->tap(fn ($q) => TurnoCajaService::sinEsperasDescartadas($q))
                ->with(['usuario:id,nombre', 'cliente:id,nombre', 'pagos:id,venta_id,metodo_pago,monto'])
                ->orderBy('created_at')->orderBy('id')
                ->get();

            foreach ($ventas as $venta) {
                $pagos = $venta->pagos->groupBy('metodo_pago')->map(fn ($p) => (float) $p->sum('monto'));
                yield [
                    $numeroTurno,
                    'venta',
                    $venta->numero_dia ?? $venta->numero_ticket,
                    $venta->created_at->format('Y-m-d'),
                    $venta->created_at->format('H:i:s'),
                    $venta->usuario?->nombre ?? '',
                    $venta->cliente?->nombre ?? '',
                    $venta->estado === 'anulada' ? (string) $venta->motivo_anulacion : '',
                    $venta->estado,
                    (float) $venta->total,
                    $pagos['efectivo'] ?? 0.0,
                    $pagos['tarjeta'] ?? 0.0,
                    $pagos['sinpe'] ?? 0.0,
                    $pagos['credito'] ?? 0.0,
                ];
            }

            $movimientos = $turno->movimientosCaja()->with(['usuario:id,nombre', 'cliente:id,nombre'])->orderBy('created_at')->orderBy('id')->get();
            foreach ($movimientos as $mov) {
                $monto = (float) $mov->monto;
                yield [
                    $numeroTurno,
                    $mov->tipo,
                    $mov->id,
                    $mov->created_at->format('Y-m-d'),
                    $mov->created_at->format('H:i:s'),
                    $mov->usuario?->nombre ?? '',
                    $mov->cliente?->nombre ?? '',
                    $mov->concepto,
                    '',
                    $monto,
                    $mov->metodo_pago === 'efectivo' ? $monto : 0.0,
                    $mov->metodo_pago === 'tarjeta' ? $monto : 0.0,
                    $mov->metodo_pago === 'sinpe' ? $monto : 0.0,
                    0.0,
                ];
            }
        }
    }
}
