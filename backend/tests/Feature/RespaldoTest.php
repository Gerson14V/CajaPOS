<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\TurnoCaja;
use App\Models\Usuario;
use App\Services\BackupService;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class RespaldoTest extends TestCase
{
    // Sin transacción envolvente: SQLite no permite VACUUM dentro de una transacción
    use DatabaseMigrations;

    private string $carpeta;

    protected function setUp(): void
    {
        parent::setUp();
        $this->carpeta = storage_path('framework/testing/respaldos_'.uniqid());
        ConfiguracionSistema::create(['clave' => 'ruta_respaldo_local', 'valor' => $this->carpeta]);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->carpeta);
        File::deleteDirectory($this->carpeta.'_usb');
        parent::tearDown();
    }

    private function admin(): Usuario
    {
        return Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
    }

    public function test_rota_respaldos_aunque_la_ruta_tenga_corchetes(): void
    {
        // glob() trata [ ] como patrón y no encontraba nada: los respaldos crecían sin límite
        $dir = $this->carpeta.'/Respaldos [caja]';
        ConfiguracionSistema::where('clave', 'ruta_respaldo_local')->update(['valor' => $dir]);
        File::makeDirectory($dir, 0755, true);
        for ($i = 1; $i <= 31; $i++) {
            $viejo = "{$dir}/cajapos_2020-01-".sprintf('%02d', $i).'_08-00-00_cierre_turno.sqlite';
            File::put($viejo, 'viejo');
            touch($viejo, strtotime('2020-01-01') + $i * 86400);
        }

        $this->artisan('cajapos:respaldo', ['motivo' => 'manual'])->assertExitCode(0);

        $this->assertCount(30, preg_grep('/^cajapos_.*\.sqlite$/', scandir($dir)));
        $this->assertFileDoesNotExist("{$dir}/cajapos_2020-01-01_08-00-00_cierre_turno.sqlite");
    }

    public function test_comando_copia_la_base_a_local_y_usb_y_conserva_los_ultimos_30(): void
    {
        File::makeDirectory($this->carpeta.'_usb', 0755, true);
        ConfiguracionSistema::create(['clave' => 'ruta_respaldo_usb', 'valor' => $this->carpeta.'_usb']);
        // 32 respaldos viejos en cada carpeta: al sumar uno nuevo deben quedar 30
        File::makeDirectory($this->carpeta, 0755, true);
        foreach ([$this->carpeta, $this->carpeta.'_usb'] as $dir) {
            for ($i = 1; $i <= 32; $i++) {
                $fecha = strtotime('2020-01-01 08:00:00') + ($i - 1) * 86400;
                $viejo = "{$dir}/cajapos_".date('Y-m-d_H-i-s', $fecha).'_cierre_turno.sqlite';
                File::put($viejo, 'viejo');
                touch($viejo, $fecha);
            }
        }

        $this->artisan('cajapos:respaldo', ['motivo' => 'manual'])->assertExitCode(0);

        foreach ([$this->carpeta, $this->carpeta.'_usb'] as $dir) {
            $archivos = glob("{$dir}/cajapos_*.sqlite");
            $this->assertCount(30, $archivos);
            $this->assertFileDoesNotExist("{$dir}/cajapos_2020-01-01_08-00-00_cierre_turno.sqlite");
            $this->assertFileDoesNotExist("{$dir}/cajapos_2020-01-03_08-00-00_cierre_turno.sqlite");
            $this->assertFileExists("{$dir}/cajapos_2020-01-04_08-00-00_cierre_turno.sqlite");
        }

        $ultimo = json_decode(ConfiguracionSistema::where('clave', 'ultimo_respaldo')->value('valor'), true);
        $this->assertSame('manual', $ultimo['motivo']);
        $this->assertTrue($ultimo['copiado_usb']);
        $this->assertStringStartsWith('SQLite format 3', File::get($ultimo['ruta_local']));
    }

    public function test_si_falla_queda_registrado_el_error(): void
    {
        // Una carpeta de respaldos que en realidad es un archivo
        File::ensureDirectoryExists(dirname($this->carpeta));
        File::put($this->carpeta, 'no soy carpeta');

        try {
            $this->artisan('cajapos:respaldo', ['motivo' => 'manual'])->assertExitCode(1);
        } finally {
            File::delete($this->carpeta);
        }

        $ultimo = json_decode(ConfiguracionSistema::where('clave', 'ultimo_respaldo')->value('valor'), true);
        $this->assertArrayHasKey('error', $ultimo);
    }

    public function test_cierre_de_turno_y_boton_manual_lanzan_el_respaldo_en_segundo_plano(): void
    {
        $admin = $this->admin();
        Sanctum::actingAs($admin);
        $turno = TurnoCaja::create(['usuario_id' => $admin->id, 'fecha_apertura' => now(), 'monto_inicial' => 0, 'estado' => 'abierto']);

        $this->mock(BackupService::class, function ($mock) {
            $mock->shouldReceive('lanzarEnSegundoPlano')->once()->with('cierre_turno');
            $mock->shouldReceive('lanzarEnSegundoPlano')->once()->with('manual');
        });

        $this->postJson("/api/turnos/{$turno->id}/cerrar", ['total_efectivo_contado' => 0])->assertStatus(200);
        $this->postJson('/api/sistema/backup')->assertStatus(202);
        // La respuesta no espera el respaldo: nada se copió dentro de la petición
        $this->assertDirectoryDoesNotExist($this->carpeta);
    }

    public function test_respaldo_diario_se_lanza_una_sola_vez_por_dia(): void
    {
        Sanctum::actingAs($this->admin());

        $this->postJson('/api/sistema/respaldo-diario')->assertJsonPath('respaldo_diario', true);

        ConfiguracionSistema::create(['clave' => 'ultimo_respaldo_diario', 'valor' => now()->toDateString()]);
        $this->postJson('/api/sistema/respaldo-diario')->assertJsonPath('respaldo_diario', false);
    }

    public function test_dos_respaldos_en_el_mismo_segundo_no_se_pisan(): void
    {
        $this->travelTo(now()->startOfSecond());
        $servicio = app(BackupService::class);

        $primero = $servicio->ejecutar('cierre_turno');
        $segundo = $servicio->ejecutar('cierre_turno');

        $this->assertArrayNotHasKey('error', $segundo);
        $this->assertNotSame($primero['ruta_local'], $segundo['ruta_local']);
        $this->assertCount(2, glob("{$this->carpeta}/cajapos_*.sqlite"));
    }

    public function test_respaldo_crea_subcarpeta_en_usb_si_unidad_esta_montada_y_omite_si_no(): void
    {
        // Unidad USB montada, pero el usuario aún no creó la subcarpeta Respaldos_CajaPOS
        $usbMontada = $this->carpeta.'_usb';
        File::makeDirectory($usbMontada, 0755, true);
        $subcarpeta = $usbMontada.'/Respaldos_CajaPOS';
        ConfiguracionSistema::create(['clave' => 'ruta_respaldo_usb', 'valor' => $subcarpeta]);

        $resultado = app(BackupService::class)->ejecutar('manual');
        $this->assertTrue($resultado['copiado_usb']);
        $this->assertDirectoryExists($subcarpeta);
        $this->assertCount(1, glob("{$subcarpeta}/cajapos_*.sqlite"));
        $this->assertCount(0, glob("{$subcarpeta}/*.tmp"));

        // Unidad USB desconectada (carpeta padre no existe): no crea directorios falsos y no falla el respaldo local
        $usbDesconectada = $this->carpeta.'_no_montada/Respaldos_CajaPOS';
        ConfiguracionSistema::where('clave', 'ruta_respaldo_usb')->update(['valor' => $usbDesconectada]);

        $resultado2 = app(BackupService::class)->ejecutar('manual');
        $this->assertArrayNotHasKey('error', $resultado2);
        $this->assertFalse($resultado2['copiado_usb']);
        $this->assertDirectoryDoesNotExist($usbDesconectada);
    }
}
