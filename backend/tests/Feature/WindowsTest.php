<?php

namespace Tests\Feature;

use App\Models\ConfiguracionSistema;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Preparación para Windows (no se puede ejecutar aquí): el lanzador reconoce a CajaPOS por
 * /api/sistema/publico y los scripts usan el puerto propio 8170 (PanPOS usa el 8000) y
 * detienen solo el PHP de la carpeta de CajaPOS.
 */
class WindowsTest extends TestCase
{
    use RefreshDatabase;

    private function script(string $relativo): string
    {
        return File::get(base_path('../'.$relativo));
    }

    /** S-WIN-03: el lanzador abre la ventana solo si quien responde es CajaPOS. */
    public function test_estado_publico_identifica_a_cajapos(): void
    {
        $this->getJson('/api/sistema/publico')->assertOk()->assertJsonPath('app', 'CajaPOS');
        // En VBScript las comillas se duplican: """app"":""CajaPOS""" es "app":"CajaPOS"
        $this->assertStringContainsString('app"":""CajaPOS', $this->script('windows/Iniciar_CajaPOS.vbs'));
    }

    /** S-WIN-01: ningún script ni URL de CajaPOS usa el puerto 8000 de PanPOS. */
    public function test_scripts_usan_el_puerto_8170(): void
    {
        foreach (['windows/Iniciar_CajaPOS.vbs', 'windows/Detener_CajaPOS.bat', 'windows/CajaPOS_Setup.iss',
            'windows/actualizacion/actualizar_cajapos.ps1', 'empaquetar_windows.sh', 'iniciar.sh', 'backend/.env.example',
            'backend/config/cors.php', 'backend/config/sanctum.php', 'frontend/src/api/client.ts'] as $archivo) {
            // Usos reales del puerto (127.0.0.1:8000, PUERTO = "8000", --port=8000); los comentarios pueden nombrarlo
            $this->assertDoesNotMatchRegularExpression('/(:|=|")8000\b/', $this->script($archivo), "{$archivo} todavía usa el puerto 8000");
        }
        $this->assertStringContainsString('Const PUERTO = "8170"', $this->script('windows/Iniciar_CajaPOS.vbs'));
        $this->assertStringContainsString('APP_URL=http://127.0.0.1:8170', $this->script('empaquetar_windows.sh'));
    }

    /** S-WIN-02: detener CajaPOS nunca cierra otros PHP (p. ej. el de PanPOS). */
    public function test_detener_solo_cierra_el_php_de_la_carpeta_de_cajapos(): void
    {
        $detener = $this->script('windows/Detener_CajaPOS.bat');
        $this->assertStringNotContainsString('/IM php.exe', $detener);
        $this->assertStringContainsString('ExecutablePath', $detener);
        $this->assertStringContainsString('ExecutablePath', $this->script('windows/actualizacion/actualizar_cajapos.ps1'));
        $this->assertStringContainsString('ExecutablePath', $this->script('windows/CajaPOS_Setup.iss'));
        $this->assertStringNotContainsString('/IM php.exe', $this->script('windows/CajaPOS_Setup.iss'));
    }

    /** S-WIN-07: Impresión silenciosa crea o borra la marca que el lanzador usa para --kiosk-printing. */
    public function test_impresion_silenciosa_crea_y_borra_la_marca_del_lanzador(): void
    {
        ConfiguracionSistema::updateOrCreate(['clave' => 'asistente_completado'], ['valor' => '1']);
        Sanctum::actingAs(Usuario::create(['nombre' => 'Admin', 'username' => 'admin', 'password' => 'clave-admin', 'rol' => 'admin', 'activo' => true]));
        $marca = dirname(base_path()).DIRECTORY_SEPARATOR.'impresion_silenciosa.activar';
        $existia = File::exists($marca);
        try {
            $this->putJson('/api/configuracion', ['configuraciones' => ['impresion_silenciosa' => '1']])->assertOk();
            $this->assertFileExists($marca);
            $this->putJson('/api/configuracion', ['configuraciones' => ['impresion_silenciosa' => '0']])->assertOk();
            $this->assertFileDoesNotExist($marca);
        } finally {
            $existia ? File::put($marca, '') : File::delete($marca);
        }
    }
}
