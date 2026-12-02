<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\Departamento;
use App\Models\Producto;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ClientesTest extends TestCase
{
    use RefreshDatabase;

    public function test_lista_de_clientes_trae_el_ultimo_movimiento_de_cada_uno(): void
    {
        Sanctum::actingAs(Usuario::create([
            'nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true,
        ]));
        $prod = Producto::create([
            'departamento_id' => Departamento::create(['nombre' => 'General'])->id,
            'codigo_barras' => '01', 'nombre' => 'Arroz 1 kg', 'precio_compra' => 500, 'precio_venta' => 700,
            'controlar_stock' => false, 'stock_actual' => 0, 'stock_minimo' => 0,
        ]);
        $ana = Cliente::create(['nombre' => 'Ana', 'saldo_deudor' => 0]);
        $beto = Cliente::create(['nombre' => 'Beto', 'saldo_deudor' => 0]);
        Cliente::create(['nombre' => 'Carla', 'saldo_deudor' => 0]);

        Carbon::setTestNow('2026-12-01 08:00:00');
        $turnoId = $this->postJson('/api/turnos/abrir', ['monto_inicial' => 5000])->assertStatus(201)->json('id');
        $fiar = fn (Cliente $c, string $clave) => $this->postJson('/api/ventas', [
            'idempotency_key' => $clave, 'turno_id' => $turnoId, 'cliente_id' => $c->id, 'estado' => 'completada',
            'items' => [['producto_id' => $prod->id, 'cantidad' => 2]],
            'pagos' => [['metodo_pago' => 'credito', 'monto' => 1400]],
        ])->assertStatus(201);

        $fiar($ana, 'fiado-ana');
        $fiar($beto, 'fiado-beto');

        // Después del fiado, Ana abona: su último movimiento es el abono
        Carbon::setTestNow('2026-12-01 09:30:00');
        $this->postJson("/api/clientes/{$ana->id}/operacion-credito", [
            'turno_id' => $turnoId, 'tipo' => 'abono_cliente', 'metodo_pago' => 'efectivo', 'monto' => 500, 'concepto' => 'Abono',
        ])->assertStatus(201);
        Carbon::setTestNow();

        $lista = collect($this->getJson('/api/clientes')->assertStatus(200)->json())->keyBy('nombre');

        $this->assertSame('abono', $lista['Ana']['ultimo_movimiento']['tipo']);
        $this->assertEquals(500, $lista['Ana']['ultimo_movimiento']['monto']);
        $this->assertSame('fiado', $lista['Beto']['ultimo_movimiento']['tipo']);
        $this->assertEquals(1400, $lista['Beto']['ultimo_movimiento']['monto']);
        $this->assertNull($lista['Carla']['ultimo_movimiento']);

        // El filtro de deuda se conserva
        $this->assertSame(['Ana', 'Beto'], collect($this->getJson('/api/clientes?con_deuda=1')->json())->pluck('nombre')->all());
    }
}
