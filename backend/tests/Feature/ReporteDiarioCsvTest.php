<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\ConfiguracionSistema;
use App\Models\MovimientoCaja;
use App\Models\PagoVenta;
use App\Models\TurnoCaja;
use App\Models\Usuario;
use App\Models\Venta;
use App\Services\ReporteTurnoService;
use App\Services\TurnoCajaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Reporte CSV del día: un solo archivo con todos los turnos que se abrieron ese día. */
class ReporteDiarioCsvTest extends TestCase
{
    use RefreshDatabase;

    private Usuario $admin;

    private string $carpeta;

    private int $ticket = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = Usuario::create(['nombre' => 'Ana', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
        $this->carpeta = storage_path('framework/testing/reportes_'.uniqid());
        ConfiguracionSistema::create(['clave' => 'ruta_reportes_csv', 'valor' => $this->carpeta]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        File::deleteDirectory($this->carpeta);
        File::deleteDirectory(storage_path('app/reportes'));
        parent::tearDown();
    }

    private function turno(string $apertura, int $numero): TurnoCaja
    {
        return TurnoCaja::create(['usuario_id' => $this->admin->id, 'numero_dia' => $numero, 'fecha_apertura' => $apertura, 'monto_inicial' => 0, 'estado' => 'abierto']);
    }

    private function venta(TurnoCaja $turno, string $fecha, array $pagos, string $estado = 'completada', ?Cliente $cliente = null, ?string $motivo = null): Venta
    {
        $this->ticket++;
        $venta = Venta::forceCreate([
            'numero_ticket' => $this->ticket, 'numero_dia' => $this->ticket, 'turno_id' => $turno->id, 'usuario_id' => $this->admin->id,
            'cliente_id' => $cliente?->id, 'total' => array_sum($pagos) ?: 500, 'estado' => $estado, 'motivo_anulacion' => $motivo,
            'created_at' => $fecha, 'updated_at' => $fecha,
        ]);
        foreach ($pagos as $metodo => $monto) {
            PagoVenta::forceCreate(['venta_id' => $venta->id, 'metodo_pago' => $metodo, 'monto' => $monto]);
        }

        return $venta;
    }

    private function movimiento(TurnoCaja $turno, string $tipo, string $metodo, float $monto, string $fecha, ?Cliente $cliente = null): void
    {
        MovimientoCaja::forceCreate(['turno_id' => $turno->id, 'usuario_id' => $this->admin->id, 'cliente_id' => $cliente?->id, 'tipo' => $tipo,
            'metodo_pago' => $metodo, 'monto' => $monto, 'concepto' => "Mov {$tipo}", 'created_at' => $fecha]);
    }

    /** Cierra como la caja (anula los tickets en espera) y corre lo que haría el proceso aparte. */
    private function cerrar(TurnoCaja $turno, string $cuando): string
    {
        Carbon::setTestNow($cuando);
        app(TurnoCajaService::class)->cerrarTurno($turno, 0);
        Carbon::setTestNow();

        return app(ReporteTurnoService::class)->generarCsv($turno->fresh());
    }

    /** @return list<string> filas sin el encabezado */
    private function filas(string $fecha): array
    {
        $lineas = explode("\n", trim(File::get("{$this->carpeta}/reporte_{$fecha}.csv")));
        $this->assertSame("\xEF\xBB\xBF".implode(';', ReporteTurnoService::ENCABEZADOS), $lineas[0]);

        return array_slice($lineas, 1);
    }

    public function test_un_turno_tiene_exactamente_sus_ventas_y_movimientos(): void
    {
        $t = $this->turno('2026-12-02 08:00:00', 1);
        $this->venta($t, '2026-12-02 09:00:00', ['efectivo' => 1000]);
        $this->venta($t, '2026-12-02 10:00:00', ['tarjeta' => 2500]);
        $this->movimiento($t, 'entrada', 'efectivo', 300, '2026-12-02 11:00:00');

        $ruta = $this->cerrar($t, '2026-12-02 18:00:00');

        $this->assertSame("{$this->carpeta}/reporte_2026-12-02.csv", $ruta);
        $this->assertSame([
            '1;venta;1;2026-12-02;09:00:00;Ana;;;completada;1000;1000;0;0;0',
            '1;venta;2;2026-12-02;10:00:00;Ana;;;completada;2500;0;2500;0;0',
            '1;entrada;1;2026-12-02;11:00:00;Ana;;"Mov entrada";;300;300;0;0;0',
        ], $this->filas('2026-12-02'));
    }

    public function test_tres_turnos_el_mismo_dia_un_solo_archivo_sin_duplicados(): void
    {
        $turnos = [];
        foreach ([1, 2, 3] as $n) {
            $t = $this->turno("2026-12-02 0{$n}:00:00", $n);
            $this->venta($t, "2026-12-02 0{$n}:30:00", ['efectivo' => $n * 100]);
            $this->movimiento($t, 'salida', 'efectivo', $n, "2026-12-02 0{$n}:40:00");
            $this->cerrar($t, "2026-12-02 0{$n}:50:00");
            $turnos[$n] = $this->filas('2026-12-02');
        }

        $this->assertCount(2, $turnos[1]);
        $this->assertCount(4, $turnos[2]);
        $final = $turnos[3];
        $this->assertCount(6, $final);
        $this->assertSame(count($final), count(array_unique($final)), 'Sin filas duplicadas');
        $this->assertSame(['1', '1', '2', '2', '3', '3'], array_map(fn ($l) => explode(';', $l)[0], $final));
        // Cerrar los siguientes no cambia las filas de los anteriores
        $this->assertSame($turnos[1], array_slice($final, 0, 2));
        $this->assertSame($turnos[2], array_slice($final, 0, 4));
        $this->assertSame(['reporte_2026-12-02.csv'], array_map('basename', File::files($this->carpeta)));
    }

    public function test_turno_que_pasa_la_medianoche_queda_en_el_dia_de_apertura(): void
    {
        $t = $this->turno('2026-12-02 22:00:00', 1);
        $this->venta($t, '2026-12-02 23:30:00', ['efectivo' => 100]);
        $this->venta($t, '2026-12-03 00:30:00', ['efectivo' => 200]);

        $this->cerrar($t, '2026-12-03 01:00:00');

        $filas = $this->filas('2026-12-02');
        $this->assertCount(2, $filas);
        $this->assertStringContainsString(';2026-12-03;00:30:00;', $filas[1]);
        $this->assertFileDoesNotExist("{$this->carpeta}/reporte_2026-12-03.csv");
    }

    public function test_dias_distintos_generan_archivos_distintos(): void
    {
        $lunes = $this->turno('2026-12-07 08:00:00', 1);
        $this->venta($lunes, '2026-12-07 09:00:00', ['efectivo' => 100]);
        $this->cerrar($lunes, '2026-12-07 18:00:00');
        $martes = $this->turno('2026-12-08 08:00:00', 1);
        $this->venta($martes, '2026-12-08 09:00:00', ['efectivo' => 999]);
        $this->cerrar($martes, '2026-12-08 18:00:00');

        $this->assertCount(1, $this->filas('2026-12-07'));
        $this->assertStringContainsString(';100;', $this->filas('2026-12-07')[0]);
        $this->assertCount(1, $this->filas('2026-12-08'));
        $this->assertStringContainsString(';999;', $this->filas('2026-12-08')[0]);
    }

    public function test_turno_sin_ventas_ni_movimientos_deja_solo_el_encabezado(): void
    {
        $this->cerrar($this->turno('2026-12-02 08:00:00', 1), '2026-12-02 09:00:00');

        $this->assertSame([], $this->filas('2026-12-02'));
    }

    public function test_anuladas_espera_pagos_mixtos_y_abonos_por_cada_metodo(): void
    {
        $cliente = Cliente::create(['nombre' => '=Cliente raro']);
        $t = $this->turno('2026-12-02 08:00:00', 1);
        $this->venta($t, '2026-12-02 09:00:00', ['efectivo' => 1000, 'sinpe' => 500, 'credito' => 250], 'completada', $cliente);
        $this->venta($t, '2026-12-02 09:10:00', ['efectivo' => 700], 'anulada', null, 'Se equivocó de producto');
        $this->venta($t, '2026-12-02 09:20:00', [], 'en_espera');
        foreach (['efectivo' => 100, 'tarjeta' => 200, 'sinpe' => 300] as $metodo => $monto) {
            $this->movimiento($t, 'abono_cliente', $metodo, $monto, '2026-12-02 10:00:00', $cliente);
        }

        $this->cerrar($t, '2026-12-02 18:00:00');

        $filas = $this->filas('2026-12-02');
        $this->assertCount(5, $filas, 'El ticket en espera (descartado al cerrar) no aparece');
        // Fórmulas neutralizadas: Excel no ejecuta el nombre del cliente
        $this->assertSame("1;venta;1;2026-12-02;09:00:00;Ana;\"'=Cliente raro\";;completada;1750;1000;0;500;250", $filas[0]);
        $this->assertSame('1;venta;2;2026-12-02;09:10:00;Ana;;"Se equivocó de producto";anulada;700;700;0;0;0', $filas[1]);
        $this->assertSame("1;abono_cliente;1;2026-12-02;10:00:00;Ana;\"'=Cliente raro\";\"Mov abono_cliente\";;100;100;0;0;0", $filas[2]);
        $this->assertStringEndsWith(';200;0;200;0;0', $filas[3]);
        $this->assertStringEndsWith(';300;0;0;300;0', $filas[4]);
    }

    public function test_archivo_bloqueado_no_pierde_datos_y_el_siguiente_cierre_lo_arregla(): void
    {
        File::ensureDirectoryExists($this->carpeta);
        // Simula el archivo abierto en Excel: el reporte no se puede reemplazar
        File::makeDirectory("{$this->carpeta}/reporte_2026-12-02.csv");
        Log::spy();
        $t1 = $this->turno('2026-12-02 08:00:00', 1);
        $this->venta($t1, '2026-12-02 09:00:00', ['efectivo' => 100]);

        $ruta = $this->cerrar($t1, '2026-12-02 12:00:00');

        $this->assertSame("{$this->carpeta}/reporte_2026-12-02_pendiente.csv", $ruta);
        $this->assertStringContainsString('1;venta;1;', File::get($ruta));
        Log::shouldHaveReceived('error')->withArgs(fn ($m) => str_contains($m, '¿está abierto en Excel?'))->once();

        // Excel se cerró: el siguiente cierre regenera el día completo
        File::deleteDirectory("{$this->carpeta}/reporte_2026-12-02.csv");
        $t2 = $this->turno('2026-12-02 13:00:00', 2);
        $this->venta($t2, '2026-12-02 14:00:00', ['efectivo' => 200]);
        $this->cerrar($t2, '2026-12-02 18:00:00');

        $this->assertCount(2, $this->filas('2026-12-02'));
        $this->assertFileDoesNotExist("{$this->carpeta}/reporte_2026-12-02_pendiente.csv");
    }

    public function test_carpeta_inexistente_se_crea_y_una_imposible_usa_la_de_cajapos(): void
    {
        $t = $this->turno('2026-12-02 08:00:00', 1);
        $this->venta($t, '2026-12-02 09:00:00', ['efectivo' => 100]);
        ConfiguracionSistema::where('clave', 'ruta_reportes_csv')->update(['valor' => "{$this->carpeta}/nueva/sub"]);

        $this->assertSame("{$this->carpeta}/nueva/sub/reporte_2026-12-02.csv", $this->cerrar($t, '2026-12-02 18:00:00'));

        // Una "carpeta" dentro de un archivo no se puede crear (como una USB que no está)
        File::put("{$this->carpeta}/archivo.txt", 'x');
        ConfiguracionSistema::where('clave', 'ruta_reportes_csv')->update(['valor' => "{$this->carpeta}/archivo.txt/reportes"]);
        Log::spy();

        $ruta = app(ReporteTurnoService::class)->generarCsvDia('2026-12-02');

        $this->assertSame(storage_path('app/reportes').'/reporte_2026-12-02.csv', $ruta);
        $this->assertStringContainsString('1;venta;1;', File::get($ruta));
        Log::shouldHaveReceived('error')->withArgs(fn ($m) => str_contains($m, 'No se pudo usar la carpeta de reportes'))->once();
    }

    public function test_no_crea_archivos_por_turno_ni_borra_los_que_ya_existen(): void
    {
        File::ensureDirectoryExists($this->carpeta);
        File::put("{$this->carpeta}/turno_2026-12-01_1.csv", 'reporte viejo');
        $t = $this->turno('2026-12-02 08:00:00', 1);

        $this->cerrar($t, '2026-12-02 18:00:00');

        $this->assertSame('reporte viejo', File::get("{$this->carpeta}/turno_2026-12-01_1.csv"));
        $this->assertSame(['reporte_2026-12-02.csv', 'turno_2026-12-01_1.csv'], collect(File::files($this->carpeta))->map->getFilename()->sort()->values()->all());
    }

    public function test_el_cierre_responde_sin_generar_el_reporte(): void
    {
        Sanctum::actingAs($this->admin);
        $t = $this->turno(now()->subHour()->toDateTimeString(), 1);
        for ($i = 0; $i < 50; $i++) {
            $this->venta($t, now()->toDateTimeString(), ['efectivo' => 100]);
        }

        $inicio = microtime(true);
        $this->postJson("/api/turnos/{$t->id}/cerrar", ['total_efectivo_contado' => 5000])->assertStatus(200);

        $this->assertLessThan(1.0, microtime(true) - $inicio);
        $this->assertDirectoryDoesNotExist($this->carpeta, 'El reporte se genera en el proceso aparte, no en la petición');
    }
}
