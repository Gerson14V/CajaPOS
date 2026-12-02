<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\Departamento;
use App\Models\Producto;
use App\Models\Usuario;
use App\Services\ProcesoSegundoPlano;
use App\Services\ProductosCsvService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Flujo de la pantalla: cada acción lanza el proceso aparte y luego se consulta su estado. */
class ProductosCsvTareaTest extends TestCase
{
    use RefreshDatabase;

    private string $almacen;

    private Usuario $admin;

    protected function setUp(): void
    {
        parent::setUp();
        // Carpeta de storage propia: la prueba no toca los archivos del equipo
        $this->almacen = storage_path('framework/testing/storage_' . uniqid());
        $this->app->useStoragePath($this->almacen);
        $this->admin = Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
        Sanctum::actingAs($this->admin);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->almacen);
        parent::tearDown();
    }

    private function archivo(string $filas): UploadedFile
    {
        return UploadedFile::fake()->createWithContent('productos.csv', implode(';', ProductosCsvService::ENCABEZADOS) . "\n" . $filas);
    }

    public function test_subir_revisar_y_aplicar_en_procesos_aparte(): void
    {
        $this->mock(ProcesoSegundoPlano::class, function ($mock) {
            $mock->shouldReceive('artisan')->once()->with('cajapos:productos-csv', 'analizar');
            $mock->shouldReceive('artisan')->once()->with('cajapos:productos-csv', 'aplicar', (string) $this->admin->id);
        });

        $this->post('/api/productos-csv/subir', ['archivo' => $this->archivo("500;Azúcar;Abarrotes;700;950;si;8;2;no;si\n")], ['Accept' => 'application/json'])
            ->assertStatus(202)
            ->assertJsonPath('tarea.estado', 'en_proceso');

        // Mientras corre no se puede empezar otra
        $this->post('/api/productos-csv/subir', ['archivo' => $this->archivo('')], ['Accept' => 'application/json'])
            ->assertStatus(422);

        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar'])->assertExitCode(0);
        $this->getJson('/api/productos-csv/tarea')
            ->assertJsonPath('tarea.estado', 'listo')
            ->assertJsonPath('tarea.resultado.resumen.crear', 1)
            ->assertJsonPath('tarea.resultado.departamentos_nuevos.0', 'Abarrotes');
        $this->assertSame(0, Producto::count());

        $this->postJson('/api/productos-csv/aplicar')->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'aplicar', 'usuario' => $this->admin->id])->assertExitCode(0);

        $this->getJson('/api/productos-csv/tarea')->assertJsonPath('tarea.estado', 'listo')->assertJsonPath('tarea.resultado.crear', 1);
        $this->assertSame('Azúcar', Producto::where('codigo_barras', '500')->value('nombre'));
        $this->assertTrue(Departamento::where('nombre', 'Abarrotes')->exists());
        // El archivo importado no se queda guardado
        $this->assertFileDoesNotExist(storage_path('app/importaciones/productos.csv'));
    }

    public function test_no_se_puede_aplicar_una_vista_previa_con_errores(): void
    {
        $this->post('/api/productos-csv/subir', ['archivo' => $this->archivo("501;Sal;General;abc;300;si;1;0;no;si\n")], ['Accept' => 'application/json'])
            ->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'analizar'])->assertExitCode(0);
        $this->getJson('/api/productos-csv/tarea')->assertJsonPath('tarea.resultado.resumen.errores', 1);

        $this->postJson('/api/productos-csv/aplicar')->assertStatus(422)->assertJsonValidationErrors('archivo');
        $this->assertSame(0, Producto::count());
    }

    public function test_exportar_guarda_el_catalogo_en_la_carpeta_de_reportes(): void
    {
        $carpeta = $this->almacen . '/reportes_prueba';
        ConfiguracionSistema::create(['clave' => 'ruta_reportes_csv', 'valor' => $carpeta]);
        $dep = Departamento::create(['nombre' => 'General', 'activo' => true]);
        Producto::create(['departamento_id' => $dep->id, 'codigo_barras' => '1', 'nombre' => 'Pan', 'precio_compra' => 0, 'precio_venta' => 500, 'controlar_stock' => false]);

        $this->postJson('/api/productos-csv/exportar')->assertStatus(202);
        $this->artisan('cajapos:productos-csv', ['accion' => 'exportar'])->assertExitCode(0);

        $ruta = $this->getJson('/api/productos-csv/tarea')->assertJsonPath('tarea.estado', 'listo')->json('tarea.resultado.ruta');
        $this->assertStringStartsWith($carpeta, $ruta);
        $this->assertStringContainsString("\n1;Pan;General;0;500;no;", File::get($ruta));
    }

    public function test_cajero_no_puede_usar_productos_csv(): void
    {
        Sanctum::actingAs(Usuario::create(['nombre' => 'Caja', 'username' => 'caja', 'password' => '1234', 'rol' => 'cajero', 'activo' => true]));

        $this->postJson('/api/productos-csv/exportar')->assertStatus(403);
        $this->getJson('/api/productos-csv/tarea')->assertStatus(403);
    }
}
