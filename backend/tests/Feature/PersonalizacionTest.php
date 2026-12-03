<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PersonalizacionTest extends TestCase
{
    use RefreshDatabase;

    // PNG real de 1x1: no depende de la extensión GD para generar imágenes de prueba
    private const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    private function logoPng(string $nombre = 'logo.png'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($nombre, base64_decode(self::PNG_1X1));
    }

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

        // Las demás claves se guardan junto con el tema (validar tema_color no debe descartarlas)
        $this->putJson('/api/configuracion', ['configuraciones' => [
            'tema_color' => 'verde',
            'telefono_negocio' => '2222-0000',
            'nombre_negocio' => 'La Esquina',
        ]])
            ->assertStatus(200)
            ->assertJsonPath('telefono_negocio', '2222-0000')
            ->assertJsonPath('nombre_negocio', 'La Esquina');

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

    public function test_configuracion_valida_rutas_sin_bloquear_users_public_y_es_atomica(): void
    {
        Sanctum::actingAs($this->crearUsuario('admin'));

        // Ruta estándar de Windows con "\Public\" debe permitirse
        $this->putJson('/api/configuracion', ['configuraciones' => [
            'ruta_respaldo_local' => 'C:\\Users\\Public\\Respaldos_CajaPOS',
        ]])
            ->assertStatus(200)
            ->assertJsonPath('ruta_respaldo_local', 'C:\\Users\\Public\\Respaldos_CajaPOS');

        // Ruta relativa o dentro de public_path() se rechaza sin guardar las demás claves del mismo pedido
        $this->putJson('/api/configuracion', ['configuraciones' => [
            'nombre_negocio' => 'No debería guardarse',
            'ruta_respaldo_local' => 'respaldos_relativos',
        ]])
            ->assertStatus(422)
            ->assertJsonValidationErrors('ruta_respaldo_local');

        $this->putJson('/api/configuracion', ['configuraciones' => [
            'nombre_negocio' => 'Tampoco debería guardarse',
            'ruta_reportes_csv' => public_path('reportes_inseguros'),
        ]])
            ->assertStatus(422)
            ->assertJsonValidationErrors('ruta_reportes_csv');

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

    public function test_admin_sube_y_reemplaza_el_logo_y_se_ve_sin_sesion(): void
    {
        Storage::fake('local');
        Sanctum::actingAs($this->crearUsuario('admin'));

        $primero = $this->post('/api/configuracion/logo', ['logo' => $this->logoPng()], ['Accept' => 'application/json'])
            ->assertStatus(201)
            ->json('logo_archivo');
        Storage::disk('local')->assertExists("logo/{$primero}");

        $this->travel(1)->seconds();
        $segundo = $this->post('/api/configuracion/logo', ['logo' => $this->logoPng('nuevo.png')], ['Accept' => 'application/json'])
            ->assertStatus(201)
            ->json('logo_archivo');

        // El logo anterior se borra para no acumular archivos
        $this->assertNotSame($primero, $segundo);
        Storage::disk('local')->assertMissing("logo/{$primero}");
        Storage::disk('local')->assertExists("logo/{$segundo}");

        $this->getJson('/api/sistema/publico')->assertJsonPath('configuracion.logo_archivo', $segundo);

        $this->app['auth']->forgetGuards();
        $this->get('/api/sistema/logo')->assertStatus(200)->assertHeader('Content-Type', 'image/png');
    }

    public function test_logo_valida_tipo_y_tamano(): void
    {
        Storage::fake('local');
        Sanctum::actingAs($this->crearUsuario('admin'));

        $svg = UploadedFile::fake()->createWithContent('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
        $this->post('/api/configuracion/logo', ['logo' => $svg], ['Accept' => 'application/json'])
            ->assertStatus(422)
            ->assertJsonPath('errors.logo.0', 'El logo debe ser una imagen PNG, JPG o WEBP.');

        $grande = UploadedFile::fake()->create('grande.png', 2048, 'image/png');
        $this->post('/api/configuracion/logo', ['logo' => $grande], ['Accept' => 'application/json'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('logo');

        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_quitar_logo_y_cajero_no_puede_cambiarlo(): void
    {
        Storage::fake('local');
        Sanctum::actingAs($this->crearUsuario('admin'));
        $archivo = $this->post('/api/configuracion/logo', ['logo' => $this->logoPng()], ['Accept' => 'application/json'])->json('logo_archivo');

        $this->deleteJson('/api/configuracion/logo')->assertStatus(200);
        Storage::disk('local')->assertMissing("logo/{$archivo}");
        $this->get('/api/sistema/logo')->assertStatus(404);

        Sanctum::actingAs($this->crearUsuario('cajero'));
        $this->post('/api/configuracion/logo', ['logo' => $this->logoPng()], ['Accept' => 'application/json'])->assertStatus(403);
        $this->deleteJson('/api/configuracion/logo')->assertStatus(403);
    }
}
