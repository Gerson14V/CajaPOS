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
use Illuminate\Support\Facades\Route;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Matriz de permisos de TODAS las rutas de la API: sin sesión, como cajero y como admin.
 * La lista está escrita a mano a propósito; `test_la_matriz_incluye_todas_las_rutas`
 * falla si se agrega una ruta sin decidir quién puede usarla.
 */
class PermisosRutasTest extends TestCase
{
    use RefreshDatabase;

    /** [método, ruta, acceso]: publica | sesion (admin y cajero) | admin. */
    private const RUTAS = [
        ['POST', 'api/auth/login', 'publica'],
        ['GET', 'api/sistema/publico', 'publica'],
        ['GET', 'api/sistema/logo', 'publica'],
        ['POST', 'api/auth/logout', 'sesion'],
        ['GET', 'api/auth/me', 'sesion'],
        ['PUT', 'api/auth/preferencias', 'sesion'],
        ['GET', 'api/clientes', 'sesion'],
        ['POST', 'api/clientes', 'sesion'],
        ['PUT', 'api/clientes/{cliente}', 'sesion'],
        ['DELETE', 'api/clientes/{cliente}', 'sesion'],
        ['GET', 'api/clientes/{cliente}/estado-cuenta', 'sesion'],
        ['POST', 'api/clientes/{cliente}/operacion-credito', 'sesion'],
        ['GET', 'api/configuracion', 'sesion'],
        ['PUT', 'api/configuracion', 'admin'],
        ['POST', 'api/configuracion/logo', 'admin'],
        ['DELETE', 'api/configuracion/logo', 'admin'],
        ['GET', 'api/departamentos', 'sesion'],
        ['POST', 'api/departamentos', 'sesion'],
        ['PUT', 'api/departamentos/{departamento}', 'sesion'],
        ['DELETE', 'api/departamentos/{departamento}', 'sesion'],
        ['GET', 'api/inventario/movimientos', 'admin'],
        ['GET', 'api/productos', 'sesion'],
        ['POST', 'api/productos', 'sesion'],
        ['GET', 'api/productos/sugerir-codigo-corto', 'sesion'],
        ['PUT', 'api/productos/{producto}', 'sesion'],
        ['DELETE', 'api/productos/{producto}', 'sesion'],
        ['POST', 'api/productos/{producto}/stock', 'sesion'],
        ['POST', 'api/productos-csv/analizar', 'admin'],
        ['POST', 'api/productos-csv/aplicar', 'admin'],
        ['POST', 'api/productos-csv/exportar', 'admin'],
        ['POST', 'api/productos-csv/subir', 'admin'],
        ['GET', 'api/productos-csv/tarea', 'admin'],
        ['GET', 'api/reportes/ventas-periodo', 'sesion'],
        ['POST', 'api/sistema/asistente', 'admin'],
        ['POST', 'api/sistema/backup', 'admin'],
        ['POST', 'api/sistema/excel-diario', 'admin'],
        ['POST', 'api/sistema/respaldo-diario', 'sesion'],
        ['GET', 'api/turnos', 'sesion'],
        ['POST', 'api/turnos/abrir', 'sesion'],
        ['GET', 'api/turnos/activo', 'sesion'],
        ['GET', 'api/turnos/corte-dia', 'sesion'],
        ['GET', 'api/turnos/fechas-disponibles', 'sesion'],
        ['POST', 'api/turnos/{turno}/cerrar', 'sesion'],
        ['GET', 'api/turnos/{turno}/efectivo', 'sesion'],
        ['POST', 'api/turnos/{turno}/movimientos', 'sesion'],
        ['GET', 'api/turnos/{turno}/resumen', 'sesion'],
        ['GET', 'api/usuarios', 'admin'],
        ['POST', 'api/usuarios', 'admin'],
        ['PUT', 'api/usuarios/{usuario}', 'admin'],
        ['DELETE', 'api/usuarios/{usuario}', 'admin'],
        ['GET', 'api/ventas', 'sesion'],
        ['POST', 'api/ventas', 'sesion'],
        ['POST', 'api/ventas/{venta}/anular', 'sesion'],
    ];

    private array $ids = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->mock(ProcesoSegundoPlano::class)->shouldIgnoreMissing();
        ConfiguracionSistema::updateOrCreate(['clave' => 'asistente_completado'], ['valor' => '1']);

