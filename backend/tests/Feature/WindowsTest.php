<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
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
}
