<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AsistenteTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Instalación nueva: solo lo que crea el seeder
        $this->seed();
    }

    private function ingresar(string $usuario, string $clave): string
    {
        return $this->postJson('/api/auth/login', ['username' => $usuario, 'password' => $clave])
            ->assertStatus(200)
            ->json('token');
    }

    private function datosValidos(array $cambios = []): array
    {
        return array_merge([
            'nombre_negocio' => 'Pulpería La Esquina',
            'tema_color' => 'verde',
            'ancho_papel_mm' => '58',
            'password' => 'clave-nueva',
            'password_confirmation' => 'clave-nueva',
        ], $cambios);
    }

    public function test_instalacion_nueva_no_deja_vender_hasta_completar_el_asistente(): void
    {
        $this->getJson('/api/sistema/publico')->assertJsonPath('configuracion.asistente_completado', '0');

        // Ni el admin ni un cajero pueden abrir turno (sin turno no hay ventas)
        $tokenAdmin = $this->ingresar('admin', 'admin123');
        $this->withToken($tokenAdmin)->postJson('/api/turnos/abrir', ['monto_inicial' => 10000])
            ->assertStatus(422)
            ->assertJsonValidationErrors('turno');

        Usuario::create(['nombre' => 'Cajera', 'username' => 'cajera', 'password' => '1234', 'rol' => 'cajero', 'activo' => true]);
        $this->app['auth']->forgetGuards();
        $tokenCajera = $this->ingresar('cajera', '1234');
        // Las pruebas comparten la app: se olvida al admin para que cuente el token de la cajera
        $this->app['auth']->forgetGuards();
        $this->withToken($tokenCajera)->postJson('/api/turnos/abrir', ['monto_inicial' => 10000])->assertStatus(422);
        $this->app['auth']->forgetGuards();

        // Solo el admin puede completarlo
        $this->withToken($tokenCajera)->postJson('/api/sistema/asistente', $this->datosValidos())->assertStatus(403);
    }

    public function test_admin_completa_el_asistente_y_la_contrasena_temporal_deja_de_servir(): void
    {
        $token = $this->ingresar('admin', 'admin123');

        $this->withToken($token)->postJson('/api/sistema/asistente', $this->datosValidos())
            ->assertStatus(200)
            ->assertJsonPath('asistente_completado', '1')
            ->assertJsonPath('nombre_negocio', 'Pulpería La Esquina')
            ->assertJsonPath('tema_color', 'verde')
            ->assertJsonPath('ancho_papel_mm', '58');

        $this->withToken($token)->postJson('/api/turnos/abrir', ['monto_inicial' => 10000])->assertStatus(201);

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/auth/login', ['username' => 'admin', 'password' => 'admin123'])->assertStatus(422);
        $this->ingresar('admin', 'clave-nueva');

        // No se puede repetir: lo demás se cambia en Ajustes
        $this->withToken($token)->postJson('/api/sistema/asistente', $this->datosValidos(['password' => 'otra-clave', 'password_confirmation' => 'otra-clave']))
            ->assertStatus(422)
            ->assertJsonValidationErrors('asistente');
    }

    public function test_asistente_valida_los_datos_y_no_guarda_nada_si_falla(): void
    {
        $token = $this->ingresar('admin', 'admin123');

        $this->withToken($token)->postJson('/api/sistema/asistente', $this->datosValidos([
            'nombre_negocio' => '',
            'tema_color' => 'rosado',
            'ancho_papel_mm' => '72',
            'password' => 'admin123',
            'password_confirmation' => 'admin123',
        ]))
            ->assertStatus(422)
            ->assertJsonValidationErrors(['nombre_negocio', 'tema_color', 'ancho_papel_mm', 'password']);

        $this->withToken($token)->postJson('/api/sistema/asistente', $this->datosValidos(['password_confirmation' => 'distinta']))
            ->assertStatus(422)
            ->assertJsonValidationErrors('password')
            ->assertJsonPath('errors.password.0', 'La confirmación de contraseña no coincide.');

        $this->assertSame('0', ConfiguracionSistema::where('clave', 'asistente_completado')->value('valor'));
        $this->assertSame('Mi negocio', ConfiguracionSistema::where('clave', 'nombre_negocio')->value('valor'));
    }

    public function test_instalacion_nueva_no_trae_rutas_del_equipo_donde_se_armo(): void
    {
        // El instalador siembra la base en otra máquina: una ruta absoluta de allá no sirve aquí
        $this->assertSame('', ConfiguracionSistema::where('clave', 'ruta_respaldo_local')->value('valor'));
    }
}
