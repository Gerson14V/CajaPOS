<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use App\Models\Usuario;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Asistente de primer arranque: mientras no se complete no se puede abrir turno
 * (y sin turno no hay ventas). Solo una instalación nueva lo tiene pendiente:
 * el seeder crea asistente_completado = 0; si la clave no existe se da por completado.
 */
class AsistenteService
{
    private const CLAVE = 'asistente_completado';

    public function pendiente(): bool
    {
        return ConfiguracionSistema::where('clave', self::CLAVE)->value('valor') === '0';
    }

    /** Guarda todo junto: si algo falla no queda una configuración a medias. */
    public function completar(Usuario $admin, array $datos): void
    {
        if (! $this->pendiente()) {
            throw ValidationException::withMessages([
                'asistente' => 'La configuración inicial ya se completó. Los cambios se hacen en Ajustes.',
            ]);
        }

        DB::transaction(function () use ($admin, $datos) {
            foreach (['nombre_negocio', 'tema_color', 'ancho_papel_mm'] as $clave) {
                ConfiguracionSistema::updateOrCreate(['clave' => $clave], ['valor' => trim((string) $datos[$clave])]);
            }

            $admin->update(['password' => $datos['password']]);

            ConfiguracionSistema::updateOrCreate(['clave' => self::CLAVE], ['valor' => '1']);
        });
    }
}
