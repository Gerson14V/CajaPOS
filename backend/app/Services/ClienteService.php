<?php

namespace App\Services;

use App\Models\Cliente;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class ClienteService
{
    /**
     * Clientes activos con su último movimiento de cuenta (fiado, abono o préstamo),
     * para mostrarlo en la lista sin abrir el estado de cuenta de cada uno.
     */
    public function listarConUltimoMovimiento(bool $soloConDeuda): Collection
    {
        // Sin modelos Eloquent: la caja carga a todos los clientes y armar cada modelo era lo más lento
        $clientes = DB::table('clientes')
            ->select(['id', 'nombre', 'telefono', 'notas', 'saldo_deudor', 'activo'])
            ->where('activo', true)
            ->when($soloConDeuda, fn ($q) => $q->where('saldo_deudor', '>', 0))
            ->orderBy('nombre')
            ->get();

        // Una fila por cliente: la más reciente de cada origen (ROW_NUMBER, SQLite >= 3.25)
        $fiados = DB::query()->fromSub(
            DB::table('pagos_venta')
                ->join('ventas', 'pagos_venta.venta_id', '=', 'ventas.id')
                ->where('pagos_venta.metodo_pago', 'credito')
                ->where('ventas.estado', 'completada')
                ->whereNotNull('ventas.cliente_id')
                ->selectRaw("ventas.cliente_id, ventas.created_at as fecha, pagos_venta.monto, 'fiado' as tipo,
                    ROW_NUMBER() OVER (PARTITION BY ventas.cliente_id ORDER BY ventas.created_at DESC, ventas.id DESC) as n"),
            'f'
        )->where('n', 1)->get()->keyBy('cliente_id');

        $movimientos = DB::query()->fromSub(
            DB::table('movimientos_caja')
                ->whereNotNull('cliente_id')
                ->whereIn('tipo', ['abono_cliente', 'prestamo_cliente'])
                ->selectRaw("cliente_id, created_at as fecha, monto, CASE tipo WHEN 'abono_cliente' THEN 'abono' ELSE 'prestamo' END as tipo,
                    ROW_NUMBER() OVER (PARTITION BY cliente_id ORDER BY created_at DESC, id DESC) as n"),
            'm'
        )->where('n', 1)->get()->keyBy('cliente_id');

        return $clientes->map(function ($cliente) use ($fiados, $movimientos) {
            $candidatos = array_filter([$fiados->get($cliente->id), $movimientos->get($cliente->id)]);
            usort($candidatos, fn ($a, $b) => strcmp($b->fecha, $a->fecha));
            $ultimo = $candidatos[0] ?? null;

            return [
                'id' => (int) $cliente->id,
                'nombre' => $cliente->nombre,
                'telefono' => $cliente->telefono,
                'notas' => $cliente->notas,
                'saldo_deudor' => (float) $cliente->saldo_deudor,
                'activo' => (bool) $cliente->activo,
                'ultimo_movimiento' => $ultimo ? [
                    'tipo' => $ultimo->tipo,
                    'monto' => (float) $ultimo->monto,
                    'fecha' => $ultimo->fecha,
                ] : null,
            ];
        });
    }

    /**
     * Saldo real del libro (fiados + préstamos - abonos), opcionalmente excluyendo
     * una venta a punto de anularse para comprobar si quedaría por debajo de cero.
     */
    public function saldoLibro(int $clienteId, ?int $excluirVentaId = null): float
    {
        $totalFiado = (float) DB::table('pagos_venta')
            ->join('ventas', 'pagos_venta.venta_id', '=', 'ventas.id')
            ->where('ventas.cliente_id', $clienteId)
            ->where('ventas.estado', 'completada')
            ->where('pagos_venta.metodo_pago', 'credito')
            ->when($excluirVentaId !== null, fn ($q) => $q->where('ventas.id', '!=', $excluirVentaId))
            ->sum('pagos_venta.monto');

        $totalPrestamos = (float) DB::table('movimientos_caja')
            ->where('cliente_id', $clienteId)
            ->where('tipo', 'prestamo_cliente')
            ->sum('monto');

        $totalAbonos = (float) DB::table('movimientos_caja')
            ->where('cliente_id', $clienteId)
            ->where('tipo', 'abono_cliente')
            ->sum('monto');

        return round($totalFiado + $totalPrestamos - $totalAbonos, 2);
    }

    /**
     * Reconstruye el saldo desde el libro (fiados + préstamos - abonos). Es la única forma
     * de cambiar saldo_deudor: así ventas, anulaciones, abonos y préstamos nunca discrepan.
     */
    public function recalcularSaldo(int $clienteId): void
    {
        $cliente = Cliente::lockForUpdate()->find($clienteId);
        if (! $cliente) {
            return;
        }

        $saldoReal = max(0, $this->saldoLibro($clienteId));
        $cliente->update(['saldo_deudor' => $saldoReal]);
    }
}
