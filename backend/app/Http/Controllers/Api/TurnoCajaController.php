<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\TurnoCaja;
use App\Services\BackupService;
use App\Services\ProcesoSegundoPlano;
use App\Services\TurnoCajaService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class TurnoCajaController extends Controller
{
    public function __construct(
        private TurnoCajaService $turnoCajaService,
        private BackupService $backupService,
        private ProcesoSegundoPlano $procesos
    ) {}

    public function index(Request $request): JsonResponse
    {
        $request->validate(['fecha' => 'nullable|date_format:Y-m-d']);
        $query = TurnoCaja::with('usuario:id,nombre')
            ->orderByDesc('fecha_apertura');

        if ($request->filled('fecha')) {
            $query->whereDate('fecha_apertura', $request->string('fecha'));
        }

        return response()->json($query->limit(90)->get());
    }

    public function fechasDisponibles(): JsonResponse
    {
        return response()->json($this->turnoCajaService->obtenerFechasConTurnos());
    }

    public function resumenDia(Request $request): JsonResponse
    {
        $request->validate(['fecha' => 'nullable|date_format:Y-m-d']);
        $fecha = $request->date('fecha')
            ? $request->date('fecha')->toDateString()
            : now()->toDateString();

        return response()->json($this->turnoCajaService->obtenerResumenDia($fecha));
    }

    public function turnoActivo(): JsonResponse
    {
        $turno = TurnoCaja::with('usuario:id,nombre')
            ->where('estado', 'abierto')
            ->latest('fecha_apertura')
            ->first();

        return response()->json([
            'turno_activo' => $turno,
            // Para prellenar la apertura del turno siguiente
            'efectivo_dejado_anterior' => $turno ? null : $this->turnoCajaService->efectivoDejadoPorUltimoTurno(),
        ]);
    }

    public function abrir(Request $request): JsonResponse
    {
        $datos = $request->validate([
            'monto_inicial' => 'required|numeric|min:0',
        ]);

        $turno = $this->turnoCajaService->abrirTurno(
            (int) $request->user()->id,
            (float) $datos['monto_inicial']
        );

        return response()->json($turno->load('usuario:id,nombre'), 201);
    }

    public function resumen(TurnoCaja $turno): JsonResponse
    {
        return response()->json($this->turnoCajaService->obtenerResumenTurno($turno));
    }

    // Consulta liviana para mostrar el efectivo en gaveta antes de una salida (F8)
    public function efectivoDisponible(TurnoCaja $turno): JsonResponse
    {
        return response()->json([
            'turno_id' => $turno->id,
            'efectivo_disponible' => $this->turnoCajaService->calcularEfectivoDisponible($turno),
        ]);
    }

    public function registrarMovimiento(Request $request, TurnoCaja $turno): JsonResponse
    {
        $datos = $request->validate([
            'cliente_id' => 'required_if:tipo,prestamo_cliente,abono_cliente|nullable|exists:clientes,id',
            'tipo' => 'required|in:entrada,salida,prestamo_cliente,abono_cliente',
            'metodo_pago' => 'required|in:efectivo,tarjeta,sinpe',
            'monto' => 'required|numeric|min:1',
            'concepto' => 'required|string|max:255',
            'idempotency_key' => 'nullable|string|max:80',
        ]);

        $datos['turno_id'] = $turno->id;
        $datos['usuario_id'] = $request->user()->id;
        $movimiento = $this->turnoCajaService->registrarMovimientoCaja($datos);

        return response()->json($movimiento, 201);
    }

    public function cerrar(Request $request, TurnoCaja $turno): JsonResponse
    {
        $datos = $request->validate([
            'total_efectivo_contado' => 'required|numeric|min:0',
            // Lo que queda en la gaveta para el turno siguiente; sin enviar: todo lo contado
            'efectivo_dejado_caja' => 'nullable|numeric|min:0|lte:total_efectivo_contado',
            'observaciones' => 'nullable|string|max:500',
        ], [
            'efectivo_dejado_caja.lte' => 'No se puede dejar en caja más de lo contado.',
        ]);

        $turnoCerrado = $this->turnoCajaService->cerrarTurno(
            $turno,
            (float) $datos['total_efectivo_contado'],
            $datos['observaciones'] ?? null,
            isset($datos['efectivo_dejado_caja']) ? (float) $datos['efectivo_dejado_caja'] : null
        );

        // Procesos aparte: el cierre responde sin esperar la copia de la base ni el Excel diario
        $this->backupService->lanzarEnSegundoPlano('cierre_turno');
        try {
            $this->procesos->artisan('cajapos:excel-diario');
        } catch (\Throwable $e) {
            // El turno ya quedó cerrado: el Excel se vuelve a intentar en el próximo cierre o con el botón
            Log::error('No se pudo lanzar el Excel diario: '.$e->getMessage());
        }

        return response()->json(['turno' => $turnoCerrado]);
    }
}
