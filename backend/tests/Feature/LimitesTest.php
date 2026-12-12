<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\ConfiguracionSistema;
use App\Models\Departamento;
use App\Models\Producto;
use App\Models\TurnoCaja;
use App\Models\Usuario;
use App\Models\Venta;
use App\Services\ProcesoSegundoPlano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Límites por campo (vacío, cero, negativos, muy grandes, textos largos, espacios, repetidos) y
 * registros eliminados mientras se usan: nunca un 500, siempre 422/404 con mensaje, nada a medias.
 */
class LimitesTest extends TestCase
{
    use RefreshDatabase;

    private Departamento $dep;

    private int $turnoId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->mock(ProcesoSegundoPlano::class)->shouldIgnoreMissing();
        ConfiguracionSistema::updateOrCreate(['clave' => 'asistente_completado'], ['valor' => '1']);
        Sanctum::actingAs(Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => 'clave-admin', 'rol' => 'admin', 'activo' => true]));
        $this->dep = Departamento::create(['nombre' => 'General']);
        $this->turnoId = $this->postJson('/api/turnos/abrir', ['monto_inicial' => 99999999.99])->assertStatus(201)->json('id');
    }

    private function producto(array $datos = []): Producto
    {
        return Producto::create($datos + ['departamento_id' => $this->dep->id, 'codigo_barras' => 'P'.uniqid(), 'nombre' => 'Producto',
            'precio_compra' => 0, 'precio_venta' => 1000, 'controlar_stock' => false, 'stock_actual' => 0, 'stock_minimo' => 0]);
    }

    /** S-LIM-PRV: proveedor vacío, de 100 y 101 caracteres, repetido con espacios. */
    public function test_proveedor_nombre_limites(): void
    {
        $this->postJson('/api/departamentos', ['nombre' => str_repeat('ñ', 100)])->assertStatus(201);
        $this->postJson('/api/departamentos', ['nombre' => str_repeat('a', 101)])->assertStatus(422);
        $this->postJson('/api/departamentos', ['nombre' => '   '])->assertStatus(422);
        $this->postJson('/api/departamentos', ['nombre' => '  General  '])->assertStatus(422);
    }

    /** S-LIM-CAJ: entrada/salida con monto cero, negativo, enorme y concepto vacío o de 256 caracteres. */
    public function test_movimiento_de_caja_limites(): void
    {
        $url = "/api/turnos/{$this->turnoId}/movimientos";
        $base = ['tipo' => 'entrada', 'metodo_pago' => 'efectivo', 'concepto' => 'Monedas'];
        $this->postJson($url, ['monto' => 0] + $base)->assertStatus(422);
        $this->postJson($url, ['monto' => -100] + $base)->assertStatus(422);
        $this->postJson($url, ['monto' => 'abc'] + $base)->assertStatus(422);
        $this->postJson($url, ['monto' => 100, 'concepto' => ''] + $base)->assertStatus(422);
        $this->postJson($url, ['monto' => 100, 'concepto' => str_repeat('x', 256)] + $base)->assertStatus(422);
        $this->postJson($url, ['monto' => 100, 'concepto' => 'Ingreso de "monedas" ñ'] + $base)->assertStatus(201);
        // Salida enorme: más que la gaveta, se rechaza sin 500
        $this->postJson($url, ['tipo' => 'salida', 'monto' => 9999999999999] + $base)->assertStatus(422);
        $this->postJson($url, ['tipo' => 'robo', 'monto' => 100] + $base)->assertStatus(422);
    }

    /** S-LIM-VEN: montos y cantidades muy grandes, artículo común largo, ticket en espera de otro turno. */
    public function test_venta_limites(): void
    {
        $libre = $this->producto(['precio_venta' => 99999.99]);
        $this->postJson('/api/ventas', ['idempotency_key' => 'g1', 'turno_id' => $this->turnoId, 'estado' => 'completada',
            'items' => [['producto_id' => $libre->id, 'cantidad' => 1000]],
            'pagos' => [['metodo_pago' => 'tarjeta', 'monto' => 99999990]]])->assertStatus(201);
        $this->postJson('/api/ventas', ['idempotency_key' => 'g2', 'turno_id' => $this->turnoId, 'estado' => 'completada',
            'items' => [['producto_id' => null, 'descripcion_producto' => str_repeat('d', 151), 'cantidad' => 1, 'precio_unitario' => 10]],
            'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 10]]])->assertStatus(422);
        $this->postJson('/api/ventas', ['idempotency_key' => 'g3', 'turno_id' => 999, 'estado' => 'completada',
            'items' => [['producto_id' => $libre->id, 'cantidad' => 1]], 'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 99999.99]]])->assertStatus(422);

        $espera = $this->postJson('/api/ventas', ['idempotency_key' => 'e1', 'turno_id' => $this->turnoId, 'estado' => 'en_espera',
            'items' => [['producto_id' => $libre->id, 'cantidad' => 1]]])->assertStatus(201)->json('id');
        $this->postJson("/api/turnos/{$this->turnoId}/cerrar", ['total_efectivo_contado' => 0])->assertOk();
        $nuevo = $this->postJson('/api/turnos/abrir', ['monto_inicial' => 0])->assertStatus(201)->json('id');
        $this->postJson('/api/ventas', ['idempotency_key' => 'e2', 'turno_id' => $nuevo, 'estado' => 'completada', 'venta_en_espera_id' => $espera,
            'items' => [['producto_id' => $libre->id, 'cantidad' => 1]], 'pagos' => [['metodo_pago' => 'efectivo', 'monto' => 99999.99]]])
            ->assertStatus(422)->assertJsonValidationErrors('venta_en_espera_id');
    }

    /** S-LIM-CLI: teléfono de 31 y notas de 501 caracteres; préstamo a un cliente inexistente. */
    public function test_cliente_limites(): void
    {
        $this->postJson('/api/clientes', ['nombre' => 'Ana', 'telefono' => str_repeat('8', 31)])->assertStatus(422);
        $this->postJson('/api/clientes', ['nombre' => 'Ana', 'notas' => str_repeat('n', 501)])->assertStatus(422);
        $this->postJson('/api/clientes/9999/operacion-credito', ['turno_id' => $this->turnoId, 'tipo' => 'prestamo_cliente',
            'metodo_pago' => 'efectivo', 'monto' => 100, 'concepto' => 'x'])->assertStatus(404);
    }

    /** S-LIM-USR: nombre de 101 caracteres, usuario con espacios, sin rol. */
    public function test_usuario_limites(): void
    {
        $this->postJson('/api/usuarios', ['nombre' => str_repeat('a', 101), 'username' => 'u1', 'password' => '1234', 'rol' => 'cajero'])->assertStatus(422);
        $this->postJson('/api/usuarios', ['nombre' => 'Pedro', 'username' => 'u2', 'password' => '1234'])->assertStatus(422);
        $this->postJson('/api/usuarios', ['nombre' => '  Pedro  ', 'username' => '  pedro  ', 'password' => '1234', 'rol' => 'cajero'])->assertStatus(201);
        $this->assertNotNull(Usuario::where('username', 'pedro')->where('nombre', 'Pedro')->first());
    }

    /** S-LIM-CFG: textos de configuración muy largos y rutas con "..". */
    public function test_configuracion_limites(): void
    {
        $respuesta = $this->putJson('/api/configuracion', ['configuraciones' => ['mensaje_ticket' => str_repeat('¡Gracias! ', 2000)]]);
        $this->assertContains($respuesta->status(), [200, 422], 'Un texto muy largo se guarda o se rechaza, nunca 500');
        $this->putJson('/api/configuracion', ['configuraciones' => ['ruta_respaldo_local' => '/tmp/../etc']])->assertStatus(422);
        // Montos de la configuración: no negativos ni texto (antes se guardaban y el límite se ignoraba)
        foreach (['limite_credito_default', 'fondo_inicial_sugerido'] as $clave) {
            foreach (['-5', 'abc'] as $malo) {
                $this->putJson('/api/configuracion', ['configuraciones' => [$clave => $malo]])->assertStatus(422)->assertJsonValidationErrors("configuraciones.{$clave}");
            }
            $this->putJson('/api/configuracion', ['configuraciones' => [$clave => '']])->assertOk();
            $this->putJson('/api/configuracion', ['configuraciones' => [$clave => '25000']])->assertOk();
        }
        $this->assertSame('25000', ConfiguracionSistema::where('clave', 'fondo_inicial_sugerido')->value('valor'));
    }

    /** S-DES-04: registros eliminados mientras otra pantalla los usa: 404/422, nunca 500. */
    public function test_registros_eliminados_mientras_se_usan(): void
    {
        $dep = Departamento::create(['nombre' => 'Temporal']);
        $this->deleteJson("/api/departamentos/{$dep->id}")->assertOk();
        $this->postJson('/api/productos', ['departamento_id' => $dep->id, 'codigo_barras' => 'Z1', 'nombre' => 'X', 'precio_compra' => 0,
            'precio_venta' => 1, 'controlar_stock' => false])->assertStatus(422)->assertJsonValidationErrors('departamento_id');

        $p = $this->producto();
        $this->deleteJson("/api/productos/{$p->id}")->assertOk();
        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'entrada', 'cantidad' => 1])->assertStatus(404);
        $this->putJson("/api/productos/{$p->id}", ['precio_venta' => 5])->assertStatus(404);

        $c = Cliente::create(['nombre' => 'Se va']);
        $this->deleteJson("/api/clientes/{$c->id}")->assertOk();
        $this->getJson("/api/clientes/{$c->id}/estado-cuenta")->assertStatus(404);

        $this->postJson('/api/ventas/9999/anular', ['motivo_anulacion' => 'x'])->assertStatus(404);
        $this->getJson('/api/turnos/9999/resumen')->assertStatus(404);
        $this->assertSame(0, Venta::count());
        $this->assertSame(1, TurnoCaja::count());
    }
}