        $admin = Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => 'clave-admin', 'rol' => 'admin', 'activo' => true]);
        $otro = Usuario::create(['nombre' => 'Otro', 'username' => 'otro', 'password' => 'clave-otro', 'rol' => 'cajero', 'activo' => true]);
        $dep = Departamento::create(['nombre' => 'General']);
        $prod = Producto::create(['departamento_id' => $dep->id, 'codigo_barras' => '100', 'nombre' => 'Artículo', 'precio_compra' => 1,
            'precio_venta' => 10, 'controlar_stock' => false, 'stock_actual' => 0, 'stock_minimo' => 0]);
        $cliente = Cliente::create(['nombre' => 'Cliente']);
        $turno = TurnoCaja::create(['usuario_id' => $admin->id, 'numero_dia' => 1, 'fecha_apertura' => now(), 'estado' => 'abierto', 'monto_inicial' => 0]);
        $venta = Venta::forceCreate(['numero_ticket' => 1, 'numero_dia' => 1, 'turno_id' => $turno->id, 'usuario_id' => $admin->id,
            'total' => 10, 'estado' => 'completada']);

        $this->ids = ['cliente' => $cliente->id, 'departamento' => $dep->id, 'producto' => $prod->id, 'turno' => $turno->id,
            'usuario' => $otro->id, 'venta' => $venta->id];
    }

    public static function rutas(): array
    {
        $casos = [];
        foreach (self::RUTAS as [$metodo, $uri, $acceso]) {
            $casos["{$metodo} {$uri}"] = [$metodo, $uri, $acceso];
        }

        return $casos;
    }

    private function url(string $uri): string
    {
        return '/'.preg_replace_callback('/\{(\w+)\}/', fn ($m) => $this->ids[$m[1]], $uri);
    }

    private function pedir(string $metodo, string $uri, ?string $token)
    {
        $this->app['auth']->forgetGuards();
        $cabeceras = $token ? ['Authorization' => "Bearer {$token}"] : [];

        return $this->json($metodo, $this->url($uri), [], $cabeceras);
    }

    #[DataProvider('rutas')]
    public function test_permiso_de_cada_ruta(string $metodo, string $uri, string $acceso): void
    {
        $tokenCajero = Usuario::create(['nombre' => 'Cajero', 'username' => 'cajero', 'password' => 'clave-cajero', 'rol' => 'cajero', 'activo' => true])
            ->createToken('prueba')->plainTextToken;
        $tokenAdmin = Usuario::where('username', 'admin')->first()->createToken('prueba')->plainTextToken;

        $sinSesion = $this->pedir($metodo, $uri, null)->status();
        if ($acceso === 'publica') {
            $this->assertNotContains($sinSesion, [401, 403], "Sin sesión: {$metodo} {$uri} es pública");
        } else {
            $this->assertSame(401, $sinSesion, "Sin sesión: {$metodo} {$uri} debe pedir ingresar");
        }

        $cajero = $this->pedir($metodo, $uri, $tokenCajero)->status();
        if ($acceso === 'admin') {
            $this->assertSame(403, $cajero, "Cajero: {$metodo} {$uri} es solo del admin");
        } else {
            $this->assertNotContains($cajero, [401, 403, 500], "Cajero: {$metodo} {$uri} ({$cajero})");
        }

        $admin = $this->pedir($metodo, $uri, $tokenAdmin)->status();
        $this->assertNotContains($admin, [401, 403, 500], "Admin: {$metodo} {$uri} ({$admin})");
    }

    public function test_la_matriz_incluye_todas_las_rutas(): void
    {
        $reales = collect(Route::getRoutes()->getRoutes())
            ->filter(fn ($r) => str_starts_with($r->uri(), 'api/'))
            ->map(fn ($r) => $r->methods()[0].' '.$r->uri())
            ->sort()->values()->all();
        $enMatriz = collect(self::RUTAS)->map(fn ($r) => "{$r[0]} {$r[1]}")->sort()->values()->all();

        $this->assertSame($reales, $enMatriz);
    }

    public function test_usuario_desactivado_pierde_el_acceso_aunque_tenga_su_token(): void
    {
        $cajero = Usuario::create(['nombre' => 'Cajero', 'username' => 'cajero', 'password' => 'clave-cajero', 'rol' => 'cajero', 'activo' => true]);
        $token = $cajero->createToken('prueba')->plainTextToken;
        $this->assertSame(200, $this->pedir('GET', 'api/productos', $token)->status());

        $tokenAdmin = Usuario::where('username', 'admin')->first()->createToken('prueba')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->putJson("/api/usuarios/{$cajero->id}", ['activo' => false], ['Authorization' => "Bearer {$tokenAdmin}"])->assertOk();

        $this->assertSame(401, $this->pedir('GET', 'api/productos', $token)->status());
        $this->assertSame(401, $this->pedir('POST', 'api/ventas', $token)->status());
    }

    public function test_cerrar_sesion_invalida_el_token(): void
    {
        $token = Usuario::where('username', 'admin')->first()->createToken('prueba')->plainTextToken;
        $this->assertSame(200, $this->pedir('POST', 'api/auth/logout', $token)->status());
        $this->assertSame(401, $this->pedir('GET', 'api/auth/me', $token)->status());
    }
}
