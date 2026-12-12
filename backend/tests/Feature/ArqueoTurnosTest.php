<?php

namespace Tests\Feature;

use App\Models\Departamento;
use App\Models\MovimientoCaja;
use App\Models\Producto;
use App\Models\TurnoCaja;
use App\Models\Usuario;
use App\Services\ExcelDiarioService;
use App\Services\ProcesoSegundoPlano;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Arqueo de turnos seguidos: el efectivo que pasa de un turno al otro no se cuenta dos veces. */
class ArqueoTurnosTest extends TestCase
{
    use RefreshDatabase;

    private Departamento $dep;

    private int $codigo = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->mock(ProcesoSegundoPlano::class)->shouldIgnoreMissing();
        Sanctum::actingAs(Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]));
        $this->dep = Departamento::create(['nombre' => 'General']);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function a(string $cuando): void
    {
        Carbon::setTestNow($cuando);
    }

    private function abrir(float $apertura): int
    {
        return $this->postJson('/api/turnos/abrir', ['monto_inicial' => $apertura])->assertStatus(201)->json('id');
    }

    /** Venta de un artículo con ese precio, cobrada con un solo método de pago. Devuelve el id. */
    private function vender(int $turnoId, float $monto, string $metodo = 'efectivo'): int
    {
        $prod = Producto::create([
            'departamento_id' => $this->dep->id, 'codigo_barras' => 'A'.(++$this->codigo), 'nombre' => "Artículo {$this->codigo}",
            'precio_compra' => 0, 'precio_venta' => $monto, 'controlar_stock' => false, 'stock_actual' => 0, 'stock_minimo' => 0,
        ]);

        return $this->postJson('/api/ventas', [
            'idempotency_key' => uniqid('v', true), 'turno_id' => $turnoId, 'estado' => 'completada',
            'items' => [['producto_id' => $prod->id, 'cantidad' => 1]],
            'pagos' => [['metodo_pago' => $metodo, 'monto' => $monto]],
        ])->assertStatus(201)->json('id');
    }

    private function salida(int $turnoId, float $monto): void
    {
        $this->postJson("/api/turnos/{$turnoId}/movimientos", [
            'tipo' => 'salida', 'metodo_pago' => 'efectivo', 'monto' => $monto, 'concepto' => 'Retiro a caja fuerte',
        ])->assertStatus(201);
    }

    private function corteDia(string $fecha): array
    {
        return $this->getJson("/api/turnos/corte-dia?fecha={$fecha}")->assertOk()->json();
    }

    /** Fila del Excel diario para esa fecha. */
    private function filaExcel(string $fecha): array
    {
        $filas = array_values(array_filter(app(ExcelDiarioService::class)->filas(), fn ($f) => $f['fecha'] === $fecha));
        $this->assertCount(1, $filas, "Falta la fila del {$fecha} en el Excel");

        return $filas[0];
    }

    /** El Corte del día y el Excel diario dan exactamente los mismos totales (turnos dentro del día). */
    private function assertCorteIgualAlExcel(string $fecha, float $esperado, float $contado, float $diferencia, float $ventas): void
    {
        $corte = $this->corteDia($fecha);
        $fila = $this->filaExcel($fecha);
        $this->assertSame('cerrado', $corte['turno']['estado']);
        foreach ([
            'esperado' => [$esperado, $corte['gaveta_efectivo']['efectivo_esperado'], $fila['esperado']],
            'contado' => [$contado, $corte['turno']['total_efectivo_contado'], $fila['contado']],
            'diferencia' => [$diferencia, $corte['turno']['diferencia_arqueo'], $fila['diferencia']],
            'ventas' => [$ventas, $corte['ventas_totales'], $fila['ventas']],
        ] as $campo => [$valor, $enCorte, $enExcel]) {
            $this->assertEqualsWithDelta($valor, $enCorte, 0.001, "Corte del día {$fecha}: {$campo}");
            $this->assertEqualsWithDelta($valor, $enExcel, 0.001, "Excel {$fecha}: {$campo}");
        }
    }

    private function cerrar(int $turnoId, float $contado, ?float $dejado = null): array
    {
        $datos = ['total_efectivo_contado' => $contado] + ($dejado === null ? [] : ['efectivo_dejado_caja' => $dejado]);

        return $this->postJson("/api/turnos/{$turnoId}/cerrar", $datos)->assertStatus(200)->json('turno');
    }

    public function test_dos_turnos_seguidos_no_cuentan_dos_veces_el_efectivo_que_pasa_de_uno_a_otro(): void
    {
        // Turno 1: abre con 10 000, vende 5 000 y cuenta 15 000 (exacto)
        $t1 = $this->abrir(10000);
        $this->vender($t1, 5000);
        $this->assertEquals(0, $this->cerrar($t1, 15000)['diferencia_arqueo']);

        // Turno 2: arranca con los mismos 15 000, vende 2 000 y cuenta 17 000 (exacto)
        $t2 = $this->abrir(15000);
        $this->vender($t2, 2000);
        $this->assertEquals(0, $this->cerrar($t2, 17000)['diferencia_arqueo']);

        // En la gaveta nunca hubo más de 17 000
        $dia = $this->getJson('/api/turnos/corte-dia?fecha='.now()->toDateString())->assertOk();
        $this->assertEquals(10000, $dia->json('gaveta_efectivo.monto_inicial'));
        $this->assertEquals(17000, $dia->json('gaveta_efectivo.efectivo_esperado'));
        $this->assertEquals(17000, $dia->json('turno.total_efectivo_contado'));
        $this->assertEquals(0, $dia->json('turno.diferencia_arqueo'));
        $this->assertEquals(7000, $dia->json('ventas_totales'));

        $fila = app(ExcelDiarioService::class)->filas()[0];
        $this->assertEquals(17000, $fila['esperado']);
        $this->assertEquals(17000, $fila['contado']);
        $this->assertEquals(7000, $fila['ventas']);
        $this->assertSame('EXACTO', $fila['estado']);
    }

    public function test_primer_turno_del_sistema_sin_turno_anterior(): void
    {
        $this->a('2026-12-01 08:00:00');
        $t = $this->abrir(10000);
        $this->vender($t, 2500);
        $this->a('2026-12-01 17:00:00');
        $this->assertEquals(0, $this->cerrar($t, 12500)['diferencia_arqueo']);

        $this->assertCorteIgualAlExcel('2026-12-01', 12500, 12500, 0, 2500);
        $this->assertEquals(10000, $this->corteDia('2026-12-01')['gaveta_efectivo']['monto_inicial']);
    }

    public function test_tres_o_mas_turnos_con_faltante_sobrante_decimales_apertura_cero_y_sin_ventas(): void
    {
        $dia = '2026-12-02';
        // Turno 1: abre en cero, vende 1 500,50 y cuenta 1 500 → faltan 0,50
        $this->a("{$dia} 06:00:00");
        $t1 = $this->abrir(0);
        $this->vender($t1, 1500.50);
        $this->a("{$dia} 09:00:00");
        $this->assertEquals(-0.50, $this->cerrar($t1, 1500)['diferencia_arqueo']);

        // Turno 2: arranca con los 1 500, vende 2 000,25 en efectivo y 3 000 con tarjeta; cuenta 3 600 → sobran 99,75
        $t2 = $this->abrir(1500);
        $this->vender($t2, 2000.25);
        $this->vender($t2, 3000, 'tarjeta');
        $this->a("{$dia} 13:00:00");
        $this->assertEquals(99.75, $this->cerrar($t2, 3600)['diferencia_arqueo']);

        // Turno 3: sin ventas, cuenta lo mismo con que abrió
        $t3 = $this->abrir(3600);
        $this->a("{$dia} 15:00:00");
        $this->assertEquals(0, $this->cerrar($t3, 3600)['diferencia_arqueo']);

        // Turno 4: solo una venta que luego se anula (devolución): no cuenta en ventas ni en caja
        $t4 = $this->abrir(3600);
        $anulada = $this->vender($t4, 800);
        $this->postJson("/api/ventas/{$anulada}/anular", ['motivo_anulacion' => 'Devolución'])->assertOk();
        $this->a("{$dia} 20:00:00");
        $this->assertEquals(0, $this->cerrar($t4, 3600)['diferencia_arqueo']);

        // Día: 0 + 1 500,50 + 2 000,25 = 3 500,75 esperado; diferencia = −0,50 + 99,75 = 99,25
        $this->assertCorteIgualAlExcel($dia, 3500.75, 3600, 99.25, 6500.75);
        $corte = $this->corteDia($dia);
        $this->assertEquals(0, $corte['gaveta_efectivo']['monto_inicial']);
        $this->assertSame(4, $corte['cantidad_turnos']);
        $this->assertSame(1, $corte['anulaciones']['cantidad']);
    }

    public function test_salida_durante_el_turno_y_montos_grandes(): void
    {
        $dia = '2026-12-03';
        $this->a("{$dia} 07:00:00");
        $t1 = $this->abrir(50000000);
        $this->vender($t1, 9999999.99);
        $this->salida($t1, 40000000);
        $this->a("{$dia} 12:00:00");
        $this->assertEquals(0, $this->cerrar($t1, 19999999.99)['diferencia_arqueo']);

        $t2 = $this->abrir(19999999.99);
        $this->vender($t2, 0.01);
        $this->a("{$dia} 18:00:00");
        $this->assertEquals(0, $this->cerrar($t2, 20000000)['diferencia_arqueo']);

        $this->assertCorteIgualAlExcel($dia, 20000000, 20000000, 0, 10000000);
        $this->assertEquals(40000000, $this->corteDia($dia)['gaveta_efectivo']['salidas_efectivo']);
    }

    public function test_turno_que_cruza_la_medianoche(): void
    {
        $this->a('2026-12-04 22:00:00');
        $t1 = $this->abrir(5000);
        $this->vender($t1, 1000);
        $this->a('2026-12-05 00:30:00');
        $this->vender($t1, 2000);
        $this->a('2026-12-05 01:00:00');
        $this->assertEquals(-100, $this->cerrar($t1, 7900)['diferencia_arqueo']);

        $this->a('2026-12-05 08:00:00');
        $t2 = $this->abrir(7900);
        $this->vender($t2, 300);
        $this->a('2026-12-05 12:00:00');
        $this->assertEquals(0, $this->cerrar($t2, 8200)['diferencia_arqueo']);

        // Corte del día 5: arranca con lo que el turno 1 tenía a medianoche (5 000 + 1 000), no con 6 000 + 7 900
        $corte = $this->corteDia('2026-12-05');
        $this->assertEquals(6000, $corte['gaveta_efectivo']['monto_inicial']);
        $this->assertEquals(8300, $corte['gaveta_efectivo']['efectivo_esperado']);
        $this->assertEquals(8200, $corte['turno']['total_efectivo_contado']);
        $this->assertEquals(-100, $corte['turno']['diferencia_arqueo']);

        // El Excel pone cada turno en su día de apertura (decisión del Excel diario)
        $this->assertEquals(8000, $this->filaExcel('2026-12-04')['esperado']);
        $this->assertEquals(7900, $this->filaExcel('2026-12-04')['contado']);
        $this->assertEquals(8200, $this->filaExcel('2026-12-05')['esperado']);
        $this->assertEquals(8200, $this->filaExcel('2026-12-05')['contado']);
    }

    public function test_con_un_turno_abierto_el_dia_no_muestra_contado(): void
    {
        $this->a('2026-12-06 08:00:00');
        $t1 = $this->abrir(1000);
        $this->a('2026-12-06 12:00:00');
        $this->cerrar($t1, 1000);
        $this->abrir(1000);

        $corte = $this->corteDia('2026-12-06');
        $this->assertSame('abierto', $corte['turno']['estado']);
        $this->assertNull($corte['turno']['total_efectivo_contado']);
        $this->assertEquals(1000, $corte['gaveta_efectivo']['monto_inicial']);
    }

    public function test_turno_cerrado_no_se_cierra_de_nuevo_ni_recibe_movimientos(): void
    {
        $t = $this->abrir(1000);
        $cierre = $this->cerrar($t, 1000);

        $this->postJson("/api/turnos/{$t}/cerrar", ['total_efectivo_contado' => 5000])->assertStatus(422);
        $this->postJson("/api/turnos/{$t}/movimientos", [
            'tipo' => 'entrada', 'metodo_pago' => 'efectivo', 'monto' => 500, 'concepto' => 'Intento',
        ])->assertStatus(422);

        $guardado = TurnoCaja::find($t);
        $this->assertSame('cerrado', $guardado->estado);
        $this->assertEquals($cierre['total_efectivo_contado'], $guardado->total_efectivo_contado);
        $this->assertSame(0, MovimientoCaja::count());
    }

    public function test_al_cerrar_se_guarda_lo_dejado_en_caja_y_sin_indicarlo_es_todo_lo_contado(): void
    {
        $t1 = $this->abrir(10000);
        $this->vender($t1, 5000);
        $cierre = $this->cerrar($t1, 15000);
        $this->assertEquals(15000, $cierre['efectivo_dejado_caja']);

        $t2 = $this->abrir(15000);
        $cierre = $this->cerrar($t2, 15000, 10000);
        $this->assertEquals(15000, $cierre['total_efectivo_contado']);
        $this->assertEquals(10000, $cierre['efectivo_dejado_caja']);
        $this->assertEquals(0, $cierre['diferencia_arqueo'], 'Lo que va a la caja fuerte no es un faltante');
        $this->assertSame(0, MovimientoCaja::count(), 'El retiro al cierre no se registra como salida F8');
    }

    public function test_no_se_puede_dejar_en_caja_mas_de_lo_contado_ni_un_monto_negativo(): void
    {
        $t = $this->abrir(1000);
        $this->postJson("/api/turnos/{$t}/cerrar", ['total_efectivo_contado' => 1000, 'efectivo_dejado_caja' => 1000.01])
            ->assertStatus(422)->assertJsonValidationErrors('efectivo_dejado_caja');
        $this->postJson("/api/turnos/{$t}/cerrar", ['total_efectivo_contado' => 1000, 'efectivo_dejado_caja' => -1])
            ->assertStatus(422)->assertJsonValidationErrors('efectivo_dejado_caja');
        $this->assertSame('abierto', TurnoCaja::find($t)->estado);

        // Dejar cero: todo va a la caja fuerte
        $this->assertEquals(0, $this->cerrar($t, 1000, 0)['efectivo_dejado_caja']);
    }

    public function test_tres_turnos_con_retiros_a_caja_fuerte_en_medio_cuadran_en_el_dia(): void
    {
        $dia = '2026-12-07';
        // Turno 1: abre 10 000, vende 5 000, cuenta 15 000 y deja 10 000 (5 000 a caja fuerte)
        $this->a("{$dia} 06:00:00");
        $t1 = $this->abrir(10000);
        $this->vender($t1, 5000);
        $this->a("{$dia} 10:00:00");
        $this->assertEquals(0, $this->cerrar($t1, 15000, 10000)['diferencia_arqueo']);

        // Turno 2: abre con lo dejado, vende 3 000, cuenta 12 900 (faltan 100) y deja 5 000
        $t2 = $this->abrir(10000);
        $this->vender($t2, 3000);
        $this->a("{$dia} 14:00:00");
        $this->assertEquals(-100, $this->cerrar($t2, 12900, 5000)['diferencia_arqueo']);

        // Turno 3: abre con lo dejado, vende 1 000,50, cuenta 6 050 (sobran 49,50) y deja 2 000
        $t3 = $this->abrir(5000);
        $this->vender($t3, 1000.50);
        $this->a("{$dia} 20:00:00");
        $this->assertEquals(49.50, $this->cerrar($t3, 6050, 2000)['diferencia_arqueo']);

        // Debería haber = 10 000 + 9 000,50 (incluye lo que fue a la caja fuerte)
        // Contado = 6 050 del último conteo + 5 000 + 7 900 retirados antes = 18 950
        // Diferencia del día = −100 + 49,50 = la suma de las diferencias de cada turno
        $this->assertCorteIgualAlExcel($dia, 19000.50, 18950, -50.50, 9000.50);
        $corte = $this->corteDia($dia);
        $this->assertEquals(5000 + 7900 + 4050, $corte['gaveta_efectivo']['retirado_caja_fuerte']);
        $this->assertEquals([10000, 5000, 2000], array_column($corte['turnos_del_dia'], 'efectivo_dejado_caja'));
        $this->assertEquals(0, $corte['gaveta_efectivo']['salidas_efectivo'], 'Los retiros al cierre no son salidas F8');
    }

    private function dejadoAnterior(): ?float
    {
        $valor = $this->getJson('/api/turnos/activo')->assertOk()->json('efectivo_dejado_anterior');

        return $valor === null ? null : (float) $valor;
    }

    public function test_apertura_se_prellena_con_lo_dejado_por_el_ultimo_turno_cerrado(): void
    {
        // Primer turno del sistema: no hay nada anterior (se usa el fondo sugerido) ni alerta
        $this->assertNull($this->dejadoAnterior());
        $this->a('2026-12-08 08:00:00');
        $t1 = $this->abrir(10000);
        $this->assertNull(TurnoCaja::find($t1)->diferencia_apertura);
        $this->assertNull($this->dejadoAnterior(), 'Con un turno abierto no se prellena nada');

        $this->vender($t1, 5000);
        $this->cerrar($t1, 15000, 12000);
        $this->assertEquals(12000, $this->dejadoAnterior());

        // Abre con lo mismo que se dejó: sin diferencia
        $t2 = $this->abrir(12000);
        $this->assertEquals(0, TurnoCaja::find($t2)->diferencia_apertura);
        $this->cerrar($t2, 12000);
        $this->assertEquals(12000, $this->dejadoAnterior(), 'Sin indicar cuánto deja, queda todo lo contado');

        // Turno viejo (antes de "dejar en caja"): se toma lo contado
        TurnoCaja::whereKey($t2)->update(['efectivo_dejado_caja' => null, 'total_efectivo_contado' => 11500, 'diferencia_arqueo' => -500]);
        $this->assertEquals(11500, $this->dejadoAnterior());
    }

    public function test_turno_que_cruza_la_medianoche_prellena_al_dia_siguiente(): void
    {
        $this->a('2026-12-09 22:00:00');
        $t1 = $this->abrir(5000);
        $this->vender($t1, 2000);
        $this->a('2026-12-10 01:00:00');
        $this->cerrar($t1, 7000, 4000);

        $this->a('2026-12-10 08:00:00');
        $this->assertEquals(4000, $this->dejadoAnterior());
        $t2 = $this->abrir(3900);
        $this->assertEquals(-100, TurnoCaja::find($t2)->diferencia_apertura);
        $this->vender($t2, 1000);
        $this->a('2026-12-10 12:00:00');
        $this->assertEquals(0, $this->cerrar($t2, 4900)['diferencia_arqueo']);

        // Día 10: 7 000 a medianoche + 1 000 vendido − 100 al abrir = 7 900; contado = el mismo (sin faltantes)
        $corte = $this->corteDia('2026-12-10');
        $this->assertEquals(7000, $corte['gaveta_efectivo']['monto_inicial']);
        $this->assertEquals(-100, $corte['gaveta_efectivo']['diferencias_apertura']);
        $this->assertEquals(7900, $corte['gaveta_efectivo']['efectivo_esperado']);
        $this->assertEquals(7900, $corte['turno']['total_efectivo_contado']);
        $this->assertEquals(0, $corte['turno']['diferencia_arqueo']);
        $this->assertEquals(-100, $this->filaExcel('2026-12-10')['alerta_apertura']);
    }

    public function test_apertura_distinta_a_lo_dejado_es_alerta_aparte_de_ventas_y_diferencias(): void
    {
        $dia = '2026-12-11';
        $this->a("{$dia} 06:00:00");
        $t1 = $this->abrir(10000);
        $this->vender($t1, 5000);
        $this->a("{$dia} 12:00:00");
        $this->cerrar($t1, 15000, 10000);       // 5 000 a caja fuerte

        // El cajero entrante cuenta 9 800 donde se dejaron 10 000
        $t2 = $this->abrir(9800);
        $this->vender($t2, 1000);
        $this->a("{$dia} 18:00:00");
        $this->assertEquals(0, $this->cerrar($t2, 10800)['diferencia_arqueo'], 'El turno 2 cuadra respecto a lo que recibió');

        // Debería haber = 10 000 + 6 000 − 200; contado = 10 800 + 5 000 a caja fuerte; diferencia 0
        $this->assertCorteIgualAlExcel($dia, 15800, 15800, 0, 6000);
        $corte = $this->corteDia($dia);
        $this->assertEquals(-200, $corte['gaveta_efectivo']['diferencias_apertura']);
        $this->assertEquals([null, -200], array_column($corte['turnos_del_dia'], 'diferencia_apertura'));
        $this->assertEquals(-200, $this->filaExcel($dia)['alerta_apertura']);
        $this->assertSame('EXACTO', $this->filaExcel($dia)['estado']);
    }

    public function test_tres_turnos_con_retiros_y_diferencias_al_abrir_cuadran_y_corte_igual_al_excel(): void
    {
        $dia = '2026-12-12';
        $this->a("{$dia} 06:00:00");
        $t1 = $this->abrir(10000);
        $this->vender($t1, 5000);
        $this->vender($t1, 2000, 'sinpe');
        $this->a("{$dia} 10:00:00");
        $this->assertEquals(0, $this->cerrar($t1, 15000, 10000)['diferencia_arqueo']);

        $t2 = $this->abrir(10050.50);           // sobraron 50,50 al abrir
        $this->vender($t2, 3000);
        $this->salida($t2, 1000);
        $this->a("{$dia} 14:00:00");
        $this->assertEquals(-100, $this->cerrar($t2, 11950.50, 5000)['diferencia_arqueo']);

        $t3 = $this->abrir(4800);               // faltaron 200 al abrir
        $this->vender($t3, 999.99);
        $this->a("{$dia} 20:00:00");
        $this->assertEquals(0.01, $this->cerrar($t3, 5800, 0)['diferencia_arqueo']);

        // Debería haber = 10 000 + (5 000 + 3 000 + 999,99 − 1 000) + 50,50 − 200 = 17 850,49
        // Contado = 5 800 + 5 000 + 6 950,50 retirados antes = 17 750,50
        // Diferencia del día = 0 − 100 + 0,01 = −99,99 (suma de los turnos, sin las alertas al abrir)
        $this->assertCorteIgualAlExcel($dia, 17850.49, 17750.50, -99.99, 10999.99);
        $this->assertEquals(-149.50, $this->filaExcel($dia)['alerta_apertura']);
        $this->assertEquals(-149.50, $this->corteDia($dia)['gaveta_efectivo']['diferencias_apertura']);
    }
}
