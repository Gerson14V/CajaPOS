<?php

use App\Http\Controllers\Api\ClienteController;
use App\Http\Controllers\Api\DepartamentoController;
use App\Http\Controllers\Api\ProductoController;
use App\Http\Controllers\Api\ProductoCsvController;
use App\Http\Controllers\Api\ReporteBackupController;
use App\Http\Controllers\Api\TurnoCajaController;
use App\Http\Controllers\Api\UsuarioConfigController;
use App\Http\Controllers\Api\VentaController;
use App\Http\Middleware\EnsureAdmin;
use Illuminate\Support\Facades\Route;

// Rutas públicas mínimas (pantalla de login)
Route::get('sistema/publico', [UsuarioConfigController::class, 'estadoPublico']);
Route::get('sistema/logo', [UsuarioConfigController::class, 'verLogo']);
Route::post('auth/login', [UsuarioConfigController::class, 'login'])->middleware('throttle:10,1');

// Rutas protegidas para operadores autenticados (Admin y Cajero)
Route::middleware('auth:sanctum')->group(function () {
    Route::get('auth/me', [UsuarioConfigController::class, 'me']);
    Route::post('auth/logout', [UsuarioConfigController::class, 'logout']);
    Route::put('auth/preferencias', [UsuarioConfigController::class, 'actualizarPreferencias']);
    Route::get('configuracion', [UsuarioConfigController::class, 'obtenerConfiguracion']);
    Route::post('sistema/respaldo-diario', [UsuarioConfigController::class, 'respaldoDiario']);

    // Departamentos / Proveedores
    Route::apiResource('departamentos', DepartamentoController::class)->only(['index', 'store', 'update', 'destroy']);

    // Productos e Inventario
    Route::get('productos/sugerir-codigo-corto', [ProductoController::class, 'sugerirCodigoCorto']);
    Route::post('productos/{producto}/stock', [ProductoController::class, 'ajustarStock']);
    Route::apiResource('productos', ProductoController::class)->only(['index', 'store', 'update', 'destroy']);

    // Clientes, Fiados, Préstamos y Abonos
    Route::get('clientes/{cliente}/estado-cuenta', [ClienteController::class, 'estadoCuenta']);
    Route::post('clientes/{cliente}/operacion-credito', [ClienteController::class, 'registrarOperacionCredito']);
    Route::apiResource('clientes', ClienteController::class)->only(['index', 'store', 'update', 'destroy']);

    // Turnos de Caja y Corte
    Route::get('turnos', [TurnoCajaController::class, 'index']);
    Route::get('turnos/activo', [TurnoCajaController::class, 'turnoActivo']);
    Route::get('turnos/fechas-disponibles', [TurnoCajaController::class, 'fechasDisponibles']);
    Route::get('turnos/corte-dia', [TurnoCajaController::class, 'resumenDia']);
    Route::post('turnos/abrir', [TurnoCajaController::class, 'abrir']);
    Route::get('turnos/{turno}/resumen', [TurnoCajaController::class, 'resumen']);
    Route::get('turnos/{turno}/efectivo', [TurnoCajaController::class, 'efectivoDisponible']);
    Route::post('turnos/{turno}/movimientos', [TurnoCajaController::class, 'registrarMovimiento']);
    Route::post('turnos/{turno}/cerrar', [TurnoCajaController::class, 'cerrar']);

    // Ventas, Tickets en Espera y Anulaciones
    Route::get('ventas', [VentaController::class, 'index']);
    Route::post('ventas', [VentaController::class, 'store']);
    Route::post('ventas/{venta}/anular', [VentaController::class, 'anular']);

    // Reportes
    Route::get('reportes/ventas-periodo', [ReporteBackupController::class, 'ventasPorPeriodo']);

    // Rutas exclusivas de Administrador
    Route::middleware(EnsureAdmin::class)->group(function () {
        Route::get('usuarios', [UsuarioConfigController::class, 'listarUsuarios']);
        Route::post('usuarios', [UsuarioConfigController::class, 'crearUsuario']);
        Route::put('usuarios/{usuario}', [UsuarioConfigController::class, 'actualizarUsuario']);
        Route::delete('usuarios/{usuario}', [UsuarioConfigController::class, 'eliminarUsuario']);
        Route::put('configuracion', [UsuarioConfigController::class, 'actualizarConfiguracion']);
        Route::post('configuracion/logo', [UsuarioConfigController::class, 'subirLogo']);
        Route::post('sistema/asistente', [UsuarioConfigController::class, 'completarAsistente']);
        Route::delete('configuracion/logo', [UsuarioConfigController::class, 'eliminarLogo']);
        Route::get('inventario/movimientos', [ProductoController::class, 'historialMovimientos']);
        Route::post('sistema/backup', [ReporteBackupController::class, 'ejecutarBackupManual']);
        Route::post('sistema/excel-diario', [ReporteBackupController::class, 'regenerarExcelDiario']);
        Route::get('productos-csv/tarea', [ProductoCsvController::class, 'tarea']);
        Route::post('productos-csv/exportar', [ProductoCsvController::class, 'exportar']);
        Route::post('productos-csv/subir', [ProductoCsvController::class, 'subir']);
        Route::post('productos-csv/analizar', [ProductoCsvController::class, 'analizar']);
        Route::post('productos-csv/aplicar', [ProductoCsvController::class, 'aplicar']);
    });
});
