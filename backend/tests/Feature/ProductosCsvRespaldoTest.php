<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\Producto;
use App\Models\Usuario;
use App\Services\ProductosCsvService;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

/** Respaldo real (VACUUM INTO) antes de aplicar una importación. */
class ProductosCsvRespaldoTest extends TestCase
{
    // Sin transacción envolvente: SQLite no permite VACUUM dentro de una transacción
    use DatabaseMigrations;

    private string $almacen;

    protected function setUp(): void
    {
        parent::setUp();
        $this->almacen = storage_path('framework/testing/storage_'.uniqid());
        $this->app->useStoragePath($this->almacen);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->almacen);
        parent::tearDown();
    }

    public function test_aplicar_respalda_la_base_tal_como_estaba_antes_de_importar(): void
    {
        $admin = Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
        ConfiguracionSistema::create(['clave' => 'ruta_respaldo_local', 'valor' => $this->almacen.'/respaldos']);
        $servicio = app(ProductosCsvService::class);
        File::ensureDirectoryExists(dirname($servicio->rutaArchivoImportar()));
        File::put($servicio->rutaArchivoImportar(), implode(';', ProductosCsvService::ENCABEZADOS)."\n10;Pan;General;0;500;si;3;0;no;si\n");

        $tarea = $servicio->ejecutar('aplicar', $admin->id);

        $this->assertSame('listo', $tarea['estado']);
        $this->assertSame(1, Producto::count());
        $respaldo = $this->almacen.'/respaldos/'.$tarea['resultado']['respaldo'];
        $this->assertStringEndsWith('_importacion_csv.sqlite', $respaldo);
        $this->assertFileExists($respaldo);
        $copia = new \PDO('sqlite:'.$respaldo);
        $this->assertSame(0, (int) $copia->query('SELECT COUNT(*) FROM productos')->fetchColumn(), 'El respaldo es de antes de importar');
        $this->assertSame(1, (int) $copia->query('SELECT COUNT(*) FROM usuarios')->fetchColumn());
    }
}
