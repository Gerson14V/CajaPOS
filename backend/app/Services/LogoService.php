<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

/**
 * Logo del negocio: se guarda en storage/app/private/logo y se muestra en la
 * barra superior y en la pantalla de ingreso. Nunca se imprime en el tiquete.
 */
class LogoService
{
    private const CARPETA = 'logo';
    private const CLAVE = 'logo_archivo';

    /** Guarda el nuevo logo y borra el anterior. Devuelve el nombre del archivo. */
    public function guardar(UploadedFile $archivo): string
    {
        $anterior = $this->archivoActual();

        // El nombre cambia en cada subida para que el navegador no muestre el logo viejo en caché
        $nombre = 'logo_' . now()->format('YmdHisv') . '.' . $archivo->extension();
        Storage::disk('local')->putFileAs(self::CARPETA, $archivo, $nombre);

        ConfiguracionSistema::updateOrCreate(
            ['clave' => self::CLAVE],
            ['valor' => $nombre, 'descripcion' => 'Logo del negocio (barra superior y pantallas, nunca en el tiquete)']
        );

        if ($anterior !== null && $anterior !== $nombre) {
            Storage::disk('local')->delete(self::CARPETA . '/' . $anterior);
        }

        return $nombre;
    }

    public function eliminar(): void
    {
        $actual = $this->archivoActual();
        if ($actual !== null) {
            Storage::disk('local')->delete(self::CARPETA . '/' . $actual);
        }
        ConfiguracionSistema::where('clave', self::CLAVE)->delete();
    }

    /** Ruta absoluta del logo actual, o null si no hay uno (o el archivo ya no existe). */
    public function rutaActual(): ?string
    {
        $actual = $this->archivoActual();
        if ($actual === null || !Storage::disk('local')->exists(self::CARPETA . '/' . $actual)) {
            return null;
        }

        return Storage::disk('local')->path(self::CARPETA . '/' . $actual);
    }

    private function archivoActual(): ?string
    {
        $valor = ConfiguracionSistema::where('clave', self::CLAVE)->value('valor');

        // basename() evita que un valor manipulado apunte fuera de la carpeta del logo
        return $valor ? basename($valor) : null;
    }
}
