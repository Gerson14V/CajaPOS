<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PersonalizacionTest extends TestCase
{
    use RefreshDatabase;

    private function crearUsuario(string $rol): Usuario
    {
        return Usuario::create([
            'nombre' => ucfirst($rol),
            'username' => $rol,
            'password' => '1234',
            'rol' => $rol,
            'activo' => true,
        ]);
    }

    public function test_admin_elige_un_tema_predefinido_y_se_ve_antes_de_iniciar_sesion(): void
    {
        Sanctum::actingAs($this->crearUsuario('admin'));

        $this->putJson('/api/configuracion', ['configuraciones' => ['tema_color' => 'verde']])
            ->assertStatus(200)
            ->assertJsonPath('tema_color', 'verde');

        // La pantalla de ingreso también usa el tema elegido
        $this->getJson('/api/sistema/publico')
            ->assertStatus(200)
            ->assertJsonPath('configuracion.tema_color', 'verde');
    }

    public function test_tema_fuera_de_los_predefinidos_se_rechaza_sin_guardar_nada(): void
    {
        Sanctum::actingAs($this->crearUsuario('admin'));

        $this->putJson('/api/configuracion', ['configuraciones' => [
            'nombre_negocio' => 'Otro nombre',
            'tema_color' => '#ff00ff',
        ]])
            ->assertStatus(422)
            ->assertJsonValidationErrors('configuraciones.tema_color');

        $this->assertNull(ConfiguracionSistema::where('clave', 'tema_color')->value('valor'));
        $this->assertNull(ConfiguracionSistema::where('clave', 'nombre_negocio')->value('valor'));
    }

    public function test_cada_usuario_guarda_su_modo_claro_u_oscuro(): void
    {
        $cajero = $this->crearUsuario('cajero');
        $admin = $this->crearUsuario('admin');
        Sanctum::actingAs($cajero);

        $this->putJson('/api/auth/preferencias', ['tema_preferido' => 'dark'])
            ->assertStatus(200)
            ->assertJsonPath('usuario.tema_preferido', 'dark');

        $this->getJson('/api/auth/me')->assertJsonPath('usuario.tema_preferido', 'dark');
        $this->assertSame('light', $admin->fresh()->tema_preferido);

        $this->putJson('/api/auth/preferencias', ['tema_preferido' => 'sepia'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('tema_preferido');
    }

    public function test_cajero_no_puede_cambiar_el_tema(): void
    {
        Sanctum::actingAs($this->crearUsuario('cajero'));

        $this->putJson('/api/configuracion', ['configuraciones' => ['tema_color' => 'vino']])
            ->assertStatus(403);
    }
}
