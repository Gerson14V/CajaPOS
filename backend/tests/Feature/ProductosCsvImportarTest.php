<?php

namespace Tests\Feature;

use App\Models\Departamento;
use App\Models\MovimientoInventario;
use App\Models\Producto;
use App\Models\Usuario;
use App\Services\BackupService;
use App\Services\CsvService;
use App\Services\ProcesoSegundoPlano;
use App\Services\ProductosCsvService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Importar el catálogo desde cualquier sistema o Excel, y exportarlo en el formato de CajaPOS. */
class ProductosCsvImportarTest extends TestCase
{
    use RefreshDatabase;

    private Usuario $admin;

    private string $almacen;

    private const COLUMNAS = ['codigo_barras', 'nombre', 'departamento', 'precio_compra', 'precio_venta',
        'controlar_stock', 'stock_actual', 'stock_minimo', 'mostrar_boton_rapido', 'activo'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->almacen = storage_path('framework/testing/storage_'.uniqid());
        $this->app->useStoragePath($this->almacen);
        $this->admin = Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->almacen);
        parent::tearDown();
    }

    private function servicio(): ProductosCsvService
    {
        return app(ProductosCsvService::class);
    }

    private function producto(string $codigo, string $nombre, Departamento $dep, array $extra = []): Producto
    {
        return Producto::create($extra + [
            'departamento_id' => $dep->id, 'codigo_barras' => $codigo, 'nombre' => $nombre,
            'precio_compra' => 800, 'precio_venta' => 1250.5, 'controlar_stock' => true,
            'stock_actual' => 10, 'stock_minimo' => 2, 'mostrar_boton_rapido' => false, 'activo' => true,
        ]);
    }

    /** Asignación por posición: ['codigo_barras' => 0, 'nombre' => 1, ...] */
    private function config(array $asignacion, bool $encabezado = true): array
    {
        return ['encabezado' => $encabezado, 'asignacion' => $asignacion];
    }

    private function catalogo(): array
    {
        return Producto::with('departamento')->orderBy('codigo_barras')->get()->map(fn (Producto $p) => [
            $p->codigo_barras, $p->nombre, $p->departamento->nombre, (float) $p->precio_compra, (float) $p->precio_venta,
            (bool) $p->controlar_stock, (int) $p->stock_actual, (int) $p->stock_minimo, (bool) $p->mostrar_boton_rapido, (bool) $p->activo,
        ])->all();
    }

    // ---------------------------------------------------------------- Exportar

    public function test_exportar_catalogo_vacio_trae_solo_los_titulos(): void
    {
        $csv = $this->servicio()->exportar();

        $this->assertSame("\xEF\xBB\xBF".implode(';', self::COLUMNAS)."\n", $csv);
    }

    public function test_exportar_un_producto_en_el_formato_de_cajapos(): void
    {
        $this->producto('7441', 'Pan', Departamento::create(['nombre' => 'General']));

        $lineas = explode("\n", trim($this->servicio()->exportar()));

        $this->assertCount(2, $lineas);
        $this->assertSame('7441;Pan;General;800;1250,5;si;10;2;no;si', $lineas[1]);
    }

    public function test_exportar_textos_raros_e_inactivos_y_reimportar_no_cambia_nada(): void
    {
        $raro = Departamento::create(['nombre' => 'Bebidas; frías "premium"']);
        $formula = Departamento::create(['nombre' => '=Dulces', 'activo' => false]);
        $this->producto('001', 'Café "Tres Ríos"; 250 g', $raro);
        $this->producto('002', "Piña\ncon salto de línea", $raro, ['activo' => false]);
        $this->producto('003', 'Ñame, añejo', $formula, ['controlar_stock' => false, 'stock_actual' => 0]);
        $this->producto('+504', '@Arroba', $raro, ['mostrar_boton_rapido' => true]);
        $this->producto('-9', '-Negativo', $raro);
        $antes = $this->catalogo();

        $csv = $this->servicio()->exportar();
        $this->assertDoesNotMatchRegularExpression('/(^|;|")[=+\-@]/m', str_replace("\xEF\xBB\xBF", '', $csv));

        $this->assertSame(['crear' => 0, 'actualizar' => 0, 'sin_cambios' => 5, 'errores' => 0], $this->servicio()->analizar($csv)['resumen']);

        // Catálogo borrado: el archivo lo recrea idéntico (departamentos incluidos)
        MovimientoInventario::query()->delete();
        Producto::query()->delete();
        Departamento::query()->delete();
        $this->servicio()->aplicar($csv, $this->admin->id);
        $this->assertSame($antes, $this->catalogo());
    }

    public function test_exportar_e_importar_miles_de_productos(): void
    {
        $dep = Departamento::create(['nombre' => 'General']);
        $filas = [];
        for ($i = 1; $i <= 3000; $i++) {
            $filas[] = ['departamento_id' => $dep->id, 'codigo_barras' => (string) (100000 + $i), 'nombre' => "Producto {$i}",
                'precio_compra' => $i, 'precio_venta' => $i * 1.5, 'controlar_stock' => true, 'stock_actual' => $i % 50,
                'stock_minimo' => 1, 'mostrar_boton_rapido' => false, 'activo' => true, 'created_at' => now(), 'updated_at' => now()];
        }
        foreach (array_chunk($filas, 500) as $lote) {
            Producto::insert($lote);
        }

        $csv = $this->servicio()->exportar();

        $this->assertSame(3001, substr_count($csv, "\n"));
        $this->assertSame(3000, $this->servicio()->analizar($csv)['resumen']['sin_cambios']);
    }

    // ---------------------------------------------------------------- Formatos

    public function test_reconoce_separador_punto_y_coma_coma_y_tabulacion(): void
    {
        foreach ([';' => 'punto y coma', ',' => 'coma', "\t" => 'tabulación'] as $sep => $nombre) {
            $csv = implode($sep, self::COLUMNAS)."\n".implode($sep, ['10', 'Pan', 'General', '100', '500', 'si', '3', '0', 'no', 'si'])."\n";

            $analisis = $this->servicio()->analizar($csv);

            $this->assertSame($nombre, $analisis['deteccion']['separador']);
            $this->assertSame(1, $analisis['resumen']['crear'], "Separador {$nombre}");
            $this->assertSame(500.0, $analisis['filas'][0]['valores']['precio_venta']);
        }
    }

    public function test_coma_decimal_no_se_confunde_con_separador(): void
    {
        $csv = "codigo;nombre;precio\n10;Pan;1500,50\n11;Queso, tierno;2000,75\n";

        $deteccion = $this->servicio()->detectar($csv);

        $this->assertSame('punto y coma', $deteccion['separador']);
        $this->assertCount(3, $deteccion['columnas']);
    }

    public function test_reconoce_utf8_con_y_sin_bom_windows_1252_y_utf16(): void
    {
        $texto = "Código;Descripción;Precio\n10;Café Ñandú;500\n";
        $casos = [
            'UTF-8' => $texto,
            'UTF-8 con BOM' => "\xEF\xBB\xBF".$texto,
            'Windows-1252' => mb_convert_encoding($texto, 'Windows-1252', 'UTF-8'),
            'UTF-16' => "\xFF\xFE".mb_convert_encoding($texto, 'UTF-16LE', 'UTF-8'),
        ];
        foreach ($casos as $codificacion => $contenido) {
            $deteccion = $this->servicio()->detectar($contenido);
            $this->assertSame($codificacion, $deteccion['codificacion']);
            $this->assertSame('Descripción', $deteccion['columnas'][1]['titulo'], $codificacion);
            $this->assertSame('Café Ñandú', $deteccion['columnas'][1]['muestra'][0], $codificacion);
        }
    }

    public function test_detecta_si_la_primera_fila_es_encabezado(): void
    {
        $this->assertTrue($this->servicio()->detectar("Artículo;Precio\nPan;500\n")['encabezado']);
        $this->assertTrue($this->servicio()->detectar("Nombre comercial;Valor\nPan;500\n")['encabezado'], 'Texto sobre números');
        $sin = $this->servicio()->detectar("7441;Pan;500\n7442;Queso;900\n");
        $this->assertFalse($sin['encabezado']);
        $this->assertSame('Columna 1', $sin['columnas'][0]['titulo']);
        $this->assertSame(['7441', '7442'], array_slice($sin['columnas'][0]['muestra'], 0, 2));
    }

    public function test_archivo_sin_encabezado_se_importa_con_asignacion(): void
    {
        $csv = "7441;Pan;500\n7442;Queso;900\n";

        $analisis = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2], false));

        $this->assertSame(2, $analisis['resumen']['crear']);
        $this->assertSame(1, $analisis['filas'][0]['linea']);
        // Lo elegido por el admin manda: sin títulos, las columnas se llaman por su número
        $this->assertSame('Columna 2', $analisis['deteccion']['columnas'][1]['titulo']);
        $this->assertSame(['Pan', 'Queso'], array_slice($analisis['deteccion']['columnas'][1]['muestra'], 0, 2));
    }

    public function test_columnas_de_cajapos_en_otro_orden_y_columnas_de_mas(): void
    {
        $titulos = array_reverse(self::COLUMNAS);
        array_splice($titulos, 3, 0, ['notas']);
        $valores = array_reverse(['10', 'Pan', 'General', '100', '500', 'si', '3', '0', 'no', 'si']);
        array_splice($valores, 3, 0, ['no importa']);

        $analisis = $this->servicio()->analizar(implode(';', $titulos)."\n".implode(';', $valores)."\n");

        $this->assertSame('cajapos', $analisis['deteccion']['formato']);
        $this->assertSame(['codigo_barras' => '10', 'nombre' => 'Pan', 'departamento' => 'General', 'precio_compra' => 100.0, 'precio_venta' => 500.0,
            'stock_actual' => 3, 'stock_minimo' => 0, 'controlar_stock' => true, 'mostrar_boton_rapido' => false, 'activo' => true], $analisis['filas'][0]['valores']);
    }

    public function test_filas_vacias_espacios_de_sobra_y_finales_de_linea(): void
    {
        foreach (["\r\n" => 'Windows', "\n" => 'Linux', "\r" => 'Mac'] as $fin => $nombre) {
            $csv = '  Código ; Nombre ;Precio  '.$fin.$fin.'  10 ;  Pan dulce  ; 500 '.$fin.' ; ; '.$fin.'11;Queso;900'.$fin;

            $analisis = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]));

            $this->assertSame(2, $analisis['resumen']['crear'], $nombre);
            $this->assertSame('Pan dulce', $analisis['filas'][0]['valores']['nombre'], $nombre);
            $this->assertSame([3, 5], array_column($analisis['filas'], 'linea'), "Número de fila como en Excel ({$nombre})");
        }
    }

    public function test_celdas_con_saltos_de_linea_entre_comillas(): void
    {
        $csv = "codigo;nombre;precio\n10;\"Pan\nde la casa\";500\n11;Queso;900\n";

        $analisis = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]));

        $this->assertSame(2, $analisis['resumen']['crear']);
        $this->assertSame("Pan\nde la casa", $analisis['filas'][0]['valores']['nombre']);
    }

    // ---------------------------------------------------------------- Asignación de columnas

    public function test_sugiere_columnas_por_nombres_comunes(): void
    {
        $csv = "Código de barras;Descripción del artículo;Categoría;Costo unitario;Precio de venta ₡;Existencia;Mínimo;Notas\n1;Pan;Panes;100;200;5;1;x\n";

        $deteccion = $this->servicio()->detectar($csv);

        $this->assertNull($deteccion['formato']);
        $this->assertSame([
            'codigo_barras' => 0, 'nombre' => 1, 'departamento' => 2, 'precio_compra' => 3, 'precio_venta' => 4,
            'controlar_stock' => null, 'stock_actual' => 5, 'stock_minimo' => 6, 'mostrar_boton_rapido' => null, 'activo' => null,
        ], $deteccion['asignacion']);
    }

    public function test_sugiere_columnas_de_otro_sistema_en_ingles_y_titulos_largos(): void
    {
        $deteccion = $this->servicio()->detectar("SKU,Item,Price,Cost,Cantidad en bodega,Familia\nA1,Pan,500,300,4,Panes\n");

        $this->assertSame(0, $deteccion['asignacion']['codigo_barras']);
        $this->assertSame(1, $deteccion['asignacion']['nombre']);
        $this->assertSame(4, $deteccion['asignacion']['stock_actual']);
        $this->assertSame(5, $deteccion['asignacion']['departamento']);
        $this->assertNull($deteccion['asignacion']['precio_venta'], '"Price" en inglés no se adivina: se asigna a mano');
    }

    public function test_reconoce_formato_de_panpos(): void
    {
        $csv = "id,departamento_id,codigo_barras,nombre,precio_compra,precio_venta,controlar_stock,stock_actual,stock_minimo,mostrar_boton_rapido,activo,created_at,updated_at\n"
            ."1,3,7441,Pan,100,200,1,5,1,0,1,2026-01-01,2026-01-01\n";

        $analisis = $this->servicio()->analizar($csv);

        $this->assertSame('panpos', $analisis['deteccion']['formato']);
        $this->assertNull($analisis['deteccion']['asignacion']['departamento']);
        $this->assertSame(['General'], $analisis['departamentos_nuevos'], 'El departamento_id de PanPOS no sirve aquí');
        $this->assertSame(5, $analisis['filas'][0]['valores']['stock_actual']);
    }

    public function test_campos_no_asignados_toman_valores_por_defecto(): void
    {
        $csv = "codigo;nombre;precio\n10;Pan;500\n";

        $analisis = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]));

        $this->assertSame(['codigo_barras' => '10', 'nombre' => 'Pan', 'departamento' => 'General', 'precio_compra' => 0.0, 'precio_venta' => 500.0,
            'stock_actual' => 0, 'stock_minimo' => 0, 'controlar_stock' => false, 'mostrar_boton_rapido' => false, 'activo' => true], $analisis['filas'][0]['valores']);

        // Con columna de existencias, se controlan
        $conStock = $this->servicio()->analizar("codigo;nombre;precio;existencia\n10;Pan;500;4\n", $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2, 'stock_actual' => 3]));
        $this->assertTrue($conStock['filas'][0]['valores']['controlar_stock']);
    }

    public function test_producto_existente_no_cambia_de_departamento_si_el_archivo_no_lo_trae(): void
    {
        $bebidas = Departamento::create(['nombre' => 'Bebidas']);
        $this->producto('10', 'Jugo', $bebidas);

        $analisis = $this->servicio()->analizar("codigo;nombre;precio\n10;Jugo;1300\n", $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]));

        $this->assertSame(['precio_venta'], array_keys($analisis['filas'][0]['cambios']));
        $this->assertSame([], $analisis['departamentos_nuevos']);
    }

    public function test_asignacion_invalida_se_rechaza(): void
    {
        $csv = "codigo;nombre;precio\n10;Pan;500\n";
        $casos = [
            'falta obligatorio' => ['codigo_barras' => 0, 'nombre' => 1],
            'columna repetida' => ['codigo_barras' => 0, 'nombre' => 0, 'precio_venta' => 2],
            'columna inexistente' => ['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 9],
        ];
        foreach ($casos as $caso => $asignacion) {
            try {
                $this->servicio()->analizar($csv, $this->config($asignacion));
                $this->fail("Se esperaba error: {$caso}");
            } catch (ValidationException $e) {
                $this->assertArrayHasKey('asignacion', $e->errors(), $caso);
            }
        }
    }

    // ---------------------------------------------------------------- Datos

    public function test_codigos_vacios_duplicados_y_existentes(): void
    {
        $this->producto('20', 'Leche', Departamento::create(['nombre' => 'General']));
        $csv = "codigo;nombre;precio\n;Sin código;500\n10;Pan;500\n10;Pan repetido;600\n20;Leche entera;900\n";

        $analisis = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]));

        [$vacio, $pan, $repetido, $leche] = $analisis['filas'];
        $this->assertContains('Falta codigo_barras.', $vacio['errores']);
        $this->assertSame('crear', $pan['accion']);
        $this->assertStringContainsString('línea 3', implode(' ', $repetido['errores']));
        $this->assertSame('actualizar', $leche['accion']);
    }

    public function test_precios_en_cualquier_formato(): void
    {
        $csv = "codigo;nombre;costo;precio\n1;A;;1500\n2;B;1.000;1.500,50\n3;C;0,25;\"1,500.50\"\n4;D;0;0,50\n5;E;-5;500\n6;F;1;abc\n7;G;1;\n8;H;1;-1\n";

        $filas = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_compra' => 2, 'precio_venta' => 3]))['filas'];

        $this->assertSame([0.0, 1500.0], [$filas[0]['valores']['precio_compra'], $filas[0]['valores']['precio_venta']]);
        $this->assertSame([1000.0, 1500.5], [$filas[1]['valores']['precio_compra'], $filas[1]['valores']['precio_venta']]);
        $this->assertSame([0.25, 1500.5], [$filas[2]['valores']['precio_compra'], $filas[2]['valores']['precio_venta']]);
        $this->assertSame(0.5, $filas[3]['valores']['precio_venta']);
        $this->assertStringContainsString('precio_compra debe ser un número de 0 o más', implode(' ', $filas[4]['errores']));
        $this->assertStringContainsString('precio_venta debe ser un número', implode(' ', $filas[5]['errores']));
        $this->assertContains('Falta precio_venta.', $filas[6]['errores']);
        $this->assertNotEmpty($filas[7]['errores']);
    }

    public function test_existencias_con_decimales_negativas_y_vacias(): void
    {
        $this->producto('9', 'Existente', Departamento::create(['nombre' => 'General']));
        $csv = "codigo;nombre;precio;existencia\n1;A;500;2,5\n2;B;500;-3\n3;C;500;\n4;D;500;1.000\n9;Existente;500;7,5\n";

        $filas = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2, 'stock_actual' => 3]))['filas'];

        $this->assertStringContainsString('stock_actual debe ser un número entero', implode(' ', $filas[0]['errores']));
        $this->assertStringContainsString('stock_actual debe ser un número entero', implode(' ', $filas[1]['errores']));
        $this->assertSame(0, $filas[2]['valores']['stock_actual']);
        $this->assertSame(1000, $filas[3]['valores']['stock_actual']);
        // En un producto que ya existe las existencias no se importan: solo un aviso
        $this->assertSame([], $filas[4]['errores']);
        $this->assertSame(10, $filas[4]['valores']['stock_actual']);
        $this->assertStringContainsString('no se aplican porque el producto ya existe', implode(' ', $filas[4]['avisos']));
    }

    public function test_departamentos_nuevos_y_existentes_sin_importar_mayusculas_ni_tildes(): void
    {
        Departamento::create(['nombre' => 'Lácteos']);
        $csv = "codigo;nombre;precio;categoria\n1;Leche;500;LACTEOS\n2;Queso;900;lácteos\n3;Pan;300;Panadería\n4;Bollo;300;panaderia\n5;Sin;300;\n";

        $analisis = $this->servicio()->analizar($csv, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2, 'departamento' => 3]));

        $this->assertSame(['Panadería', 'General'], $analisis['departamentos_nuevos']);
        $this->assertSame('Lácteos', $analisis['filas'][0]['valores']['departamento']);
        $this->assertStringContainsString('Se creará el departamento "Panadería"', implode(' ', $analisis['filas'][2]['avisos']));
        $this->assertStringContainsString('Sin departamento', implode(' ', $analisis['filas'][4]['avisos']));

        $this->servicio()->aplicar($csv, $this->admin->id, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2, 'departamento' => 3]));
        $this->assertSame(['General', 'Lácteos', 'Panadería'], Departamento::orderBy('nombre')->pluck('nombre')->all());
        $this->assertSame('Panadería', Producto::where('codigo_barras', '4')->first()->departamento->nombre);
    }

    public function test_archivos_vacios_o_que_no_son_csv_se_rechazan_con_un_mensaje_claro(): void
    {
        $casos = [
            'vacío' => ['', 'vacío'],
            'solo espacios' => ["  \n\n", 'vacío'],
            'solo encabezado' => [implode(';', self::COLUMNAS)."\n", 'no tiene productos'],
            'binario' => ["\x00\x01\x02binario\x00", 'no es un CSV'],
            'excel' => ["PK\x03\x04resto del zip", 'Excel'],
            'una sola columna' => ["solo\nuna\ncolumna\n", 'No se encontraron columnas'],
        ];
        foreach ($casos as $caso => [$contenido, $mensaje]) {
            try {
                $this->servicio()->analizar($contenido);
                $this->fail("Se esperaba error: {$caso}");
            } catch (ValidationException $e) {
                $this->assertStringContainsString($mensaje, $e->errors()['archivo'][0], $caso);
            }
        }
    }

    public function test_archivo_enorme_se_analiza_y_aplica_completo(): void
    {
        $lineas = ['Código,Descripción,Precio,Existencia,Categoría'];
        for ($i = 1; $i <= 5000; $i++) {
            $lineas[] = "P{$i},Producto número {$i},".($i * 10).','.($i % 20).',Categoría '.($i % 7);
        }
        $csv = implode("\r\n", $lineas);
        $config = $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2, 'stock_actual' => 3, 'departamento' => 4]);

        $resultado = $this->servicio()->aplicar($csv, $this->admin->id, $config);

        $this->assertSame(5000, $resultado['crear']);
        $this->assertSame(7, $resultado['departamentos_nuevos']);
        $this->assertSame(5000, Producto::count());
        $this->assertSame(19, (int) Producto::where('codigo_barras', 'P4999')->value('stock_actual'));
    }

    // ---------------------------------------------------------------- Integridad

    public function test_una_fila_con_error_impide_aplicar_todo(): void
    {
        $csv = "codigo;nombre;precio;categoria\n1;Bien;500;Nueva\n2;Mal;abc;Nueva\n";

        try {
            $this->servicio()->aplicar($csv, $this->admin->id, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2, 'departamento' => 3]));
            $this->fail('Se esperaba un error');
        } catch (ValidationException) {
        }

        $this->assertSame(0, Producto::count());
        $this->assertSame(0, Departamento::count());
    }

    public function test_error_a_mitad_de_aplicar_deshace_todo(): void
    {
        $this->producto('2', 'Segundo', Departamento::create(['nombre' => 'General']));
        $csv = "codigo;nombre;precio;categoria\n1;Primero;500;Nueva\n2;Segundo cambiado;600;General\n";
        // Los nuevos se guardan antes que las actualizaciones: el fallo llega con el nuevo ya insertado
        Producto::updating(function () {
            throw new \RuntimeException('Fallo simulado');
        });

        try {
            $this->servicio()->aplicar($csv, $this->admin->id, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2, 'departamento' => 3]));
            $this->fail('Se esperaba el fallo');
        } catch (\RuntimeException) {
        } finally {
            Producto::flushEventListeners();
        }

        $this->assertSame(['2'], Producto::pluck('codigo_barras')->all(), 'El producto nuevo tampoco debe quedar');
        $this->assertSame('Segundo', Producto::first()->nombre);
        $this->assertFalse(Departamento::where('nombre', 'Nueva')->exists());
        $this->assertFalse(MovimientoInventario::exists());
    }

    public function test_productos_existentes_se_actualizan_sin_ajustes_de_existencias(): void
    {
        $leche = $this->producto('20', 'Leche', Departamento::create(['nombre' => 'General']));
        $csv = "codigo;nombre;costo;precio;existencia\n20;Leche entera;900;1400;99\n";

        $resultado = $this->servicio()->aplicar($csv, $this->admin->id, $this->config(['codigo_barras' => 0, 'nombre' => 1, 'precio_compra' => 2, 'precio_venta' => 3, 'stock_actual' => 4]));

        $leche->refresh();
        $this->assertSame(['Leche entera', 900.0, 1400.0, 10], [$leche->nombre, (float) $leche->precio_compra, (float) $leche->precio_venta, (int) $leche->stock_actual]);
        $this->assertFalse(MovimientoInventario::exists());
        $this->assertSame(1, $resultado['actualizar']);
    }

    // ---------------------------------------------------------------- Flujo de la pantalla

    public function test_archivo_ajeno_pide_asignar_columnas_y_luego_se_importa_con_respaldo_previo(): void
    {
        Sanctum::actingAs($this->admin);
        $archivo = UploadedFile::fake()->createWithContent('otro.csv', "Código,Descripción,Precio,Existencia\n7441,Pan casero,500,8\n7442,Queso,1500,2\n");
        $this->post('/api/productos-csv/subir', ['archivo' => $archivo], ['Accept' => 'application/json'])->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar'])->assertExitCode(0);

        $tarea = $this->getJson('/api/productos-csv/tarea')
            ->assertJsonPath('tarea.estado', 'listo')
            ->assertJsonPath('tarea.resultado.requiere_asignacion', true)
            ->assertJsonPath('tarea.resultado.deteccion.separador', 'coma')
            ->assertJsonPath('tarea.resultado.deteccion.asignacion.precio_venta', 2)
            ->json('tarea.resultado');
        // Sin revisar la asignación no se puede aplicar
        $this->postJson('/api/productos-csv/aplicar')->assertStatus(422);

        $asignacion = $tarea['deteccion']['asignacion'];
        $this->postJson('/api/productos-csv/analizar', ['encabezado' => true, 'asignacion' => $asignacion])->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar'])->assertExitCode(0);
        $this->getJson('/api/productos-csv/tarea')->assertJsonPath('tarea.resultado.resumen.crear', 2);

        // El respaldo se hace antes de tocar el catálogo
        $this->mock(BackupService::class, function ($mock) {
            $mock->shouldReceive('ejecutar')->once()->with('importacion_csv')->andReturnUsing(function () {
                $this->assertSame(0, Producto::count(), 'El respaldo debe ser anterior a la importación');

                return ['archivo' => 'cajapos_2026-12-08_10-00-00_importacion_csv.sqlite', 'ruta_local' => 'x', 'copiado_usb' => false];
            });
        });
        $this->postJson('/api/productos-csv/aplicar')->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'aplicar', 'usuario' => $this->admin->id])->assertExitCode(0);

        $this->getJson('/api/productos-csv/tarea')
            ->assertJsonPath('tarea.resultado.crear', 2)
            ->assertJsonPath('tarea.resultado.omitidos', 0)
            ->assertJsonPath('tarea.resultado.departamentos_nuevos', 1)
            ->assertJsonPath('tarea.resultado.respaldo', 'cajapos_2026-12-08_10-00-00_importacion_csv.sqlite');
        $this->assertSame(8, (int) Producto::where('codigo_barras', '7441')->value('stock_actual'));
        $this->assertFileDoesNotExist(storage_path('app/importaciones/asignacion.json'));
    }

    public function test_si_falla_el_respaldo_se_importa_igual_y_se_avisa(): void
    {
        Sanctum::actingAs($this->admin);
        $archivo = UploadedFile::fake()->createWithContent('p.csv', implode(';', self::COLUMNAS)."\n10;Pan;General;0;500;si;1;0;no;si\n");
        $this->post('/api/productos-csv/subir', ['archivo' => $archivo], ['Accept' => 'application/json']);
        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar']);
        $this->mock(BackupService::class, fn ($mock) => $mock->shouldReceive('ejecutar')->once()->andReturn(['error' => 'Disco lleno']));

        $this->postJson('/api/productos-csv/aplicar')->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'aplicar', 'usuario' => $this->admin->id])->assertExitCode(0);

        $this->getJson('/api/productos-csv/tarea')->assertJsonPath('tarea.resultado.respaldo_error', 'Disco lleno');
        $this->assertSame(1, Producto::count());
    }

    public function test_subir_otro_archivo_olvida_la_asignacion_anterior(): void
    {
        Sanctum::actingAs($this->admin);
        $subir = fn (string $contenido) => $this->post('/api/productos-csv/subir', ['archivo' => UploadedFile::fake()->createWithContent('p.csv', $contenido)], ['Accept' => 'application/json']);
        $subir("a;b;c\n1;Pan;500\n");
        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar']);
        $this->postJson('/api/productos-csv/analizar', ['encabezado' => true, 'asignacion' => ['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]])->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar']);
        $this->assertFileExists(storage_path('app/importaciones/asignacion.json'));

        $subir("x;y;z\n2;Queso;900\n")->assertStatus(202);

        $this->assertFileDoesNotExist(storage_path('app/importaciones/asignacion.json'));
    }

    public function test_asignar_columnas_valida_la_peticion(): void
    {
        Sanctum::actingAs($this->admin);
        // Sin archivo subido
        $this->postJson('/api/productos-csv/analizar', ['encabezado' => true, 'asignacion' => ['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]])
            ->assertStatus(422)->assertJsonValidationErrors('archivo');

        $this->post('/api/productos-csv/subir', ['archivo' => UploadedFile::fake()->createWithContent('p.csv', "a;b;c\n1;Pan;500\n")], ['Accept' => 'application/json']);
        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar']);
        $this->postJson('/api/productos-csv/analizar', ['encabezado' => true, 'asignacion' => ['codigo_barras' => 0]])
            ->assertStatus(422)->assertJsonValidationErrors('asignacion');
        $this->postJson('/api/productos-csv/analizar', ['encabezado' => 'quizas', 'asignacion' => ['codigo_barras' => 'x']])
            ->assertStatus(422)->assertJsonValidationErrors(['encabezado', 'asignacion.codigo_barras']);
    }

    public function test_archivo_mayor_a_5_mb_se_rechaza_al_subir(): void
    {
        Sanctum::actingAs($this->admin);
        $grande = UploadedFile::fake()->createWithContent('grande.csv', str_repeat("1;Producto;500\n", 400000));

        $this->post('/api/productos-csv/subir', ['archivo' => $grande], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonValidationErrors('archivo');
    }

    public function test_cajero_no_puede_exportar_ni_importar_por_ningun_camino(): void
    {
        $this->mock(ProcesoSegundoPlano::class, fn ($mock) => $mock->shouldNotReceive('artisan'));
        Sanctum::actingAs(Usuario::create(['nombre' => 'Caja', 'username' => 'caja', 'password' => '1234', 'rol' => 'cajero', 'activo' => true]));
        $archivo = UploadedFile::fake()->createWithContent('p.csv', "a;b;c\n1;Pan;500\n");

        $this->getJson('/api/productos-csv/tarea')->assertStatus(403);
        $this->postJson('/api/productos-csv/exportar')->assertStatus(403);
        $this->post('/api/productos-csv/subir', ['archivo' => $archivo], ['Accept' => 'application/json'])->assertStatus(403);
        $this->postJson('/api/productos-csv/analizar', ['encabezado' => true, 'asignacion' => ['codigo_barras' => 0, 'nombre' => 1, 'precio_venta' => 2]])->assertStatus(403);
        $this->postJson('/api/productos-csv/aplicar')->assertStatus(403);
        $this->assertSame(0, Producto::count());
    }

    public function test_leer_numero_con_formatos_de_otros_sistemas(): void
    {
        $this->assertSame(0.5, CsvService::leerNumero('0,50'));
        $this->assertSame(-5.0, CsvService::leerNumero('-5'));
        $this->assertSame(1500.0, CsvService::leerNumero('1500'));
        $this->assertNull(CsvService::leerNumero(''));
    }
}
