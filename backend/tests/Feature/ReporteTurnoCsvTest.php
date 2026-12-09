<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\MovimientoCaja;
use App\Models\PagoVenta;
use App\Models\TurnoCaja;
use App\Models\Usuario;
use App\Models\Venta;
use App\Services\ProcesoSegundoPlano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ReporteTurnoCsvTest extends TestCase
{
    use RefreshDatabase;

    private Usuario $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]);
    }

    public function test_cierre_de_turno_regenera_el_reporte_del_dia_en_segundo_plano(): void
    {
        $carpeta = storage_path('framework/testing/reportes_'.uniqid());
        ConfiguracionSistema::create(['clave' => 'ruta_reportes_csv', 'valor' => $carpeta]);
        Sanctum::actingAs($this->admin);
        $turno = TurnoCaja::create(['usuario_id' => $this->admin->id, 'numero_dia' => 1, 'fecha_apertura' => '2026-12-02 08:00:00', 'monto_inicial' => 0, 'estado' => 'abierto']);
        $venta = Venta::forceCreate(['numero_ticket' => 1, 'numero_dia' => 1, 'turno_id' => $turno->id, 'usuario_id' => $this->admin->id, 'total' => 3000, 'estado' => 'completada']);
        PagoVenta::forceCreate(['venta_id' => $venta->id, 'metodo_pago' => 'efectivo', 'monto' => 2000]);
        PagoVenta::forceCreate(['venta_id' => $venta->id, 'metodo_pago' => 'sinpe', 'monto' => 1000]);
        Venta::forceCreate(['numero_ticket' => 2, 'numero_dia' => 2, 'turno_id' => $turno->id, 'usuario_id' => $this->admin->id, 'total' => 500, 'estado' => 'en_espera']);
        MovimientoCaja::create(['turno_id' => $turno->id, 'usuario_id' => $this->admin->id, 'tipo' => 'salida', 'metodo_pago' => 'efectivo', 'monto' => 1500.75, 'concepto' => 'Pago de hielo']);

        // El cierre solo lanza el proceso (las pruebas no lanzan procesos reales)
        $this->mock(ProcesoSegundoPlano::class, function ($mock) use ($turno) {
            $mock->shouldReceive('artisan')->once()->with('cajapos:respaldo', 'cierre_turno');
            $mock->shouldReceive('artisan')->once()->with('cajapos:reporte-turno', (string) $turno->id);
        });
        $this->postJson("/api/turnos/{$turno->id}/cerrar", ['total_efectivo_contado' => 500])->assertStatus(200);
        $this->assertDirectoryDoesNotExist($carpeta, 'El reporte no se genera dentro de la petición del cierre');

        // Lo que haría ese proceso
        try {
            $this->artisan('cajapos:reporte-turno', ['turno' => $turno->id])->assertExitCode(0);
            $lineas = explode("\n", trim(File::get("{$carpeta}/reporte_2026-12-02.csv")));
            $this->assertFileDoesNotExist("{$carpeta}/turno_2026-12-02_1.csv");
        } finally {
            File::deleteDirectory($carpeta);
        }

        $this->assertSame("\xEF\xBB\xBFturno;tipo;numero;fecha;hora;usuario;cliente;concepto;estado;total;efectivo;tarjeta;sinpe;credito", $lineas[0]);
        // El ticket que quedó en espera se descarta al cerrar: no es una venta y no aparece
        $this->assertCount(3, $lineas);
        $this->assertStringStartsWith('1;venta;1;', $lineas[1]);
        $this->assertStringEndsWith(';completada;3000;2000;0;1000;0', $lineas[1]);
        $this->assertStringStartsWith('1;salida;', $lineas[2]);
        // fputcsv pone comillas a los textos con espacios: es CSV válido
        $this->assertStringEndsWith(';"Pago de hielo";;1500,75;1500,75;0;0;0', $lineas[2]);
    }
}
