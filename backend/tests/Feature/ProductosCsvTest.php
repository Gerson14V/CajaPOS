<?php

namespace Tests\Feature;

use App\Models\Departamento;
use App\Models\MovimientoInventario;
use App\Models\Producto;
use App\Models\Usuario;
use App\Services\ProductosCsvService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class ProductosCsvTest extends TestCase
{
    use RefreshDatabase;

    private Usuario $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
    }

    private function servicio(): ProductosCsvService
    {
        return app(ProductosCsvService::class);
    }

    private function producto(string $codigo, string $nombre, Departamento $dep, array $extra = []): Producto
    {
        return Producto::create($extra + [
            'departamento_id' => $dep->id,
            'codigo_barras' => $codigo,
            'nombre' => $nombre,
            'precio_compra' => 800,
            'precio_venta' => 1250.5,
            'controlar_stock' => true,
            'stock_actual' => 10,
            'stock_minimo' => 2,
            'mostrar_boton_rapido' => false,
            'activo' => true,
        ]);
    }

    public function test_exportar_e_importar_ida_y_vuelta_no_pierde_datos(): void
    {
        $general = Departamento::create(['nombre' => 'General', 'activo' => true]);
        $this->producto('7441', 'Café "Tres Ríos"; 250 g', $general);
        $this->producto('0012', 'Pan de leche', $general, ['controlar_stock' => false, 'stock_actual' => 0, 'mostrar_boton_rapido' => true, 'activo' => false]);

        $csv = $this->servicio()->exportar();

        $this->assertStringStartsWith("\xEF\xBB\xBF" . implode(';', ProductosCsvService::ENCABEZADOS), $csv);
        $this->assertStringContainsString('1250,5', $csv);
        // Los ceros a la izquierda del código se conservan (va como texto)
        $this->assertStringContainsString("\n0012;", $csv);

        // Reimportar lo mismo no cambia nada
        $analisis = $this->servicio()->analizar($csv);
        $this->assertSame(['crear' => 0, 'actualizar' => 0, 'sin_cambios' => 2, 'errores' => 0], $analisis['resumen']);

        // Borrar el catálogo e importar el archivo lo recrea igual
        $antes = Producto::orderBy('codigo_barras')->get(['codigo_barras', 'nombre', 'precio_compra', 'precio_venta', 'controlar_stock', 'stock_actual', 'stock_minimo', 'mostrar_boton_rapido', 'activo'])->toArray();
        Producto::query()->delete();
        $this->servicio()->aplicar($csv, $this->admin->id);
        $despues = Producto::orderBy('codigo_barras')->get(['codigo_barras', 'nombre', 'precio_compra', 'precio_venta', 'controlar_stock', 'stock_actual', 'stock_minimo', 'mostrar_boton_rapido', 'activo'])->toArray();
        $this->assertSame($antes, $despues);
    }

    public function test_importar_actualiza_por_codigo_crea_departamentos_y_no_toca_existencias_actuales(): void
    {
        $general = Departamento::create(['nombre' => 'General', 'activo' => true]);
        $leche = $this->producto('100', 'Leche', $general);

        $csv = "\xEF\xBB\xBF" . implode(';', ProductosCsvService::ENCABEZADOS) . "\r\n"
            . "100;Leche entera;general;850;1.300,00;si;25;3;si;si\r\n"
            . "200;Galletas;Abarrotes;400;650;;7;;;\r\n"
            . "\r\n";

        $analisis = $this->servicio()->analizar($csv);
        $this->assertSame(['crear' => 1, 'actualizar' => 1, 'sin_cambios' => 0, 'errores' => 0], $analisis['resumen']);
        $this->assertSame(['Abarrotes'], $analisis['departamentos_nuevos']);
        $this->assertSame(['antes' => 1250.5, 'despues' => 1300.0], $analisis['filas'][0]['cambios']['precio_venta']);
        // Un CSV exportado horas antes no debe deshacer las ventas del día en el inventario
        $this->assertArrayNotHasKey('stock_actual', $analisis['filas'][0]['cambios']);
        // La vista previa no guarda nada
        $this->assertSame('Leche', $leche->fresh()->nombre);

        $this->servicio()->aplicar($csv, $this->admin->id);

        $leche->refresh();
        $this->assertSame('Leche entera', $leche->nombre);
        $this->assertEquals(1300, $leche->precio_venta);
        $this->assertSame(10, (int) $leche->stock_actual);
        $this->assertSame($general->id, $leche->departamento_id);

        $galletas = Producto::where('codigo_barras', '200')->firstOrFail();
        $this->assertSame('Abarrotes', $galletas->departamento->nombre);
        // Celdas vacías en un producto nuevo: valores por defecto
        $this->assertTrue((bool) $galletas->controlar_stock);
        $this->assertTrue((bool) $galletas->activo);
        $this->assertSame(7, (int) $galletas->stock_actual);

        // Solo el producto nuevo registra existencias en el kardex
        $this->assertFalse(MovimientoInventario::where('producto_id', $leche->id)->exists());
        $mov = MovimientoInventario::where('producto_id', $galletas->id)->firstOrFail();
        $this->assertSame([0, 7, 7], [(int) $mov->stock_anterior, (int) $mov->stock_nuevo, (int) $mov->cantidad]);
    }

    public function test_importar_csv_no_revierte_existencias_si_cambian_en_medio_de_la_actualizacion(): void
    {
        $general = Departamento::create(['nombre' => 'General', 'activo' => true]);
        $leche = $this->producto('100', 'Leche', $general, ['stock_actual' => 10]);

        $csv = implode(';', ProductosCsvService::ENCABEZADOS) . "\n"
            . "100;Leche fresca;General;800;1350;si;10;2;no;si\n";

        // Simula una venta concurrente que descuenta stock justo antes de actualizar el producto
        Producto::updating(function (Producto $p) use ($leche) {
            if ($p->id === $leche->id) {
                \Illuminate\Support\Facades\DB::table('productos')->where('id', $leche->id)->update(['stock_actual' => 8]);
            }
        });

        try {
            $this->servicio()->aplicar($csv, $this->admin->id);
        } finally {
            Producto::flushEventListeners();
        }

        $leche->refresh();
        $this->assertSame('Leche fresca', $leche->nombre);
        $this->assertSame(8, (int) $leche->stock_actual);
        $this->assertFalse(MovimientoInventario::where('producto_id', $leche->id)->exists());
    }

    public function test_vista_previa_muestra_errores_por_fila_y_no_se_aplica_nada(): void
    {
        $csv = implode(';', ProductosCsvService::ENCABEZADOS) . "\n"
            . "300;Arroz;General;500;abc;si;1,5;0;no;si\n"
            . "301;;General;500;900;talvez;5;0;no;si\n"
            . "300;Arroz repetido;General;500;900;si;5;0;no;si\n"
            . "302;Frijoles;General;500;900;si;5;0;no;si\n";

        $analisis = $this->servicio()->analizar($csv);

        $this->assertSame(3, $analisis['resumen']['errores']);
        $this->assertSame(1, $analisis['resumen']['crear']);
        [$arroz, $sinNombre, $repetido] = $analisis['filas'];
        $this->assertSame(2, $arroz['linea']);
        $this->assertStringContainsString('precio_venta', implode(' ', $arroz['errores']));
        $this->assertStringContainsString('stock_actual debe ser un número entero', implode(' ', $arroz['errores']));
        $this->assertStringContainsString('Falta nombre', implode(' ', $sinNombre['errores']));
        $this->assertStringContainsString('controlar_stock debe ser si o no', implode(' ', $sinNombre['errores']));
        $this->assertStringContainsString('línea 2', implode(' ', $repetido['errores']));

        try {
            $this->servicio()->aplicar($csv, $this->admin->id);
            $this->fail('Se esperaba un error de validación');
        } catch (ValidationException $e) {
            $this->assertArrayHasKey('archivo', $e->errors());
        }
        $this->assertSame(0, Producto::count());
        $this->assertSame(0, Departamento::count());
    }

    public function test_archivo_sin_las_columnas_esperadas_se_rechaza(): void
    {
        $this->expectException(ValidationException::class);
        $this->servicio()->analizar("codigo,nombre,precio\n1,Pan,500\n");
    }

    public function test_importar_a_un_departamento_eliminado_lo_reactiva(): void
    {
        // Departamento borrado desde la caja: queda inactivo y no aparece en las listas
        Departamento::create(['nombre' => 'Bebidas', 'activo' => false]);

        $csv = implode(';', ProductosCsvService::ENCABEZADOS) . "\n" . "700;Jugo;bebidas;300;600;si;5;1;no;si\n";
        $this->servicio()->aplicar($csv, $this->admin->id);

        $jugo = Producto::where('codigo_barras', '700')->firstOrFail();
        $this->assertSame('Bebidas', $jugo->departamento->nombre);
        $this->assertTrue((bool) $jugo->departamento->activo, 'El producto quedaría en un departamento que la caja no muestra');
        $this->assertSame(1, Departamento::count());
    }

    public function test_exportar_neutraliza_formulas_y_la_importacion_las_devuelve_igual(): void
    {
        $general = Departamento::create(['nombre' => 'General', 'activo' => true]);
        $this->producto('+506', '=HIPERVINCULO("http://x";"clic")', $general);
        $this->producto('-77', '@SUMA(A1)', $general);

        $csv = $this->servicio()->exportar();

        // Excel no ejecuta una celda que empieza con apóstrofo
        $this->assertStringContainsString("'+506;", $csv);
        $this->assertStringContainsString("\"'=HIPERVINCULO(", $csv);
        $this->assertStringContainsString("'-77;'@SUMA(A1);", $csv);
        $this->assertDoesNotMatchRegularExpression('/(^|;|")[=+\-@]/m', str_replace("\xEF\xBB\xBF", '', $csv));

        // Al importar se quita el apóstrofo: nada cambia
        $this->assertSame(['crear' => 0, 'actualizar' => 0, 'sin_cambios' => 2, 'errores' => 0], $this->servicio()->analizar($csv)['resumen']);
    }

    public function test_leer_numero_entiende_el_punto_de_miles(): void
    {
        // En Costa Rica "1.500" son mil quinientos colones, no uno y medio
        $this->assertSame(1500.0, \App\Services\CsvService::leerNumero('1.500'));
        $this->assertSame(12345678.0, \App\Services\CsvService::leerNumero('12.345.678'));
        $this->assertSame(1500.5, \App\Services\CsvService::leerNumero('1.500,50'));
        $this->assertSame(1500.5, \App\Services\CsvService::leerNumero('1,500.50'));
        $this->assertSame(1234567.89, \App\Services\CsvService::leerNumero('1,234,567.89'));
        $this->assertSame(0.5, \App\Services\CsvService::leerNumero('0.500'));
        $this->assertSame(1500.75, \App\Services\CsvService::leerNumero('1500.75'));
        $this->assertSame(2.5, \App\Services\CsvService::leerNumero('2.5'));
        $this->assertSame(1500.0, \App\Services\CsvService::leerNumero('₡1 500'));
        $this->assertNull(\App\Services\CsvService::leerNumero('abc'));
    }
}
