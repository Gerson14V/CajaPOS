<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use App\Models\TurnoCaja;
use Illuminate\Support\Facades\Log;

/**
 * CSV del turno: una fila por venta y por movimiento de caja, para abrir en una
 * hoja de cálculo. Lo genera `php artisan cajapos:reporte-turno {turno}` al cerrar.
 */
class ReporteTurnoService
{
    public const ENCABEZADOS = [
        'tipo', 'numero', 'fecha', 'hora', 'usuario', 'cliente', 'concepto', 'estado',
        'total', 'efectivo', 'tarjeta', 'sinpe', 'credito',
    ];

    public function __construct(private CsvService $csv)
    {
    }

    public function carpeta(): string
    {
        $ruta = trim((string) ConfiguracionSistema::where('clave', 'ruta_reportes_csv')->value('valor'));
        if ($ruta === '' || (PHP_OS_FAMILY === 'Windows' && str_starts_with($ruta, '/'))) {
            return storage_path('app/reportes');
        }

        return rtrim($ruta, '/\\');
    }

    public function generarCsv(TurnoCaja $turno): string
    {
        $ruta = $this->carpeta() . DIRECTORY_SEPARATOR
            . 'turno_' . $turno->fecha_apertura->format('Y-m-d') . '_' . ($turno->numero_dia ?? $turno->id) . '.csv';

        $this->csv->escribir($ruta, self::ENCABEZADOS, $this->filas($turno));
        Log::info("Reporte CSV del turno {$turno->id}: {$ruta}");

        return $ruta;
    }

    private function filas(TurnoCaja $turno): \Generator
    {
        $ventas = $turno->ventas()
            ->where('estado', '!=', 'en_espera')
            ->with(['usuario:id,nombre', 'cliente:id,nombre', 'pagos:id,venta_id,metodo_pago,monto'])
            ->orderBy('created_at')->orderBy('id')
            ->get();

        foreach ($ventas as $venta) {
            $pagos = $venta->pagos->groupBy('metodo_pago')->map(fn ($p) => (float) $p->sum('monto'));
            yield [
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
