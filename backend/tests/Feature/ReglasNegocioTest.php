<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\ConfiguracionSistema;
use App\Models\Departamento;
use App\Models\MovimientoCaja;
use App\Models\Producto;
use App\Models\Usuario;
use App\Models\Venta;
use App\Services\ProcesoSegundoPlano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Situaciones del catálogo de docs/PRUEBAS_FUNCIONALES.md que no cubrían las demás pruebas:
 * casos normales, límites (vacío, cero, negativos, grandes, textos raros), errores y
 * registros desactivados mientras se usan. Cada prueba indica su código de situación.
 */
class ReglasNegocioTest extends TestCase
{
    use RefreshDatabase;

    private Usuario $admin;

    private Departamento $dep;

    private int $turnoId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->mock(ProcesoSegundoPlano::class)->shouldIgnoreMissing();
        ConfiguracionSistema::updateOrCreate(['clave' => 'asistente_completado'], ['valor' => '1']);
        $this->admin = Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => 'clave-admin', 'rol' => 'admin', 'activo' => true]);
        Sanctum::actingAs($this->admin);
        $this->dep = Departamento::create(['nombre' => 'General']);
        $this->turnoId = $this->postJson('/api/turnos/abrir', ['monto_inicial' => 10000])->assertStatus(201)->json('id');
    }

    private function producto(array $datos = []): Producto
    {
        static $n = 0;
        $n++;

        return Producto::create($datos + [
            'departamento_id' => $this->dep->id, 'codigo_barras' => "P{$n}", 'nombre' => "Producto {$n}",
            'precio_compra' => 500, 'precio_venta' => 1000, 'controlar_stock' => true, 'stock_actual' => 10, 'stock_minimo' => 0,
        ]);
    }

    private function venta(array $items, array $pagos, array $extra = [])
    {
        return $this->postJson('/api/ventas', $extra + [
            'idempotency_key' => uniqid('v', true), 'turno_id' => $this->turnoId, 'estado' => 'completada',
            'items' => $items, 'pagos' => $pagos,
        ]);
    }

    private function efectivoEnCaja(): float
    {
        return (float) $this->getJson("/api/turnos/{$this->turnoId}/efectivo")->json('efectivo_disponible');
    }

    // ---------------------------------------------------------------- Ingreso

    /** S-LOG-03, S-LOG-04: contraseña incorrecta y usuario desactivado no entran. */
    public function test_ingreso_rechaza_contrasena_incorrecta_y_usuario_desactivado(): void
    {
        Usuario::create(['nombre' => 'Inactivo', 'username' => 'inactivo', 'password' => 'clave-1234', 'rol' => 'cajero', 'activo' => false]);
        $this->postJson('/api/auth/login', ['username' => 'admin', 'password' => 'otra'])->assertStatus(422);
        $this->postJson('/api/auth/login', ['username' => 'inactivo', 'password' => 'clave-1234'])->assertStatus(422);
        $this->postJson('/api/auth/login', ['username' => '', 'password' => ''])->assertStatus(422);
        $this->postJson('/api/auth/login', ['username' => 'admin', 'password' => 'clave-admin'])->assertOk()->assertJsonStructure(['token', 'usuario']);
    }

    /** S-LOG-05: muchos intentos seguidos se frenan (429) sin caerse. */
    public function test_ingreso_frena_intentos_repetidos(): void
    {
        RateLimiter::clear('');
        $codigos = [];
        for ($i = 0; $i < 12; $i++) {
            $codigos[] = $this->postJson('/api/auth/login', ['username' => 'admin', 'password' => 'mala'])->status();
        }
        $this->assertContains(429, $codigos);
        $this->assertNotContains(500, $codigos);
    }

    // ---------------------------------------------------------------- Clientes

    /** S-CLI-01, S-CLI-02: textos con tildes, ñ, comillas y espacios se guardan limpios. */
    public function test_cliente_con_textos_raros_se_guarda_recortado_y_sin_cambios(): void
    {
        $id = $this->postJson('/api/clientes', ['nombre' => '  María Ñandú "La Tica" O\'Neil  ', 'telefono' => ' 8888-8888 ', 'notas' => 'Paga los viernes; ¿ok?'])
            ->assertStatus(201)->json('id');
        $c = Cliente::find($id);
        $this->assertSame('María Ñandú "La Tica" O\'Neil', $c->nombre);
        $this->assertSame('8888-8888', $c->telefono);

        $this->postJson('/api/clientes', ['nombre' => '   '])->assertStatus(422);
        $this->postJson('/api/clientes', ['nombre' => str_repeat('a', 151)])->assertStatus(422);
        $this->postJson('/api/clientes', ['nombre' => str_repeat('á', 150)])->assertStatus(201);

        $this->putJson("/api/clientes/{$id}", ['telefono' => '7000-0000'])->assertOk();
        $this->assertSame('7000-0000', $c->fresh()->telefono);
    }

    /** S-CLI-04: abono por cada medio de pago; solo el efectivo entra a la gaveta. */
    public function test_abono_por_cada_medio_de_pago_baja_la_deuda_y_solo_el_efectivo_entra_a_la_gaveta(): void
    {
        $cliente = Cliente::create(['nombre' => 'Ana']);
        $p = $this->producto(['precio_venta' => 3000]);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'credito', 'monto' => 3000]], ['cliente_id' => $cliente->id])->assertStatus(201);
        $this->assertEquals(3000, $cliente->fresh()->saldo_deudor);
        $antes = $this->efectivoEnCaja();

        foreach (['efectivo', 'sinpe', 'tarjeta'] as $metodo) {
            $this->postJson("/api/clientes/{$cliente->id}/operacion-credito", [
                'turno_id' => $this->turnoId, 'tipo' => 'abono_cliente', 'metodo_pago' => $metodo, 'monto' => 1000, 'concepto' => "Abono {$metodo}",
            ])->assertSuccessful();
        }

        $this->assertEquals(0, $cliente->fresh()->saldo_deudor);
        $this->assertEquals($antes + 1000, $this->efectivoEnCaja(), 'Solo el abono en efectivo entra a la gaveta');
    }

    /** S-CLI-05: abonar más de lo que debe, sin deuda, o monto cero se rechaza. */
    public function test_abono_invalido_se_rechaza_sin_guardar(): void
    {
        $cliente = Cliente::create(['nombre' => 'Sin deuda']);
        $base = ['turno_id' => $this->turnoId, 'tipo' => 'abono_cliente', 'metodo_pago' => 'efectivo', 'concepto' => 'Abono'];
        $this->postJson("/api/clientes/{$cliente->id}/operacion-credito", $base + ['monto' => 500])->assertStatus(422);
        $this->postJson("/api/clientes/{$cliente->id}/operacion-credito", $base + ['monto' => 0])->assertStatus(422);
        $this->postJson("/api/clientes/{$cliente->id}/operacion-credito", $base + ['monto' => -5])->assertStatus(422);
        $this->assertSame(0, MovimientoCaja::count());
    }

    /** S-CLI-06: préstamo a un cliente desactivado se rechaza. */
    public function test_prestamo_a_cliente_desactivado_se_rechaza(): void
    {
        $cliente = Cliente::create(['nombre' => 'Inactivo', 'activo' => false]);
        $this->postJson("/api/clientes/{$cliente->id}/operacion-credito", [
            'turno_id' => $this->turnoId, 'tipo' => 'prestamo_cliente', 'metodo_pago' => 'efectivo', 'monto' => 500, 'concepto' => 'Préstamo',
        ])->assertStatus(422);
    }

    /** S-CLI-07, S-CLI-08: eliminar con deuda se rechaza; sin historial se borra; con historial se desactiva. */
    public function test_eliminar_cliente_segun_deuda_e_historial(): void
    {
        $conDeuda = Cliente::create(['nombre' => 'Debe']);
        $p = $this->producto();
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'credito', 'monto' => 1000]], ['cliente_id' => $conDeuda->id])->assertStatus(201);
        $this->deleteJson("/api/clientes/{$conDeuda->id}")->assertStatus(422);
        $this->putJson("/api/clientes/{$conDeuda->id}", ['activo' => false])->assertStatus(422);
        $this->assertTrue((bool) $conDeuda->fresh()->activo);

        $nuevo = Cliente::create(['nombre' => 'Nuevo']);
        $this->deleteJson("/api/clientes/{$nuevo->id}")->assertOk();
        $this->assertNull(Cliente::find($nuevo->id));

        $this->postJson("/api/clientes/{$conDeuda->id}/operacion-credito", [
            'turno_id' => $this->turnoId, 'tipo' => 'abono_cliente', 'metodo_pago' => 'efectivo', 'monto' => 1000, 'concepto' => 'Salda',
        ])->assertSuccessful();
        $this->deleteJson("/api/clientes/{$conDeuda->id}")->assertOk();
        $this->assertFalse((bool) $conDeuda->fresh()->activo, 'Con historial se desactiva, no se borra');
    }

    // ---------------------------------------------------------------- Productos e inventario

    /** S-PRO-01..04: crear, código duplicado (también con espacios), precios y existencias inválidos. */
    public function test_crear_producto_valida_codigo_precios_y_existencias(): void
    {
        $base = ['departamento_id' => $this->dep->id, 'nombre' => 'Café "Rey" 500 g', 'precio_compra' => 1200.5, 'precio_venta' => 1500, 'controlar_stock' => true, 'stock_actual' => 5];
        $this->postJson('/api/productos', $base + ['codigo_barras' => '7441001'])->assertStatus(201);
        $this->postJson('/api/productos', $base + ['codigo_barras' => ' 7441001 '])->assertStatus(422)->assertJsonValidationErrors('codigo_barras');
        $this->postJson('/api/productos', $base + ['codigo_barras' => ''])->assertStatus(422);
        $this->postJson('/api/productos', ['precio_venta' => -1] + $base + ['codigo_barras' => 'X1'])->assertStatus(422);
        $this->postJson('/api/productos', ['stock_actual' => 1.5] + $base + ['codigo_barras' => 'X2'])->assertStatus(422);
        $this->postJson('/api/productos', ['stock_actual' => -3] + $base + ['codigo_barras' => 'X3'])->assertStatus(422);
        $this->postJson('/api/productos', ['nombre' => str_repeat('n', 151)] + $base + ['codigo_barras' => 'X4'])->assertStatus(422);
        $this->postJson('/api/productos', ['departamento_id' => 9999] + $base + ['codigo_barras' => 'X5'])->assertStatus(422);
        $this->assertSame(1, Producto::count());
        $this->assertSame('Café "Rey" 500 g', Producto::first()->nombre);
    }

    /** S-PRO-05, S-PRO-06: producto desactivado o eliminado con ventas no se vende y libera su código. */
    public function test_producto_desactivado_o_eliminado_no_se_vende_y_libera_el_codigo(): void
    {
        $p = $this->producto(['codigo_barras' => '555']);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'efectivo', 'monto' => 1000]])->assertStatus(201);

        $this->putJson("/api/productos/{$p->id}", ['activo' => false])->assertOk();
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'efectivo', 'monto' => 1000]])->assertStatus(422);

        $this->deleteJson("/api/productos/{$p->id}")->assertOk();
        $this->assertNotNull(Producto::find($p->id), 'Con ventas se conserva para los reportes');
        $this->postJson('/api/productos', ['departamento_id' => $this->dep->id, 'codigo_barras' => '555', 'nombre' => 'Otro', 'precio_compra' => 0,
            'precio_venta' => 10, 'controlar_stock' => false])->assertStatus(201);

        $sinVentas = $this->producto();
        $this->deleteJson("/api/productos/{$sinVentas->id}")->assertOk();
        $this->assertNull(Producto::find($sinVentas->id));
    }

    /** S-PRO-07: el código corto sugerido está libre y es de dos dígitos. */
    public function test_sugerir_codigo_corto_da_uno_libre(): void
    {
        $this->producto(['codigo_barras' => '01']);
        $codigo = $this->getJson('/api/productos/sugerir-codigo-corto')->assertOk()->json('codigo_sugerido');
        $this->assertMatchesRegularExpression('/^\d{2}$/', (string) $codigo);
        $this->assertNotSame('01', $codigo);
    }

    /** S-INV-01..04: entrada, merma, ajuste y límites de cantidad. */
    public function test_entrada_merma_y_ajuste_de_existencias(): void
    {
        $p = $this->producto(['stock_actual' => 10]);
        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'entrada', 'cantidad' => 5])->assertOk();
        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'merma', 'cantidad' => 3])->assertOk();
        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'ajuste', 'cantidad' => -2])->assertOk();
        $this->assertSame(10, (int) $p->fresh()->stock_actual);

        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'merma', 'cantidad' => 11])->assertStatus(422);
        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'entrada', 'cantidad' => 0])->assertStatus(422);
        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'entrada', 'cantidad' => 1.5])->assertStatus(422);
        $this->postJson("/api/productos/{$p->id}/stock", ['tipo' => 'robo', 'cantidad' => 1])->assertStatus(422);
        $this->assertSame(10, (int) $p->fresh()->stock_actual);

        $historial = $this->getJson('/api/inventario/movimientos')->assertOk()->json();
        $this->assertCount(3, $historial);
    }

    // ---------------------------------------------------------------- Departamentos (proveedores)

    /** S-DEP-01..03: crear, duplicado, renombrar y eliminar con productos. */
    public function test_departamentos_crear_renombrar_y_eliminar(): void
    {
        $id = $this->postJson('/api/departamentos', ['nombre' => 'Lácteos'])->assertStatus(201)->json('id');
        $this->postJson('/api/departamentos', ['nombre' => 'Lácteos'])->assertStatus(422);
        $this->postJson('/api/departamentos', ['nombre' => ''])->assertStatus(422);
        $this->putJson("/api/departamentos/{$id}", ['nombre' => 'Lácteos y quesos'])->assertOk();

        $p = $this->producto(['departamento_id' => $id]);
        $this->deleteJson("/api/departamentos/{$id}")->assertStatus(422);

        $this->putJson("/api/productos/{$p->id}", ['activo' => false])->assertOk();
        $this->deleteJson("/api/departamentos/{$id}")->assertOk();
        $this->assertFalse((bool) Departamento::find($id)->activo, 'Con historial se desactiva');
    }

    // ---------------------------------------------------------------- Ventas

    /** S-VEN-02, S-VEN-03, S-VEN-04: efectivo con vuelto, tarjeta y SINPE. */
    public function test_venta_en_efectivo_con_vuelto_tarjeta_y_sinpe(): void
    {
        $p = $this->producto(['precio_venta' => 1250]);
        $antes = $this->efectivoEnCaja();

        $this->venta([['producto_id' => $p->id, 'cantidad' => 2]], [['metodo_pago' => 'efectivo', 'monto' => 2500, 'monto_recibido' => 5000, 'vuelto_entregado' => 2500]])->assertStatus(201);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'tarjeta', 'monto' => 1250]])->assertStatus(201);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'sinpe', 'monto' => 1250]])->assertStatus(201);

        $this->assertEquals($antes + 2500, $this->efectivoEnCaja(), 'El vuelto no queda en la gaveta; tarjeta y SINPE no entran');
        $this->assertSame(6, (int) $p->fresh()->stock_actual);
        $resumen = $this->getJson("/api/turnos/{$this->turnoId}/resumen")->assertOk();
        $this->assertEquals(['efectivo' => 2500, 'tarjeta' => 1250, 'sinpe' => 1250, 'credito' => 0], $resumen->json('desglose_pagos'));
    }

    /** S-VEN-05: pago mixto con los cuatro medios; debe cuadrar con el total. */
    public function test_pago_mixto_con_cuatro_medios(): void
    {
        $cliente = Cliente::create(['nombre' => 'Luis']);
        $p = $this->producto(['precio_venta' => 4000]);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [
            ['metodo_pago' => 'efectivo', 'monto' => 1000], ['metodo_pago' => 'tarjeta', 'monto' => 1000],
            ['metodo_pago' => 'sinpe', 'monto' => 1000], ['metodo_pago' => 'credito', 'monto' => 1000],
        ], ['cliente_id' => $cliente->id])->assertStatus(201);
        $this->assertEquals(1000, $cliente->fresh()->saldo_deudor);

        // Tolerancia de 5 céntimos por redondeo (VentaService); un colón de diferencia no cuadra
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [
            ['metodo_pago' => 'efectivo', 'monto' => 1000], ['metodo_pago' => 'tarjeta', 'monto' => 2999],
        ])->assertStatus(422);
    }

    /** S-VEN-06, S-VEN-07: fiado sin límite pasa; fiado a cliente desactivado no. */
    public function test_fiado_con_cliente_activo_y_desactivado(): void
    {
        ConfiguracionSistema::updateOrCreate(['clave' => 'limite_credito_default'], ['valor' => '1000']);
        $cliente = Cliente::create(['nombre' => 'Rosa']);
        $p = $this->producto(['precio_venta' => 5000]);
        // El límite sugerido solo advierte en la caja: el servidor no bloquea
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'credito', 'monto' => 5000]], ['cliente_id' => $cliente->id])->assertStatus(201);

        $inactivo = Cliente::create(['nombre' => 'Inactivo', 'activo' => false]);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'credito', 'monto' => 5000]], ['cliente_id' => $inactivo->id])->assertStatus(422);
    }

    /** S-VEN-08, S-VEN-09: sin control de existencias se vende sin stock; con control, no y no guarda nada. */
    public function test_existencias_controladas_y_sin_controlar(): void
    {
        $libre = $this->producto(['controlar_stock' => false, 'stock_actual' => 0]);
        $this->venta([['producto_id' => $libre->id, 'cantidad' => 50]], [['metodo_pago' => 'efectivo', 'monto' => 50000]])->assertStatus(201);
        $this->assertSame(0, (int) $libre->fresh()->stock_actual);

        $controlado = $this->producto(['stock_actual' => 2]);
        $this->venta([['producto_id' => $controlado->id, 'cantidad' => 3]], [['metodo_pago' => 'efectivo', 'monto' => 3000]])->assertStatus(422);
        $this->assertSame(2, (int) $controlado->fresh()->stock_actual);
        $this->assertSame(1, Venta::count());
    }

    /** S-VEN-10: artículo común con precio libre; cantidades y totales inválidos. */
    public function test_articulo_comun_y_cantidades_invalidas(): void
    {
        $this->venta([['producto_id' => null, 'descripcion_producto' => 'Bolsa de hielo', 'cantidad' => 2, 'precio_unitario' => 350]],
            [['metodo_pago' => 'efectivo', 'monto' => 700]])->assertStatus(201);
        $this->assertSame('Bolsa de hielo', Venta::first()->detalles()->first()->descripcion_producto);

        $p = $this->producto();
        $this->venta([['producto_id' => $p->id, 'cantidad' => 1.5]], [['metodo_pago' => 'efectivo', 'monto' => 1500]])->assertStatus(422);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 0]], [['metodo_pago' => 'efectivo', 'monto' => 0.01]])->assertStatus(422);
        $this->venta([['producto_id' => $p->id, 'cantidad' => -1]], [['metodo_pago' => 'efectivo', 'monto' => 0.01]])->assertStatus(422);
        $this->venta([['producto_id' => null, 'descripcion_producto' => 'Regalo', 'cantidad' => 1, 'precio_unitario' => 0]],
            [['metodo_pago' => 'efectivo', 'monto' => 0.01]])->assertStatus(422);
        $this->venta([], [['metodo_pago' => 'efectivo', 'monto' => 1]])->assertStatus(422);
        $this->assertSame(1, Venta::count());
    }

    /** S-VEN-11: el servidor cobra con el precio del catálogo aunque la caja mande otro. */
    public function test_precio_cambiado_se_cobra_con_el_del_catalogo(): void
    {
        $p = $this->producto(['precio_venta' => 1000]);
        $espera = $this->postJson('/api/ventas', ['idempotency_key' => 'esp', 'turno_id' => $this->turnoId, 'estado' => 'en_espera',
            'items' => [['producto_id' => $p->id, 'cantidad' => 2, 'precio_unitario' => 1000]]])->assertStatus(201)->json('id');
        $this->putJson("/api/productos/{$p->id}", ['precio_venta' => 1200])->assertOk();

        // Con el precio viejo no cuadra; con el vigente sí
        $this->venta([['producto_id' => $p->id, 'cantidad' => 2, 'precio_unitario' => 1000]], [['metodo_pago' => 'efectivo', 'monto' => 2000]],
            ['venta_en_espera_id' => $espera])->assertStatus(422);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 2, 'precio_unitario' => 1000]], [['metodo_pago' => 'efectivo', 'monto' => 2400]],
            ['venta_en_espera_id' => $espera])->assertStatus(201);
        $this->assertEquals(2400, Venta::find($espera)->total);
    }

    /** S-ESP-03: ticket en espera con un producto eliminado después no se cobra con ese producto. */
    public function test_ticket_en_espera_con_producto_eliminado(): void
    {
        $p = $this->producto();
        $espera = $this->postJson('/api/ventas', ['idempotency_key' => 'esp2', 'turno_id' => $this->turnoId, 'estado' => 'en_espera',
            'items' => [['producto_id' => $p->id, 'cantidad' => 1]]])->assertStatus(201)->json('id');
        $this->deleteJson("/api/productos/{$p->id}")->assertOk();

        $this->venta([['producto_id' => $p->id, 'cantidad' => 1]], [['metodo_pago' => 'efectivo', 'monto' => 1000]], ['venta_en_espera_id' => $espera])
            ->assertStatus(422)->assertJsonValidationErrors('items');
        $this->assertSame('en_espera', Venta::find($espera)->estado);
    }

    /** S-ANU-01: anular devuelve existencias y saca el efectivo de la gaveta. */
    public function test_anular_venta_normal_devuelve_existencias_y_efectivo(): void
    {
        $p = $this->producto(['stock_actual' => 5]);
        $antes = $this->efectivoEnCaja();
        $id = $this->venta([['producto_id' => $p->id, 'cantidad' => 2]], [['metodo_pago' => 'efectivo', 'monto' => 2000]])->assertStatus(201)->json('id');
        $this->postJson("/api/ventas/{$id}/anular", ['motivo_anulacion' => ''])->assertStatus(422);
        $this->postJson("/api/ventas/{$id}/anular", ['motivo_anulacion' => 'Cliente se arrepintió'])->assertOk();

        $this->assertSame(5, (int) $p->fresh()->stock_actual);
        $this->assertEquals($antes, $this->efectivoEnCaja());
        $this->getJson("/api/turnos/{$this->turnoId}/resumen")->assertJsonPath('anulaciones.cantidad', 1)->assertJsonPath('ventas_totales', 0);
    }

    // ---------------------------------------------------------------- Turnos, reportes y sistema

    /** S-TUR-02: apertura negativa o vacía se rechaza. */
    public function test_apertura_invalida_se_rechaza(): void
    {
        $this->postJson("/api/turnos/{$this->turnoId}/cerrar", ['total_efectivo_contado' => 10000])->assertOk();
        $this->postJson('/api/turnos/abrir', ['monto_inicial' => -1])->assertStatus(422);
        $this->postJson('/api/turnos/abrir', ['monto_inicial' => ''])->assertStatus(422);
        $this->postJson('/api/turnos/abrir', ['monto_inicial' => 'abc'])->assertStatus(422);
        $this->postJson('/api/turnos/{$this->turnoId}/cerrar', ['total_efectivo_contado' => -5])->assertStatus(404);
        $this->postJson('/api/turnos/abrir', ['monto_inicial' => 0])->assertStatus(201);
    }

    /** S-REP-01, S-REP-02: reporte por período con fechas válidas e inválidas. */
    public function test_reporte_por_periodo(): void
    {
        $p = $this->producto(['precio_venta' => 1500]);
        $this->venta([['producto_id' => $p->id, 'cantidad' => 2]], [['metodo_pago' => 'efectivo', 'monto' => 3000]])->assertStatus(201);
        $hoy = now()->toDateString();

        $this->getJson("/api/reportes/ventas-periodo?desde={$hoy}&hasta={$hoy}")->assertOk()->assertJsonPath('numero_ventas', 1)->assertJsonPath('ventas_totales', 3000);
        $this->getJson('/api/reportes/ventas-periodo?desde=2026-13-45&hasta=ayer')->assertStatus(422);
        $this->getJson('/api/reportes/ventas-periodo?desde=2020-01-01&hasta=2020-01-31')->assertOk()->assertJsonPath('numero_ventas', 0);
    }

    /** S-CFG-02: claves de configuración desconocidas no se guardan. */
    public function test_configuracion_ignora_o_rechaza_claves_desconocidas(): void
    {
        $respuesta = $this->putJson('/api/configuracion', ['configuraciones' => ['clave_inventada' => 'x', 'nombre_negocio' => 'Pulpería La Ñapa']]);
        $this->assertContains($respuesta->status(), [200, 422]);
        $this->assertNull(ConfiguracionSistema::where('clave', 'clave_inventada')->first());
    }

    /** S-USR-01: contraseña corta, usuario repetido y rol inventado se rechazan. */
    public function test_crear_usuario_valida_datos(): void
    {
        $this->postJson('/api/usuarios', ['nombre' => 'Caja 2', 'username' => 'caja2', 'password' => '123', 'rol' => 'cajero'])->assertStatus(422);
        $this->postJson('/api/usuarios', ['nombre' => 'Caja 2', 'username' => 'caja2', 'password' => '1234', 'rol' => 'gerente'])->assertStatus(422);
        $this->postJson('/api/usuarios', ['nombre' => 'Caja 2', 'username' => 'caja2', 'password' => '1234', 'rol' => 'cajero'])->assertStatus(201);
        $this->postJson('/api/usuarios', ['nombre' => 'Caja 3', 'username' => 'CAJA2', 'password' => '1234', 'rol' => 'cajero'])->assertStatus(422);
    }
}
