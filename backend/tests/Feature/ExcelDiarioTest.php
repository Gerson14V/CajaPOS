<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\ConfiguracionSistema;
use App\Models\MovimientoCaja;
use App\Models\PagoVenta;
use App\Models\TurnoCaja;
use App\Models\Usuario;
use App\Models\Venta;
use App\Services\ExcelDiarioService;
use App\Services\ProcesoSegundoPlano;
use App\Services\TurnoCajaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Excel diario (Ventas_Diarias_CajaPOS.xlsx): contenido, formato, robustez y permisos. */
class ExcelDiarioTest extends TestCase
{
    use RefreshDatabase;

    private Usuario $admin;

    private string $carpeta;

    private int $ticket = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = Usuario::create(['nombre' => 'Ana', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
        $this->carpeta = storage_path('framework/testing/excel_'.uniqid());
        ConfiguracionSistema::where('clave', 'ruta_excel_diario')->update(['valor' => $this->carpeta]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        if (is_dir($this->carpeta)) {
            @chmod($this->carpeta, 0755);
        }
        File::deleteDirectory($this->carpeta);
        File::deleteDirectory(storage_path('app/reportes'));
        parent::tearDown();
    }

    // ------------------------------------------------------------ ayudas

    private function turno(string $apertura, float $fondo = 0, int $numero = 1): TurnoCaja
    {
        return TurnoCaja::create(['usuario_id' => $this->admin->id, 'numero_dia' => $numero, 'fecha_apertura' => $apertura, 'monto_inicial' => $fondo, 'estado' => 'abierto']);
    }

    /** @param  array<string, float>  $pagos  metodo => monto */
    private function venta(TurnoCaja $turno, string $fecha, array $pagos, string $estado = 'completada', ?Cliente $cliente = null): void
    {
        $this->ticket++;
        $venta = Venta::forceCreate(['numero_ticket' => $this->ticket, 'numero_dia' => $this->ticket, 'turno_id' => $turno->id, 'usuario_id' => $this->admin->id,
            'cliente_id' => $cliente?->id, 'total' => array_sum($pagos), 'estado' => $estado, 'created_at' => $fecha, 'updated_at' => $fecha]);
        foreach ($pagos as $metodo => $monto) {
            PagoVenta::forceCreate(['venta_id' => $venta->id, 'metodo_pago' => $metodo, 'monto' => $monto]);
        }
    }

    private function movimiento(TurnoCaja $turno, string $tipo, string $metodo, float $monto, string $fecha, ?Cliente $cliente = null): void
    {
        MovimientoCaja::forceCreate(['turno_id' => $turno->id, 'usuario_id' => $this->admin->id, 'cliente_id' => $cliente?->id, 'tipo' => $tipo,
            'metodo_pago' => $metodo, 'monto' => $monto, 'concepto' => $tipo, 'created_at' => $fecha]);
    }

    /** Cierra con el arqueo real de CajaPOS (esperado calculado por TurnoCajaService). */
    private function cerrar(TurnoCaja $turno, float $contado, string $cuando): TurnoCaja
    {
        Carbon::setTestNow($cuando);
        $cerrado = app(TurnoCajaService::class)->cerrarTurno($turno, $contado);
        Carbon::setTestNow();

        return $cerrado;
    }

    private function generar(): array
    {
        return app(ExcelDiarioService::class)->generar();
    }

    private function ruta(): string
    {
        return $this->carpeta.'/'.ExcelDiarioService::ARCHIVO;
    }

    /**
     * Lee un .xlsx con código: valores, estilos resueltos, combinaciones, hoja y anchos.
     *
     * @return array{hoja: string, celdas: array<string, array{valor: string, estilo: array}>, combinadas: list<string>, anchos: array<int, float>, xml: string}
     */
    private function leerXlsx(string $ruta): array
    {
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($ruta) === true, "No se pudo abrir {$ruta} como .xlsx");
        foreach (['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml'] as $parte) {
            $this->assertNotFalse($zip->getFromName($parte), "Falta {$parte}");
        }
        $libro = simplexml_load_string($zip->getFromName('xl/workbook.xml'));
        $estilos = simplexml_load_string($zip->getFromName('xl/styles.xml'));
        $xmlHoja = $zip->getFromName('xl/worksheets/sheet1.xml');
        $hoja = simplexml_load_string($xmlHoja);
        $zip->close();

        $formatos = [];
        foreach ($estilos->numFmts->numFmt as $f) {
            $formatos[(int) $f['numFmtId']] = (string) $f['formatCode'];
        }
        $fuentes = [];
        foreach ($estilos->fonts->font as $f) {
            $fuentes[] = ['negrita' => isset($f->b), 'tamano' => (float) $f->sz['val'], 'color' => (string) $f->color['rgb'], 'nombre' => (string) $f->name['val']];
        }
        $rellenos = [];
        foreach ($estilos->fills->fill as $f) {
            $rellenos[] = (string) ($f->patternFill->fgColor['rgb'] ?? '');
        }
        $xfs = [];
        foreach ($estilos->cellXfs->xf as $xf) {
            $xfs[] = [
                'formato' => $formatos[(int) $xf['numFmtId']] ?? null,
                'fuente' => $fuentes[(int) $xf['fontId']],
                'relleno' => $rellenos[(int) $xf['fillId']],
                'borde' => (int) $xf['borderId'] > 0,
                'alineacion' => (string) ($xf->alignment['horizontal'] ?? ''),
            ];
        }
        $celdas = [];
        foreach ($hoja->sheetData->row as $fila) {
            foreach ($fila->c as $c) {
                $valor = (string) $c['t'] === 'inlineStr' ? (string) $c->is->t : (string) $c->v;
                $celdas[(string) $c['r']] = ['valor' => $valor, 'estilo' => $xfs[(int) $c['s']]];
            }
        }
        $combinadas = [];
        foreach ($hoja->mergeCells->mergeCell as $m) {
            $combinadas[] = (string) $m['ref'];
        }
        $anchos = [];
        foreach ($hoja->cols->col as $col) {
            $anchos[(int) $col['min']] = (float) $col['width'];
        }

        return ['hoja' => (string) $libro->sheets->sheet['name'], 'celdas' => $celdas, 'combinadas' => $combinadas, 'anchos' => $anchos, 'xml' => $xmlHoja];
    }

    /** Filas de datos (desde la 4) hasta antes del TOTAL ACUMULADO: [A..E] como texto. */
    private function filasDatos(array $xlsx): array
    {
        $filas = [];
        for ($n = 4; isset($xlsx['celdas']["A{$n}"]) && $xlsx['celdas']["A{$n}"]['valor'] !== 'TOTAL ACUMULADO'; $n++) {
            $filas[] = array_map(fn ($c) => $xlsx['celdas']["{$c}{$n}"]['valor'] ?? '', ['A', 'B', 'C', 'D', 'E']);
        }

        return $filas;
    }

    private function serial(string $fecha): string
    {
        return (string) (intdiv(strtotime("{$fecha} 00:00:00 UTC"), 86400) + 25569);
    }

    // ------------------------------------------------------------ contenido

    public function test_un_dia_exacto_otro_con_faltante_y_otro_con_sobrante_en_orden(): void
    {
        // Creados fuera de orden: el archivo los ordena por fecha
        $t3 = $this->turno('2026-12-09 08:00:00', 10000);
        $this->venta($t3, '2026-12-09 09:00:00', ['efectivo' => 3000]);
        $this->cerrar($t3, 13250.5, '2026-12-09 18:00:00');   // esperado 13000 → sobra 250.50
        $t1 = $this->turno('2026-12-07 08:00:00', 10000);
        $this->venta($t1, '2026-12-07 09:00:00', ['efectivo' => 1500]);
        $this->cerrar($t1, 11500, '2026-12-07 18:00:00');     // exacto
        $t2 = $this->turno('2026-12-08 08:00:00', 10000);
        $this->venta($t2, '2026-12-08 09:00:00', ['efectivo' => 2000]);
        $this->cerrar($t2, 11500, '2026-12-08 18:00:00');     // esperado 12000 → faltan 500

        $this->assertSame('ok', $this->generar()['estado']);
        $xlsx = $this->leerXlsx($this->ruta());

        $this->assertSame([
            [$this->serial('2026-12-07'), '1500', '11500', '11500', 'EXACTO (₡0.00)'],
            [$this->serial('2026-12-08'), '2000', '12000', '11500', 'FALTANTE (₡500.00)'],
            [$this->serial('2026-12-09'), '3000', '13000', '13250.5', 'SOBRANTE (₡250.50)'],
        ], $this->filasDatos($xlsx));
        $this->assertSame('D4EDDA', substr($xlsx['celdas']['E4']['estilo']['relleno'], 2), 'EXACTO en verde');
        $this->assertSame('F8D7DA', substr($xlsx['celdas']['E5']['estilo']['relleno'], 2), 'FALTANTE en rojo');
        $this->assertSame('FFF3CD', substr($xlsx['celdas']['E6']['estilo']['relleno'], 2), 'SOBRANTE en amarillo');
        $this->assertSame(['TOTAL ACUMULADO', '6500'], [$xlsx['celdas']['A7']['valor'], $xlsx['celdas']['B7']['valor']]);
    }

    public function test_varios_turnos_el_mismo_dia_suman_en_una_sola_fila(): void
    {
        $dia = '2026-12-10';
        $t1 = $this->turno("{$dia} 06:00:00", 5000, 1);
        $this->venta($t1, "{$dia} 07:00:00", ['efectivo' => 1000]);
        $this->cerrar($t1, 5900, "{$dia} 10:00:00");          // faltan 100
        $t2 = $this->turno("{$dia} 10:30:00", 5000, 2);
        $this->venta($t2, "{$dia} 11:00:00", ['tarjeta' => 2500]);
        $this->cerrar($t2, 5100, "{$dia} 14:00:00");          // sobran 100
        $this->generar();
        $this->assertSame([[$this->serial($dia), '3500', '6000', '6000', 'EXACTO (₡0.00)']], $this->filasDatos($this->leerXlsx($this->ruta())),
            'Un faltante y un sobrante iguales dan una caja exacta; la apertura del turno 2 no se suma otra vez');

        $t3 = $this->turno("{$dia} 14:30:00", 5000, 3);
        $this->venta($t3, "{$dia} 15:00:00", ['efectivo' => 700.25]);
        $this->cerrar($t3, 5600, "{$dia} 20:00:00");          // faltan 100.25
        $this->generar();

        $filas = $this->filasDatos($this->leerXlsx($this->ruta()));
        $this->assertSame([[$this->serial($dia), '4200.25', '6700.25', '6600', 'FALTANTE (₡100.25)']], $filas, 'El tercer turno actualiza la misma fila');
    }

    public function test_turno_que_pasa_la_medianoche_queda_en_el_dia_de_apertura(): void
    {
        $t = $this->turno('2026-12-09 22:00:00', 1000);
        $this->venta($t, '2026-12-09 23:30:00', ['efectivo' => 100]);
        $this->venta($t, '2026-12-10 00:30:00', ['efectivo' => 200]);
        $this->cerrar($t, 1300, '2026-12-10 01:00:00');

        $this->generar();

        $this->assertSame([[$this->serial('2026-12-09'), '300', '1300', '1300', 'EXACTO (₡0.00)']], $this->filasDatos($this->leerXlsx($this->ruta())));
    }

    public function test_dia_sin_ventas_y_turno_abierto_que_todavia_no_cuenta(): void
    {
        $this->cerrar($this->turno('2026-12-09 08:00:00', 2000), 2000, '2026-12-09 18:00:00');
        $abierto = $this->turno('2026-12-10 08:00:00', 1000);
        $this->venta($abierto, '2026-12-10 09:00:00', ['efectivo' => 999]);

        $this->generar();

        $this->assertSame([[$this->serial('2026-12-09'), '0', '2000', '2000', 'EXACTO (₡0.00)']], $this->filasDatos($this->leerXlsx($this->ruta())));
    }

    public function test_anuladas_y_en_espera_no_cuentan_y_solo_el_efectivo_mueve_la_caja(): void
    {
        $cliente = Cliente::create(['nombre' => 'Doña Prueba']);
        $t = $this->turno('2026-12-10 08:00:00', 10000);
        $this->venta($t, '2026-12-10 09:00:00', ['efectivo' => 1000, 'sinpe' => 500, 'tarjeta' => 300]);   // mixta
        $this->venta($t, '2026-12-10 09:10:00', ['credito' => 2000], 'completada', $cliente);              // fiado
        $this->venta($t, '2026-12-10 09:20:00', ['tarjeta' => 800]);
        $this->venta($t, '2026-12-10 09:30:00', ['sinpe' => 400]);
        $this->venta($t, '2026-12-10 09:40:00', ['efectivo' => 5000], 'anulada');
        Venta::forceCreate(['numero_ticket' => 99, 'numero_dia' => 99, 'turno_id' => $t->id, 'usuario_id' => $this->admin->id, 'total' => 7000, 'estado' => 'en_espera']);
        $this->movimiento($t, 'entrada', 'efectivo', 600, '2026-12-10 10:00:00');
        $this->movimiento($t, 'salida', 'efectivo', 250, '2026-12-10 10:05:00');
        $this->movimiento($t, 'abono_cliente', 'efectivo', 700, '2026-12-10 10:10:00', $cliente);
        $this->movimiento($t, 'abono_cliente', 'tarjeta', 300, '2026-12-10 10:15:00', $cliente);
        $this->movimiento($t, 'abono_cliente', 'sinpe', 200, '2026-12-10 10:20:00', $cliente);
        $this->movimiento($t, 'prestamo_cliente', 'efectivo', 100, '2026-12-10 10:25:00', $cliente);
        // Esperado: 10000 + 1000 + 600 - 250 + 700 - 100 = 11950
        $this->cerrar($t, 11950, '2026-12-10 18:00:00');

        $this->generar();

        // Ventas: 1800 (mixta) + 2000 (fiado) + 800 + 400 = 5000; sin la anulada ni la de espera
        $this->assertSame([[$this->serial('2026-12-10'), '5000', '11950', '11950', 'EXACTO (₡0.00)']], $this->filasDatos($this->leerXlsx($this->ruta())));
        $this->assertSame(5000.0, (float) app(TurnoCajaService::class)->obtenerResumenTurno($t->fresh())['ventas_totales'], 'Mismo criterio que el corte de turno');
    }

    public function test_montos_grandes_con_centimos_y_diferencias_minimas_por_redondeo(): void
    {
        $t1 = $this->turno('2026-12-09 08:00:00', 0);
        $this->venta($t1, '2026-12-09 09:00:00', ['efectivo' => 9876543.21, 'tarjeta' => 1234567.89]);
        $this->cerrar($t1, 9876543.21, '2026-12-09 18:00:00');
        // Arqueo con una diferencia de punto flotante que no es real
        TurnoCaja::forceCreate(['usuario_id' => $this->admin->id, 'numero_dia' => 1, 'fecha_apertura' => '2026-12-10 08:00:00', 'fecha_cierre' => '2026-12-10 18:00:00',
            'estado' => 'cerrado', 'monto_inicial' => 0, 'total_efectivo_esperado' => 1000.0000001, 'total_efectivo_contado' => 999.9999999, 'diferencia_arqueo' => 0]);

        $this->generar();

        $filas = $this->filasDatos($this->leerXlsx($this->ruta()));
        $this->assertSame([$this->serial('2026-12-09'), '11111111.1', '9876543.21', '9876543.21', 'EXACTO (₡0.00)'], $filas[0]);
        $this->assertSame('EXACTO (₡0.00)', $filas[1][4], 'Una diferencia de 0.0000002 es una caja exacta');
        $this->assertSame('FALTANTE (₡1,234.56)', ExcelDiarioService::textoEstado('FALTANTE', -1234.56), 'Miles con formato');
    }

    // ------------------------------------------------------------ formato

    public function test_formato_igual_al_excel_de_panpos_con_colores_neutros(): void
    {
        $t = $this->turno('2026-12-10 08:00:00', 1000);
        $this->venta($t, '2026-12-10 09:00:00', ['efectivo' => 1234.5]);
        $this->cerrar($t, 3000, '2026-12-10 18:00:00');   // esperado 2234.50 → sobran 765.50
        Carbon::setTestNow('2026-12-10 18:05:00');

        $this->generar();

        $x = $this->leerXlsx($this->ruta());
        $c = $x['celdas'];
        $this->assertSame('Ventas_Diarias_CajaPOS', $x['hoja']);
        $this->assertSame(['A1:F1', 'A2:F2', 'C5:F5'], $x['combinadas']);
        // Fila 1: título blanco en negrita sobre azul oscuro neutro
        $this->assertSame('REGISTRO DIARIO DE VENTAS Y CAJA - CAJAPOS', $c['A1']['valor']);
        $this->assertSame(['negrita' => true, 'color' => 'FFFFFFFF'], ['negrita' => $c['A1']['estilo']['fuente']['negrita'], 'color' => $c['A1']['estilo']['fuente']['color']]);
        $this->assertSame('FF2F4F74', $c['A1']['estilo']['relleno']);
        $this->assertSame('center', $c['A1']['estilo']['alineacion']);
        // Fila 2: actualización, pequeña y centrada
        $this->assertSame('Última actualización automática: 10/12/2026 18:05', $c['A2']['valor']);
        $this->assertLessThan($c['A1']['estilo']['fuente']['tamano'], $c['A2']['estilo']['fuente']['tamano']);
        $this->assertSame('center', $c['A2']['estilo']['alineacion']);
        // Fila 3: encabezados
        $this->assertSame(ExcelDiarioService::ENCABEZADOS, array_map(fn ($l) => $c["{$l}3"]['valor'], ['A', 'B', 'C', 'D', 'E', 'F']));
        $this->assertTrue($c['A3']['estilo']['fuente']['negrita'] && $c['A3']['estilo']['borde'] && $c['A3']['estilo']['relleno'] !== '');
        // Datos: fecha dd/mm/aaaa, montos con ₡ y dos decimales, en negrita a la derecha
        $this->assertSame('dd/mm/yyyy', $c['A4']['estilo']['formato']);
        $this->assertSame('"₡"#,##0.00', $c['B4']['estilo']['formato']);
        $this->assertSame(['negrita' => true, 'alineacion' => 'right'], ['negrita' => $c['B4']['estilo']['fuente']['negrita'], 'alineacion' => $c['B4']['estilo']['alineacion']]);
        $this->assertSame('SOBRANTE (₡765.50)', $c['E4']['valor']);
        $this->assertSame(['FFFFF3CD', 'FF856404'], [$c['E4']['estilo']['relleno'], $c['E4']['estilo']['fuente']['color']], 'Amarillo con texto oscuro legible impreso');
        // Sin alerta entre turnos: la columna F queda vacía, con borde
        $this->assertSame('', $c['F4']['valor'] ?? '');
        $this->assertTrue($c['F4']['estilo']['borde']);
        // Total acumulado
        $this->assertSame(['TOTAL ACUMULADO', '1234.5'], [$c['A5']['valor'], $c['B5']['valor']]);
        $this->assertSame('"₡"#,##0.00', $c['B5']['estilo']['formato']);
        $this->assertSame('FFE2E8F0', $c['A5']['estilo']['relleno']);
        // Misma fuente en todo y anchos de columna fijos
        $this->assertSame('Segoe UI', $c['B4']['estilo']['fuente']['nombre']);
        $this->assertSame([1 => 20.0, 2 => 26.0, 3 => 22.0, 4 => 22.0, 5 => 30.0, 6 => 30.0], $x['anchos']);
        $this->assertStringNotContainsString('venta;', $x['xml'], 'Sin detalle de ventas individuales');
    }

    public function test_colores_rojo_y_verde_con_texto_en_contraste(): void
    {
        $t1 = $this->turno('2026-12-09 08:00:00', 1000);
        $this->cerrar($t1, 900, '2026-12-09 18:00:00');
        $t2 = $this->turno('2026-12-10 08:00:00', 1000);
        $this->cerrar($t2, 1000, '2026-12-10 18:00:00');

        $this->generar();

        $c = $this->leerXlsx($this->ruta())['celdas'];
        $this->assertSame(['FFF8D7DA', 'FF721C24', true], [$c['E4']['estilo']['relleno'], $c['E4']['estilo']['fuente']['color'], $c['E4']['estilo']['fuente']['negrita']]);
        $this->assertSame(['FFD4EDDA', 'FF155724', true], [$c['E5']['estilo']['relleno'], $c['E5']['estilo']['fuente']['color'], $c['E5']['estilo']['fuente']['negrita']]);
    }

    public function test_sin_turnos_cerrados_el_archivo_lo_dice_y_el_total_es_cero(): void
    {
        $this->turno('2026-12-10 08:00:00', 1000);   // abierto: no cuenta

        $this->generar();

        $x = $this->leerXlsx($this->ruta());
        $this->assertSame('Aún no hay turnos cerrados.', $x['celdas']['A4']['valor']);
        $this->assertContains('A4:F4', $x['combinadas']);
        $this->assertSame(['TOTAL ACUMULADO', '0'], [$x['celdas']['A5']['valor'], $x['celdas']['B5']['valor']]);
    }

    // ------------------------------------------------------------ robustez

    public function test_regenerar_dos_veces_da_el_mismo_contenido_sin_duplicados(): void
    {
        $t = $this->turno('2026-12-10 08:00:00', 1000);
        $this->venta($t, '2026-12-10 09:00:00', ['efectivo' => 500]);
        $this->cerrar($t, 1500, '2026-12-10 18:00:00');
        Carbon::setTestNow('2026-12-10 19:00:00');

        $this->generar();
        $primero = $this->leerXlsx($this->ruta())['xml'];
        $this->generar();
        $segundo = $this->leerXlsx($this->ruta())['xml'];

        $this->assertSame($primero, $segundo);
        $this->assertSame([ExcelDiarioService::ARCHIVO], array_map('basename', File::files($this->carpeta)), 'Ni duplicados ni temporales');
    }

    public function test_archivo_abierto_en_excel_no_pierde_datos_avisa_y_el_siguiente_cierre_lo_arregla(): void
    {
        File::ensureDirectoryExists($this->carpeta);
        // Simula el archivo bloqueado por Excel: no se puede reemplazar
        File::makeDirectory($this->ruta());
        $t = $this->turno('2026-12-10 08:00:00', 1000);
        $this->venta($t, '2026-12-10 09:00:00', ['efectivo' => 500]);
        $this->cerrar($t, 1500, '2026-12-10 18:00:00');
        Log::spy();

        $resultado = $this->generar();

        $this->assertSame('pendiente', $resultado['estado']);
        $pendiente = $this->carpeta.'/Ventas_Diarias_CajaPOS_pendiente.xlsx';
        $this->assertSame($pendiente, $resultado['ruta']);
        $this->assertSame('500', $this->leerXlsx($pendiente)['celdas']['B4']['valor'], 'Los datos quedan en el pendiente');
        Log::shouldHaveReceived('error')->withArgs(fn ($m) => str_contains($m, '¿está abierto en Excel?'))->once();
        // Aviso para el admin en Configuración
        $estado = json_decode(ConfiguracionSistema::where('clave', 'excel_diario_estado')->value('valor'), true);
        $this->assertSame('pendiente', $estado['estado']);
        $this->assertStringContainsString('cierre el archivo', $estado['mensaje']);

        // Excel se cerró: el siguiente intento lo reemplaza y el pendiente desaparece
        File::deleteDirectory($this->ruta());
        $this->assertSame('ok', $this->generar()['estado']);
        $this->assertFileExists($this->ruta());
        $this->assertFileDoesNotExist($pendiente);
        $this->assertSame('ok', json_decode(ConfiguracionSistema::where('clave', 'excel_diario_estado')->value('valor'), true)['estado']);
    }

    public function test_carpeta_inexistente_se_crea(): void
    {
        ConfiguracionSistema::where('clave', 'ruta_excel_diario')->update(['valor' => "{$this->carpeta}/nueva/sub"]);

        $resultado = $this->generar();

        $this->assertSame(['ok', "{$this->carpeta}/nueva/sub/".ExcelDiarioService::ARCHIVO], [$resultado['estado'], $resultado['ruta']]);
        $this->assertFileExists($resultado['ruta']);
    }

    public function test_carpeta_imposible_o_sin_permiso_usa_la_de_cajapos_y_avisa(): void
    {
        File::ensureDirectoryExists($this->carpeta);
        File::put("{$this->carpeta}/archivo.txt", 'x');
        $sinPermiso = "{$this->carpeta}/solo_lectura";
        File::makeDirectory($sinPermiso);
        chmod($sinPermiso, 0555);

        Log::spy();
        foreach (["{$this->carpeta}/archivo.txt/excel", $sinPermiso] as $carpeta) {
            ConfiguracionSistema::where('clave', 'ruta_excel_diario')->update(['valor' => $carpeta]);

            $resultado = $this->generar();

            $this->assertSame('aviso', $resultado['estado'], $carpeta);
            $this->assertSame(storage_path('app/reportes').'/'.ExcelDiarioService::ARCHIVO, $resultado['ruta']);
            $this->assertFileExists($resultado['ruta']);
            $this->assertStringContainsString('No se pudo usar la carpeta', $resultado['mensaje']);
        }
        Log::shouldHaveReceived('error')->twice();
        chmod($sinPermiso, 0755);
    }

    public function test_ruta_vacia_usa_la_carpeta_de_reportes(): void
    {
        ConfiguracionSistema::where('clave', 'ruta_excel_diario')->update(['valor' => '']);
        ConfiguracionSistema::updateOrCreate(['clave' => 'ruta_reportes_csv'], ['valor' => "{$this->carpeta}/reportes"]);
        $this->assertSame("{$this->carpeta}/reportes/".ExcelDiarioService::ARCHIVO, $this->generar()['ruta']);

        ConfiguracionSistema::where('clave', 'ruta_reportes_csv')->update(['valor' => '']);
        $this->assertSame(storage_path('app/reportes').'/'.ExcelDiarioService::ARCHIVO, $this->generar()['ruta']);
    }

    public function test_un_error_al_generar_queda_registrado_y_el_comando_no_se_cae(): void
    {
        $this->mock(ExcelDiarioService::class, function ($mock) {
            $mock->shouldReceive('generar')->andThrow(new \RuntimeException('disco lleno'));
            $mock->shouldReceive('registrarError')->once()->andReturn(['estado' => 'error', 'ruta' => '', 'mensaje' => 'No se pudo generar el Excel diario: disco lleno', 'fecha' => 'x']);
        });

        $this->artisan('cajapos:excel-diario')->assertExitCode(1);
    }

    public function test_registrar_error_deja_el_aviso_para_configuracion(): void
    {
        Log::spy();

        app(ExcelDiarioService::class)->registrarError(new \RuntimeException('disco lleno'));

        $estado = json_decode(ConfiguracionSistema::where('clave', 'excel_diario_estado')->value('valor'), true);
        $this->assertSame(['error', 'No se pudo generar el Excel diario: disco lleno'], [$estado['estado'], $estado['mensaje']]);
        Log::shouldHaveReceived('error')->once();
    }

    public function test_el_comando_genera_el_archivo(): void
    {
        $this->artisan('cajapos:excel-diario')->assertExitCode(0);

        $this->assertFileExists($this->ruta());
    }

    // ------------------------------------------------------------ cierre de turno

    public function test_el_cierre_lanza_el_excel_en_segundo_plano_y_responde_rapido(): void
    {
        Sanctum::actingAs($this->admin);
        $t = $this->turno(now()->subHour()->toDateTimeString(), 1000);
        for ($i = 0; $i < 50; $i++) {
            $this->venta($t, now()->toDateTimeString(), ['efectivo' => 100]);
        }
        $this->mock(ProcesoSegundoPlano::class, function ($mock) {
            $mock->shouldReceive('artisan')->once()->with('cajapos:respaldo', 'cierre_turno');
            $mock->shouldReceive('artisan')->once()->with('cajapos:excel-diario');
        });

        $inicio = microtime(true);
        $this->postJson("/api/turnos/{$t->id}/cerrar", ['total_efectivo_contado' => 6000])->assertStatus(200);

        $this->assertLessThan(1.0, microtime(true) - $inicio);
        $this->assertDirectoryDoesNotExist($this->carpeta, 'El Excel no se genera dentro de la petición');
    }

    public function test_si_no_se_puede_lanzar_el_excel_el_turno_igual_queda_cerrado(): void
    {
        Sanctum::actingAs($this->admin);
        $t = $this->turno(now()->subHour()->toDateTimeString(), 1000);
        $this->venta($t, now()->toDateTimeString(), ['efectivo' => 500]);
        $this->mock(ProcesoSegundoPlano::class, function ($mock) {
            $mock->shouldReceive('artisan')->with('cajapos:respaldo', 'cierre_turno');
            $mock->shouldReceive('artisan')->with('cajapos:excel-diario')->andThrow(new \RuntimeException('no se pudo lanzar'));
        });
        Log::spy();

        $this->postJson("/api/turnos/{$t->id}/cerrar", ['total_efectivo_contado' => 1500])
            ->assertStatus(200)->assertJsonPath('turno.estado', 'cerrado');

        $t->refresh();
        $this->assertSame(['cerrado', 1500.0, 0.0], [$t->estado, (float) $t->total_efectivo_esperado, (float) $t->diferencia_arqueo]);
        Log::shouldHaveReceived('error')->withArgs(fn ($m) => str_contains($m, 'Excel diario'))->once();
    }

    // ------------------------------------------------------------ configuración y permisos

    public function test_admin_regenera_y_cambia_la_carpeta_cajero_no_ni_por_la_api(): void
    {
        $cajero = Usuario::create(['nombre' => 'Caja', 'username' => 'caja', 'password' => '1234', 'rol' => 'cajero', 'activo' => true]);
        $this->mock(ProcesoSegundoPlano::class, fn ($mock) => $mock->shouldReceive('artisan')->once()->with('cajapos:excel-diario'));

        Sanctum::actingAs($cajero);
        $this->postJson('/api/sistema/excel-diario')->assertStatus(403);
        $this->putJson('/api/configuracion', ['configuraciones' => ['ruta_excel_diario' => '/tmp/otra']])->assertStatus(403);
        $this->assertSame($this->carpeta, ConfiguracionSistema::where('clave', 'ruta_excel_diario')->value('valor'));

        Sanctum::actingAs($this->admin);
        $this->postJson('/api/sistema/excel-diario')->assertStatus(202);
        $this->putJson('/api/configuracion', ['configuraciones' => ['ruta_excel_diario' => 'relativa']])
            ->assertStatus(422)->assertJsonValidationErrors('ruta_excel_diario');
        $this->putJson('/api/configuracion', ['configuraciones' => ['ruta_excel_diario' => "{$this->carpeta}/otra"]])->assertStatus(200);
        $this->assertSame("{$this->carpeta}/otra", ConfiguracionSistema::where('clave', 'ruta_excel_diario')->value('valor'));
        // El estado lo escribe solo el proceso: no se puede cambiar desde la pantalla
        $this->putJson('/api/configuracion', ['configuraciones' => ['excel_diario_estado' => 'falso']])->assertStatus(200);
        $this->assertSame('', ConfiguracionSistema::where('clave', 'excel_diario_estado')->value('valor'));
    }

    public function test_instalacion_nueva_asistente_y_primer_cierre_generan_el_excel(): void
    {
        // Base recién creada: migraciones + seeder, como la del instalador
        Usuario::query()->delete();
        $this->seed();
        $this->assertSame('', ConfiguracionSistema::where('clave', 'excel_diario_estado')->value('valor'), 'Instalación nueva: todavía sin aviso');
        $token = $this->postJson('/api/auth/login', ['username' => 'admin', 'password' => 'admin123'])->assertStatus(200)->json('token');
        $h = ['Authorization' => "Bearer {$token}"];
        $this->postJson('/api/sistema/asistente', ['nombre_negocio' => 'Pulpería', 'tema_color' => 'azul', 'ancho_papel_mm' => '80',
            'password' => 'nueva123', 'password_confirmation' => 'nueva123'], $h)->assertStatus(200);
        $turno = $this->postJson('/api/turnos/abrir', ['monto_inicial' => 5000], $h)->assertStatus(201)->json('id');
        $dep = $this->getJson('/api/departamentos', $h)->json('0.id');
        $prod = $this->postJson('/api/productos', ['departamento_id' => $dep, 'codigo_barras' => '1', 'nombre' => 'Pan', 'precio_compra' => 100, 'precio_venta' => 750, 'controlar_stock' => false], $h)->json('id');
        $this->postJson('/api/ventas', ['idempotency_key' => 'v1', 'turno_id' => $turno, 'estado' => 'completada', 'items' => [['producto_id' => $prod, 'cantidad' => 2]],
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 1500]]], $h)->assertStatus(201);
        $this->postJson("/api/turnos/{$turno}/cerrar", ['total_efectivo_contado' => 6500], $h)->assertStatus(200);

