<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\Departamento;
use App\Models\MovimientoInventario;
use App\Models\Producto;
use App\Models\Usuario;
use App\Models\Venta;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Flujos de caja que mueven existencias o deudas: anular, ticket en espera, abonos y préstamos. */
class FlujosCajaTest extends TestCase
{
    use RefreshDatabase;

    private Producto $prod;

    private int $turnoId;

    protected function setUp(): void
    {
        parent::setUp();
        Sanctum::actingAs(Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => '1234', 'rol' => 'admin', 'activo' => true]));
        $dep = Departamento::create(['nombre' => 'General']);
        $this->prod = Producto::create([
            'departamento_id' => $dep->id, 'codigo_barras' => '10', 'nombre' => 'Refresco',
            'precio_compra' => 500, 'precio_venta' => 1000, 'controlar_stock' => true, 'stock_actual' => 10, 'stock_minimo' => 0,
        ]);
        $this->turnoId = $this->postJson('/api/turnos/abrir', ['monto_inicial' => 5000])->assertStatus(201)->json('id');
    }

    private function venta(array $extra = [], int $cantidad = 2): array
    {
        return $this->postJson('/api/ventas', $extra + [
            'idempotency_key' => uniqid('v', true),
            'turno_id' => $this->turnoId,
            'estado' => 'completada',
            'items' => [['producto_id' => $this->prod->id, 'cantidad' => $cantidad]],
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 1000 * $cantidad]],
        ])->assertStatus(201)->json();
    }

    public function test_anular_venta_devuelve_existencias_y_la_deuda_del_fiado(): void
    {
        $cliente = Cliente::create(['nombre' => 'Ana']);
        $venta = $this->venta([
            'cliente_id' => $cliente->id,
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 500], ['metodo_pago' => 'credito', 'monto' => 1500]],
        ]);
        $this->assertSame(8, (int) $this->prod->fresh()->stock_actual);
        $this->assertEquals(1500, $cliente->fresh()->saldo_deudor);

        $this->postJson("/api/ventas/{$venta['id']}/anular", ['motivo_anulacion' => 'Error de cobro'])
            ->assertStatus(200)
            ->assertJsonPath('estado', 'anulada')
            ->assertJsonPath('productos_actualizados.0.stock_actual', 10)
            ->assertJsonPath('cliente_actualizado.saldo_deudor', 0);

        // No se puede anular dos veces (las existencias no se devuelven de nuevo)
        $this->postJson("/api/ventas/{$venta['id']}/anular", ['motivo_anulacion' => 'Otra vez'])->assertStatus(422);
        $this->assertSame(10, (int) $this->prod->fresh()->stock_actual);
        $this->assertSame(2, MovimientoInventario::where('producto_id', $this->prod->id)->count());
    }

    public function test_ticket_en_espera_no_descuenta_hasta_cobrarse_y_conserva_su_numero(): void
    {
        $espera = $this->postJson('/api/ventas', [
            'idempotency_key' => 'espera-1',
            'turno_id' => $this->turnoId,
            'estado' => 'en_espera',
            'items' => [['producto_id' => $this->prod->id, 'cantidad' => 3]],
        ])->assertStatus(201)->json();
        $this->assertSame(10, (int) $this->prod->fresh()->stock_actual);

        // Al recuperarlo se cobra con otro carrito (se quitó un artículo)
        $cobrada = $this->venta(['venta_en_espera_id' => $espera['id']], 2);

        $this->assertSame($espera['id'], $cobrada['id']);
        $this->assertSame($espera['numero_ticket'], $cobrada['numero_ticket']);
        $this->assertSame('completada', $cobrada['estado']);
        $this->assertCount(1, $cobrada['detalles']);
        $this->assertSame(2, $cobrada['detalles'][0]['cantidad']);
        $this->assertSame(8, (int) $this->prod->fresh()->stock_actual);
        $this->assertSame(1, Venta::count());

        // Ya no está en espera: no se puede cobrar de nuevo
        $this->postJson('/api/ventas', [
            'idempotency_key' => uniqid('v', true), 'turno_id' => $this->turnoId, 'estado' => 'completada',
            'venta_en_espera_id' => $espera['id'],
            'items' => [['producto_id' => $this->prod->id, 'cantidad' => 1]],
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 1000]],
        ])->assertStatus(422)->assertJsonValidationErrors('venta_en_espera_id');
    }

    public function test_mismo_producto_en_dos_lineas_no_supera_las_existencias(): void
    {
        $this->postJson('/api/ventas', [
            'idempotency_key' => 'doble', 'turno_id' => $this->turnoId, 'estado' => 'completada',
            'items' => [['producto_id' => $this->prod->id, 'cantidad' => 6], ['producto_id' => $this->prod->id, 'cantidad' => 5]],
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 11000]],
        ])->assertStatus(422)->assertJsonValidationErrors('items');

        $this->assertSame(10, (int) $this->prod->fresh()->stock_actual);
        $this->assertSame(0, Venta::count());
    }

    public function test_pagos_que_no_cuadran_o_fiado_sin_cliente_no_guardan_nada(): void
    {
        $base = ['turno_id' => $this->turnoId, 'estado' => 'completada', 'items' => [['producto_id' => $this->prod->id, 'cantidad' => 1]]];

        $this->postJson('/api/ventas', $base + ['idempotency_key' => 'a', 'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 900]]])
            ->assertStatus(422)->assertJsonValidationErrors('pagos');
        $this->postJson('/api/ventas', $base + ['idempotency_key' => 'b', 'pagos' => [['metodo_pago' => 'credito', 'monto' => 1000]]])
            ->assertStatus(422)->assertJsonValidationErrors('cliente_id');

        $this->assertSame(0, Venta::count());
        $this->assertSame(10, (int) $this->prod->fresh()->stock_actual);
    }

    public function test_prestamo_y_abono_mueven_la_deuda_y_la_gaveta(): void
    {
        $cliente = Cliente::create(['nombre' => 'Luis']);
        $operar = fn (string $tipo, float $monto) => $this->postJson("/api/clientes/{$cliente->id}/operacion-credito", [
            'idempotency_key' => uniqid($tipo, true), 'turno_id' => $this->turnoId, 'tipo' => $tipo,
            'metodo_pago' => 'efectivo', 'monto' => $monto, 'concepto' => 'Prueba',
        ]);

        // Préstamo mayor al efectivo de la gaveta (fondo 5000): rechazado
        $operar('prestamo_cliente', 6000)->assertStatus(422)->assertJsonValidationErrors('monto');

        $operar('prestamo_cliente', 3000)->assertStatus(201)->assertJsonPath('cliente.saldo_deudor', '3000.00');
        $operar('abono_cliente', 4000)->assertStatus(422)->assertJsonValidationErrors('monto');
        $operar('abono_cliente', 1000)->assertStatus(201)->assertJsonPath('cliente.saldo_deudor', '2000.00');

        // Gaveta: 5000 - 3000 + 1000
        $this->getJson("/api/turnos/{$this->turnoId}/efectivo")->assertJsonPath('efectivo_disponible', 3000);
    }

    public function test_no_se_vende_ni_anula_con_el_turno_cerrado(): void
    {
        $venta = $this->venta();
        $this->postJson("/api/turnos/{$this->turnoId}/cerrar", ['total_efectivo_contado' => 7000])
            ->assertStatus(200)
            ->assertJsonPath('turno.diferencia_arqueo', '0.00');

        $this->postJson('/api/ventas', [
            'idempotency_key' => 'tarde', 'turno_id' => $this->turnoId, 'estado' => 'completada',
            'items' => [['producto_id' => $this->prod->id, 'cantidad' => 1]],
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 1000]],
        ])->assertStatus(422)->assertJsonValidationErrors('turno_id');
        $this->postJson("/api/ventas/{$venta['id']}/anular", ['motivo_anulacion' => 'Tarde'])->assertStatus(422);
        $this->assertSame(8, (int) $this->prod->fresh()->stock_actual);
    }

    public function test_tickets_en_espera_descartados_al_cerrar_no_cuentan_como_anulaciones(): void
    {
        $venta = $this->venta();
        $this->postJson("/api/ventas/{$venta['id']}/anular", ['motivo_anulacion' => 'Error'])->assertStatus(200);
        $this->postJson('/api/ventas', [
            'idempotency_key' => 'espera', 'turno_id' => $this->turnoId, 'estado' => 'en_espera',
            'items' => [['producto_id' => $this->prod->id, 'cantidad' => 3]],
        ])->assertStatus(201);
        $this->postJson("/api/turnos/{$this->turnoId}/cerrar", ['total_efectivo_contado' => 5000])->assertStatus(200);

        // Nunca se cobró: no es una venta anulada y no debe inflar el monto anulado del corte
        $this->getJson("/api/turnos/{$this->turnoId}/resumen")
            ->assertJsonPath('anulaciones.cantidad', 1)
            ->assertJsonPath('anulaciones.monto_total_anulado', 2000);
        $hoy = now()->toDateString();
        $this->getJson("/api/reportes/ventas-periodo?desde={$hoy}&hasta={$hoy}")
            ->assertJsonPath('anulaciones.cantidad', 1);
    }

    public function test_no_se_puede_anular_fiado_que_ya_tiene_abonos(): void
    {
        $cliente = Cliente::create(['nombre' => 'Ana']);
        $operar = fn (string $tipo, float $monto) => $this->postJson("/api/clientes/{$cliente->id}/operacion-credito", [
            'idempotency_key' => uniqid($tipo, true), 'turno_id' => $this->turnoId, 'tipo' => $tipo,
            'metodo_pago' => 'efectivo', 'monto' => $monto, 'concepto' => 'Prueba',
        ])->assertStatus(201)->json('cliente.saldo_deudor');
        $fiar = fn () => $this->venta(['cliente_id' => $cliente->id, 'pagos' => [['metodo_pago' => 'credito', 'monto' => 1000]]], 1);

        // Fiado abonado parcialmente: no se puede anular (dejaría saldo negativo oculto)
        $venta1 = $fiar();
        $this->assertSame('600.00', $operar('abono_cliente', 400));
        $this->postJson("/api/ventas/{$venta1['id']}/anular", ['motivo_anulacion' => 'Devolución'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('venta');
        $this->assertSame('600.00', (string) $cliente->fresh()->saldo_deudor);
        $this->assertSame(9, (int) $this->prod->fresh()->stock_actual);

        // Fiado saldado completamente: tampoco se puede anular
        $this->assertSame('0.00', $operar('abono_cliente', 600));
        $this->postJson("/api/ventas/{$venta1['id']}/anular", ['motivo_anulacion' => 'Devolución'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('venta');

        // Un fiado nuevo del mismo cliente (sin abonos encima) sí se puede anular normalmente
        $venta2 = $fiar();
        $this->assertEquals(1000, $cliente->fresh()->saldo_deudor);
        $this->postJson("/api/ventas/{$venta2['id']}/anular", ['motivo_anulacion' => 'Error de cobro'])
            ->assertStatus(200);
        $this->assertEquals(0, $cliente->fresh()->saldo_deudor);
        $this->assertSame(9, (int) $this->prod->fresh()->stock_actual);
    }

    public function test_entradas_mal_formadas_responden_422_y_no_500(): void
    {
        $item = ['producto_id' => $this->prod->id, 'cantidad' => 1];

        $this->postJson('/api/ventas', [
            'turno_id' => [$this->turnoId], 'estado' => 'completada', 'items' => [$item],
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 1000]],
        ])->assertStatus(422)->assertJsonValidationErrors('turno_id');
        $this->getJson('/api/ventas?estado[]=x')->assertStatus(422);
        $this->getJson('/api/turnos?fecha[]=1')->assertStatus(422);
        $this->putJson('/api/configuracion', ['configuraciones' => ['nombre_negocio' => ['a', 'b']]])
            ->assertStatus(422)->assertJsonValidationErrors('configuraciones.nombre_negocio');
        $this->putJson('/api/configuracion', ['configuraciones' => ['ruta_respaldo_local' => ['x']]])->assertStatus(422);

        // Lo válido sigue funcionando
        $this->getJson('/api/ventas?estado=en_espera')->assertStatus(200);
        $this->putJson('/api/configuracion', ['configuraciones' => ['nombre_negocio' => 'La Esquina', 'telefono_negocio' => null]])
            ->assertStatus(200)->assertJsonPath('nombre_negocio', 'La Esquina');
    }
}
