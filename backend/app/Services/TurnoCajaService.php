<?php

namespace App\Services;

use App\Models\Cliente;
use App\Models\MovimientoCaja;
use App\Models\TurnoCaja;
use App\Models\Venta;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class TurnoCajaService
{
    /** Tickets en espera que nunca se cobraron: se cierran como anulados, pero no son anulaciones de ventas. */
    public const MOTIVO_ESPERA_DESCARTADA = 'Ticket en espera descartado automáticamente al cerrar turno';

    public static function sinEsperasDescartadas($consulta): void
    {
        $consulta->where(fn ($q) => $q->whereNull('motivo_anulacion')->orWhere('motivo_anulacion', '!=', self::MOTIVO_ESPERA_DESCARTADA));
    }

    public function __construct(private ClienteService $clientes) {}

    public function abrirTurno(int $usuarioId, float $montoInicial): TurnoCaja
    {
        if (app(AsistenteService::class)->pendiente()) {
            throw ValidationException::withMessages([
                'turno' => 'Falta completar la configuración inicial. El administrador debe ingresar para hacerla.',
            ]);
        }

        return DB::transaction(function () use ($usuarioId, $montoInicial) {
            $abierto = TurnoCaja::where('estado', 'abierto')->lockForUpdate()->first();
            if ($abierto) {
                throw ValidationException::withMessages([
                    'turno' => 'Ya existe un turno abierto actualmente.',
                ]);
            }

            // Número visible del turno: 1, 2... reinicia cada día (el id sigue siendo el interno)
            $numeroDia = (int) TurnoCaja::whereBetween('fecha_apertura', [now()->startOfDay(), now()->endOfDay()])
                ->max('numero_dia') + 1;

            // Alerta de arqueo entre turnos: lo que pone el cajero entrante contra lo que dejó el anterior
            $dejadoAnterior = $this->efectivoDejadoPorUltimoTurno();

            return TurnoCaja::create([
                'usuario_id' => $usuarioId,
                'numero_dia' => $numeroDia,
                'fecha_apertura' => now(),
                'estado' => 'abierto',
                'monto_inicial' => $montoInicial,
                'diferencia_apertura' => $dejadoAnterior === null ? null : round($montoInicial - $dejadoAnterior, 2),
            ]);
        });
    }

    /**
     * Efectivo que dejó en la gaveta el último turno cerrado (una sola caja por negocio), o null
     * si nunca se cerró uno. En turnos anteriores a "dejar en caja" se toma todo lo contado.
     */
    public function efectivoDejadoPorUltimoTurno(): ?float
    {
        $ultimo = TurnoCaja::where('estado', 'cerrado')->orderByDesc('fecha_cierre')->orderByDesc('id')
            ->first(['efectivo_dejado_caja', 'total_efectivo_contado']);

        return $ultimo ? (float) ($ultimo->efectivo_dejado_caja ?? $ultimo->total_efectivo_contado) : null;
    }

    // Efectivo que debería haber en gaveta para el turno (ahora, o en un momento dado con $hasta)
    public function calcularEfectivoDisponible(TurnoCaja $turno, ?Carbon $hasta = null): float
    {
        $ventasEfectivo = (float) DB::table('pagos_venta')
            ->join('ventas', 'pagos_venta.venta_id', '=', 'ventas.id')
            ->where('ventas.turno_id', $turno->id)
            ->where('ventas.estado', 'completada')
            ->where('pagos_venta.metodo_pago', 'efectivo')
            ->when($hasta, fn ($q) => $q->where('ventas.created_at', '<', $hasta))
            ->sum('pagos_venta.monto');

        $movPorTipo = DB::table('movimientos_caja')
            ->where('turno_id', $turno->id)
            ->where('metodo_pago', 'efectivo')
            ->when($hasta, fn ($q) => $q->where('created_at', '<', $hasta))
            ->selectRaw('tipo, COALESCE(SUM(monto), 0) as total')
            ->groupBy('tipo')
            ->pluck('total', 'tipo');

        $entradas = (float) ($movPorTipo['entrada'] ?? 0);
        $abonos = (float) ($movPorTipo['abono_cliente'] ?? 0);
        $salidas = (float) ($movPorTipo['salida'] ?? 0);
        $prestamos = (float) ($movPorTipo['prestamo_cliente'] ?? 0);

        return round((float) $turno->monto_inicial + $ventasEfectivo + $entradas + $abonos - $salidas - $prestamos, 2);
    }

    public function registrarMovimientoCaja(array $datos): MovimientoCaja
    {
        $idempotencyKey = ! empty($datos['idempotency_key']) ? trim((string) $datos['idempotency_key']) : null;

        // Reintento de una petición que ya se guardó: devolver el mismo movimiento sin duplicarlo
        if ($idempotencyKey !== null) {
            $existente = MovimientoCaja::where('idempotency_key', $idempotencyKey)->first();
            if ($existente) {
                return $existente->load(['cliente', 'usuario:id,nombre']);
            }
        }

        return DB::transaction(function () use ($datos, $idempotencyKey) {
            if ($idempotencyKey !== null) {
                $existente = MovimientoCaja::where('idempotency_key', $idempotencyKey)->first();
                if ($existente) {
                    return $existente->load(['cliente', 'usuario:id,nombre']);
                }
            }

            $turno = TurnoCaja::lockForUpdate()->findOrFail($datos['turno_id']);

            if ($turno->estado !== 'abierto') {
                throw ValidationException::withMessages([
                    'turno' => 'No se pueden registrar movimientos porque el turno de caja está cerrado.',
                ]);
            }

            $monto = round((float) $datos['monto'], 2);
            $metodoPago = $datos['metodo_pago'] ?? 'efectivo';

            if (in_array($datos['tipo'], ['prestamo_cliente', 'salida'], true) && $metodoPago === 'efectivo') {
                $efectivoEnCaja = $this->calcularEfectivoDisponible($turno);
                if ($monto > $efectivoEnCaja) {
                    throw ValidationException::withMessages([
                        'monto' => 'Fondos insuficientes en caja. Efectivo disponible actual: ₡'.number_format($efectivoEnCaja, 2).' (Intentó retirar: ₡'.number_format($monto, 2).').',
                    ]);
                }
            }

            if (in_array($datos['tipo'], ['prestamo_cliente', 'abono_cliente'], true) && empty($datos['cliente_id'])) {
                throw ValidationException::withMessages([
                    'cliente_id' => 'Debe seleccionar un cliente para registrar un préstamo o abono.',
                ]);
            }

            if (! empty($datos['cliente_id'])) {
                $cliente = Cliente::lockForUpdate()->findOrFail($datos['cliente_id']);
                $deudaActual = round((float) $cliente->saldo_deudor, 2);

                if ($datos['tipo'] === 'abono_cliente') {
                    if ($deudaActual <= 0) {
                        throw ValidationException::withMessages([
                            'monto' => "El cliente {$cliente->nombre} no tiene deuda pendiente por cobrar (Saldo: ₡0).",
                        ]);
                    }
                    if ($monto > $deudaActual) {
                        throw ValidationException::withMessages([
                            'monto' => "No se puede abonar más de lo que debe. Deuda actual de {$cliente->nombre}: ₡".number_format($deudaActual, 2).'.',
                        ]);
                    }
                } elseif ($datos['tipo'] === 'prestamo_cliente') {
                    if (! $cliente->activo) {
                        throw ValidationException::withMessages([
                            'cliente_id' => "El cliente {$cliente->nombre} fue desactivado y no puede recibir préstamos.",
                        ]);
                    }
                }
            }

            $movimiento = MovimientoCaja::create([
                'turno_id' => $turno->id,
                'usuario_id' => $datos['usuario_id'],
                'cliente_id' => $datos['cliente_id'] ?? null,
                'tipo' => $datos['tipo'],
                'metodo_pago' => $metodoPago,
                'monto' => $monto,
                'concepto' => $datos['concepto'],
                'idempotency_key' => $idempotencyKey,
            ]);

            if (! empty($datos['cliente_id'])) {
                $this->clientes->recalcularSaldo((int) $datos['cliente_id']);
            }

            return $movimiento->load(['cliente', 'usuario:id,nombre']);
        });
    }

    public function obtenerResumenTurno(TurnoCaja $turno): array
    {
        $bloques = $this->construirBloquesResumen(['turnos' => [$turno->id]], (float) $turno->monto_inicial);

        return array_merge([
            'es_corte_dia' => false,
            'sin_datos' => false,
            'turno' => $turno->load('usuario:id,nombre'),
        ], $bloques);
    }

    // Días con ventas o turnos (por fecha real de venta), con su cantidad de tickets
    public function obtenerFechasConTurnos(): array
    {
        // Últimos ~4 meses: la lista se mantiene rápida aunque la base crezca
        $desde = now()->subDays(120)->startOfDay();

        $ticketsPorDia = DB::table('ventas')
            ->where('estado', 'completada')
            ->where('created_at', '>=', $desde)
            ->selectRaw('substr(created_at, 1, 10) as fecha, COUNT(*) as tickets')
            ->groupBy('fecha')
            ->pluck('tickets', 'fecha');

        $diasConTurno = TurnoCaja::where('fecha_apertura', '>=', $desde)
            ->selectRaw('substr(fecha_apertura, 1, 10) as fecha')->distinct()->pluck('fecha');
        $abierto = TurnoCaja::where('estado', 'abierto')->latest('fecha_apertura')->first();
        $hoy = now()->toDateString();

        return $ticketsPorDia->keys()->merge($diasConTurno)->unique()->sortDesc()->take(90)
            ->map(function (string $fecha) use ($ticketsPorDia, $abierto, $hoy) {
                $dentroDelTurnoAbierto = $abierto && $fecha >= $abierto->fecha_apertura->toDateString();

                return [
                    'fecha' => $fecha,
                    'cantidad_tickets' => (int) ($ticketsPorDia[$fecha] ?? 0),
                    'estado' => ! $dentroDelTurnoAbierto ? 'cerrado' : ($fecha === $hoy ? 'abierto' : 'sin_cierre'),
                ];
            })->values()->all();
    }

    /**
     * Corte del Día: ventas y movimientos con fecha de ese día (aunque el turno
     * se haya abierto un día anterior), más los turnos que estuvieron abiertos.
     */
    public function obtenerResumenDia(string $fecha): array
    {
        $desde = Carbon::parse($fecha)->startOfDay();
        $hasta = $desde->copy()->endOfDay();

        $turnos = TurnoCaja::with('usuario:id,nombre')
            ->where('fecha_apertura', '<=', $hasta)
            ->where(fn ($q) => $q->whereNull('fecha_cierre')->orWhere('fecha_cierre', '>=', $desde))
            ->orderBy('fecha_apertura')
            ->get();

        $hayVentas = DB::table('ventas')->whereBetween('created_at', [$desde, $hasta])->exists();

        if ($desde->isFuture() || ($turnos->isEmpty() && ! $hayVentas)) {
            return [
                'es_corte_dia' => true,
                'sin_datos' => true,
                'fecha' => $fecha,
                'cantidad_turnos' => 0,
                'cajeros' => [],
            ];
        }

        // Efectivo en gaveta al comenzar el día: solo el del primer turno (su apertura, o lo que
        // traía a medianoche si venía del día anterior). La apertura de los turnos siguientes es
        // el mismo efectivo que dejó el anterior: sumarla lo contaría dos veces.
        $primero = $turnos->first();
        $efectivoInicial = match (true) {
            $primero === null => 0.0,
            $primero->fecha_apertura->lt($desde) => $this->calcularEfectivoDisponible($primero, $desde),
            default => (float) $primero->monto_inicial,
        };

        $bloques = $this->construirBloquesResumen(['desde' => $desde, 'hasta' => $hasta], $efectivoInicial);

        // Si un cajero abre con un monto distinto a lo que dejó el anterior, la gaveta cambia entre
        // turnos: se suma aparte al esperado (no es venta ni faltante/sobrante de ningún turno).
        // La del primer turno ya va dentro del efectivo al iniciar el día.
        $diferenciasApertura = round((float) $turnos->skip(1)->sum(fn (TurnoCaja $t) => (float) $t->diferencia_apertura), 2);
        $bloques['gaveta_efectivo']['diferencias_apertura'] = $diferenciasApertura;
        $bloques['gaveta_efectivo']['efectivo_esperado'] = round($bloques['gaveta_efectivo']['efectivo_esperado'] + $diferenciasApertura, 2);

        $siguenAbiertos = $turnos->filter(fn (TurnoCaja $t) => $t->estado === 'abierto' || $t->fecha_cierre?->gt($hasta));
        $cerradosEseDia = $turnos->filter(fn (TurnoCaja $t) => $t->estado === 'cerrado' && $t->fecha_cierre?->between($desde, $hasta));
        $cajeros = $turnos->pluck('usuario.nombre')->filter()->unique()->values()->all();

        // Dato informativo: lo que se llevó a la caja fuerte al cerrar (contado − dejado en caja).
        // Ya está dentro de lo contado de cada turno, así que no cambia el esperado ni la diferencia.
        $bloques['gaveta_efectivo']['retirado_caja_fuerte'] = round((float) $cerradosEseDia->sum(
            fn (TurnoCaja $t) => $t->efectivo_dejado_caja === null ? 0 : (float) $t->total_efectivo_contado - (float) $t->efectivo_dejado_caja
        ), 2);

        $estado = 'cerrado';
        if ($siguenAbiertos->isNotEmpty()) {
            $estado = $desde->isToday() ? 'abierto' : 'sin_cierre';
        }

        return array_merge([
            'es_corte_dia' => true,
            'sin_datos' => false,
            'fecha' => $fecha,
            'cantidad_turnos' => $turnos->count(),
            'cajeros' => $cajeros,
            'turno' => [
                'id' => null,
                'estado' => $estado,
                'fecha_apertura' => $turnos->isNotEmpty() ? $turnos->first()->fecha_apertura->max($desde) : $desde,
                'fecha_cierre' => $siguenAbiertos->isEmpty() ? $cerradosEseDia->last()?->fecha_cierre : null,
                // Con todo cerrado: lo esperado del día más los sobrantes/faltantes de cada turno
                // (sumar lo contado en cada turno repetiría el efectivo que pasa al siguiente)
                'total_efectivo_contado' => $cerradosEseDia->isNotEmpty() && $siguenAbiertos->isEmpty()
                    ? round($bloques['gaveta_efectivo']['efectivo_esperado'] + (float) $cerradosEseDia->sum('diferencia_arqueo'), 2)
                    : null,
                'diferencia_arqueo' => $cerradosEseDia->isNotEmpty()
                    ? round((float) $cerradosEseDia->sum('diferencia_arqueo'), 2)
                    : null,
                'usuario' => ['nombre' => implode(', ', $cajeros)],
            ],
            // Detalle por turno para ver qué cajero tuvo sobrante o faltante
            'turnos_del_dia' => $turnos->map(fn (TurnoCaja $t) => [
                'id' => $t->id,
                'numero_dia' => $t->numero_dia,
                'cajero' => $t->usuario?->nombre,
                'estado' => $t->estado,
                'viene_de_otro_dia' => $t->fecha_apertura->lt($desde),
                'fecha_apertura' => $t->fecha_apertura,
                'fecha_cierre' => $t->fecha_cierre,
                'monto_inicial' => (float) $t->monto_inicial,
                'total_efectivo_esperado' => $t->total_efectivo_esperado !== null ? (float) $t->total_efectivo_esperado : null,
                'total_efectivo_contado' => $t->total_efectivo_contado !== null ? (float) $t->total_efectivo_contado : null,
                'diferencia_arqueo' => $t->diferencia_arqueo !== null ? (float) $t->diferencia_arqueo : null,
                'efectivo_dejado_caja' => $t->efectivo_dejado_caja !== null ? (float) $t->efectivo_dejado_caja : null,
                'diferencia_apertura' => $t->diferencia_apertura !== null ? (float) $t->diferencia_apertura : null,
            ])->values(),
        ], $bloques);
    }

    // Limita una consulta a uno o varios turnos, o a un rango de fechas (corte del día)
    private function filtrarAlcance($consulta, string $tabla, array $alcance)
    {
        return isset($alcance['turnos'])
            ? $consulta->whereIn("{$tabla}.turno_id", $alcance['turnos'])
            : $consulta->whereBetween("{$tabla}.created_at", [$alcance['desde'], $alcance['hasta']]);
    }

    /**
     * Calcula las secciones comunes del corte (pagos, gaveta, departamentos,
     * anulaciones, estadísticas y productos más vendidos) para turnos o para un día.
     */
    private function construirBloquesResumen(array $alcance, float $montoInicial): array
    {
        $pagosPorMetodo = DB::table('pagos_venta')
            ->join('ventas', 'pagos_venta.venta_id', '=', 'ventas.id')
            ->tap(fn ($q) => $this->filtrarAlcance($q, 'ventas', $alcance))
            ->where('ventas.estado', 'completada')
            ->selectRaw('pagos_venta.metodo_pago, SUM(pagos_venta.monto) as total')
            ->groupBy('pagos_venta.metodo_pago')
            ->pluck('total', 'metodo_pago');

        $ventasEfectivo = (float) ($pagosPorMetodo['efectivo'] ?? 0);
        $ventasTarjeta = (float) ($pagosPorMetodo['tarjeta'] ?? 0);
        $ventasSinpe = (float) ($pagosPorMetodo['sinpe'] ?? 0);
        $ventasCredito = (float) ($pagosPorMetodo['credito'] ?? 0);

        $movimientos = MovimientoCaja::with(['cliente:id,nombre', 'usuario:id,nombre'])
            ->tap(fn ($q) => $this->filtrarAlcance($q, 'movimientos_caja', $alcance))
            ->latest('created_at')
            ->get();

        $efectivo = $movimientos->where('metodo_pago', 'efectivo');
        $entradasEfectivo = (float) $efectivo->where('tipo', 'entrada')->sum('monto');
        $abonosEfectivo = (float) $efectivo->where('tipo', 'abono_cliente')->sum('monto');
        $salidasEfectivo = (float) $efectivo->where('tipo', 'salida')->sum('monto');
        $prestamosEfectivo = (float) $efectivo->where('tipo', 'prestamo_cliente')->sum('monto');
        $abonosOtrosMetodos = [
            'sinpe' => round((float) $movimientos->where('tipo', 'abono_cliente')->where('metodo_pago', 'sinpe')->sum('monto'), 2),
            'tarjeta' => round((float) $movimientos->where('tipo', 'abono_cliente')->where('metodo_pago', 'tarjeta')->sum('monto'), 2),
        ];

        $efectivoEsperado = $montoInicial
            + $ventasEfectivo
            + $entradasEfectivo
            + $abonosEfectivo
            - $salidasEfectivo
            - $prestamosEfectivo;

        $porDepartamento = DB::table('detalle_ventas')
            ->join('ventas', 'detalle_ventas.venta_id', '=', 'ventas.id')
            ->leftJoin('productos', 'detalle_ventas.producto_id', '=', 'productos.id')
            ->leftJoin('departamentos', 'productos.departamento_id', '=', 'departamentos.id')
            ->tap(fn ($q) => $this->filtrarAlcance($q, 'ventas', $alcance))
            ->where('ventas.estado', 'completada')
            ->selectRaw("
                COALESCE(departamentos.nombre, 'Artículo Común') as departamento,
                SUM(detalle_ventas.cantidad) as unidades_vendidas,
                SUM(detalle_ventas.subtotal) as total_ventas,
                SUM(detalle_ventas.cantidad * detalle_ventas.costo_unitario_historico) as costo_total,
                SUM(detalle_ventas.subtotal - (detalle_ventas.cantidad * detalle_ventas.costo_unitario_historico)) as ganancia_bruta
            ")
            ->groupBy('departamento')
            ->orderByDesc('total_ventas')
            ->get();

        $topProductos = DB::table('detalle_ventas')
            ->join('ventas', 'detalle_ventas.venta_id', '=', 'ventas.id')
            ->tap(fn ($q) => $this->filtrarAlcance($q, 'ventas', $alcance))
            ->where('ventas.estado', 'completada')
            ->selectRaw('detalle_ventas.descripcion_producto as nombre, SUM(detalle_ventas.cantidad) as unidades, SUM(detalle_ventas.subtotal) as total')
            ->groupBy('detalle_ventas.descripcion_producto')
            ->orderByDesc('unidades')
            ->orderByDesc('total')
            ->limit(8)
            ->get();

        $estadisticas = DB::table('ventas')
            ->tap(fn ($q) => $this->filtrarAlcance($q, 'ventas', $alcance))
            ->where('estado', 'completada')
            ->selectRaw('COUNT(id) as tickets, COALESCE(SUM(total), 0) as total, MIN(created_at) as primera, MAX(created_at) as ultima')
            ->first();

        $tickets = (int) ($estadisticas->tickets ?? 0);
        $ventasTotales = round($ventasEfectivo + $ventasTarjeta + $ventasSinpe + $ventasCredito, 2);

        $ventasAnuladas = Venta::with(['anuladaPor:id,nombre', 'detalles'])
            ->tap(fn ($q) => $this->filtrarAlcance($q, 'ventas', $alcance))
            ->where('estado', 'anulada')
            ->tap(fn ($q) => self::sinEsperasDescartadas($q))
            ->latest('fecha_anulacion')
            ->get();

        return [
            'ventas_totales' => $ventasTotales,
            'ganancia_bruta_total' => round((float) $porDepartamento->sum('ganancia_bruta'), 2),
            'desglose_pagos' => [
                'efectivo' => $ventasEfectivo,
                'tarjeta' => $ventasTarjeta,
                'sinpe' => $ventasSinpe,
                'credito' => $ventasCredito,
            ],
            'gaveta_efectivo' => [
                'monto_inicial' => $montoInicial,
                'ventas_efectivo' => $ventasEfectivo,
                'abonos_efectivo' => $abonosEfectivo,
                'entradas_efectivo' => $entradasEfectivo,
                'salidas_efectivo' => $salidasEfectivo,
                'prestamos_efectivo' => $prestamosEfectivo,
                'efectivo_esperado' => round($efectivoEsperado, 2),
            ],
            'abonos_otros_metodos' => $abonosOtrosMetodos,
            'estadisticas' => [
                'cantidad_tickets' => $tickets,
                'ticket_promedio' => $tickets > 0 ? round($ventasTotales / $tickets, 2) : 0,
                'articulos_vendidos' => (int) $porDepartamento->sum('unidades_vendidas'),
                'primera_venta' => $estadisticas->primera ?? null,
                'ultima_venta' => $estadisticas->ultima ?? null,
            ],
            'ventas_por_departamento' => $porDepartamento,
            'top_productos' => $topProductos,
            'movimientos_caja' => $movimientos,
            'anulaciones' => [
                'cantidad' => $ventasAnuladas->count(),
                'monto_total_anulado' => (float) $ventasAnuladas->sum('total'),
                'lista' => $ventasAnuladas,
            ],
        ];
    }

    /** $efectivoDejado: lo que queda en la gaveta para el siguiente turno (null: todo lo contado); el resto va a la caja fuerte. */
    public function cerrarTurno(TurnoCaja $turno, float $efectivoContado, ?string $observaciones = null, ?float $efectivoDejado = null): TurnoCaja
    {
        $efectivoDejado ??= $efectivoContado;
        if ($efectivoDejado < 0 || $efectivoDejado > $efectivoContado) {
            throw ValidationException::withMessages([
                'efectivo_dejado_caja' => 'No se puede dejar en caja más de lo contado.',
            ]);
        }

        return DB::transaction(function () use ($turno, $efectivoContado, $observaciones, $efectivoDejado) {
            $turnoBloqueado = TurnoCaja::lockForUpdate()->findOrFail($turno->id);

            if ($turnoBloqueado->estado === 'cerrado') {
                throw ValidationException::withMessages([
                    'turno' => 'Este turno ya se encuentra cerrado.',
                ]);
            }

            $turnoBloqueado->ventas()
                ->where('estado', 'en_espera')
                ->update([
                    'estado' => 'anulada',
                    'motivo_anulacion' => self::MOTIVO_ESPERA_DESCARTADA,
                    'fecha_anulacion' => now(),
                ]);

            $esperado = $this->calcularEfectivoDisponible($turnoBloqueado);
            $diferencia = round($efectivoContado - $esperado, 2);

            $turnoBloqueado->update([
                'fecha_cierre' => now(),
                'estado' => 'cerrado',
                'total_efectivo_esperado' => $esperado,
                'total_efectivo_contado' => $efectivoContado,
                'diferencia_arqueo' => $diferencia,
                'efectivo_dejado_caja' => round($efectivoDejado, 2),
                'observaciones' => $observaciones,
            ]);

            return $turnoBloqueado->fresh('usuario');
        });
    }
}