        // Lo que hace el proceso aparte que lanzó el cierre
        $this->artisan('cajapos:excel-diario')->assertExitCode(0);

        $filas = $this->filasDatos($this->leerXlsx($this->ruta()));
        $this->assertSame([[$this->serial(now()->toDateString()), '1500', '6500', '6500', 'EXACTO (₡0.00)']], $filas);
    }

    public function test_la_migracion_crea_las_claves_con_valor_por_defecto(): void
    {
        foreach (['ruta_excel_diario', 'excel_diario_estado'] as $clave) {
            $this->assertTrue(ConfiguracionSistema::where('clave', $clave)->exists(), $clave);
        }
        $this->assertSame('', ConfiguracionSistema::where('clave', 'excel_diario_estado')->value('valor'));
    }

    public function test_alerta_entre_turnos_va_en_su_columna_en_amarillo_sin_tocar_el_estado_de_caja(): void
    {
        $dia = '2026-12-10';
        $t1 = $this->turno("{$dia} 06:00:00", 5000, 1);
        $this->venta($t1, "{$dia} 07:00:00", ['efectivo' => 1000]);
        $this->cerrar($t1, 6000, "{$dia} 10:00:00");                 // exacto, deja 6 000
        $t2 = $this->turno("{$dia} 10:30:00", 5800, 2);               // el cajero entrante cuenta 5 800
        $t2->update(['diferencia_apertura' => -200]);
        $this->cerrar($t2, 5800, "{$dia} 14:00:00");                 // exacto respecto a su apertura
        $this->generar();

        $x = $this->leerXlsx($this->ruta());
        $c = $x['celdas'];
        $this->assertSame('Alerta entre turnos', $c['F3']['valor']);
        $this->assertSame([$this->serial($dia), '1000', '5800', '5800', 'EXACTO (₡0.00)'], $this->filasDatos($x)[0],
            'El faltante al abrir baja lo esperado pero no es faltante de caja');
        $this->assertSame('FALTÓ AL ABRIR (₡200.00)', $c['F4']['valor']);
        $this->assertSame(['FFFFF3CD', 'FF856404', true], [$c['F4']['estilo']['relleno'], $c['F4']['estilo']['fuente']['color'], $c['F4']['estilo']['fuente']['negrita']]);
        $this->assertSame('SOBRÓ AL ABRIR (₡0.50)', ExcelDiarioService::textoAlerta(0.5));
    }
}
