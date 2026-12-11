<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use Illuminate\Support\Facades\File;
use Illuminate\Validation\ValidationException;

/**
 * Formato común de todos los CSV de CajaPOS: UTF-8 con BOM (Excel en español
 * reconoce tildes y eñes), separador `;` y coma decimal.
 */
class CsvService
{
    private const BOM = "\xEF\xBB\xBF";

    /** Carpeta de reportes configurada (ruta_reportes_csv) o la de CajaPOS. */
    public function carpetaReportes(): string
    {
        $ruta = trim((string) ConfiguracionSistema::where('clave', 'ruta_reportes_csv')->value('valor'));
        // Una ruta Unix en Windows viene del equipo donde se armó el instalador
        if ($ruta === '' || (PHP_OS_FAMILY === 'Windows' && str_starts_with($ruta, '/'))) {
            return storage_path('app/reportes');
        }

        return rtrim($ruta, '/\\');
    }

    public function aTexto(array $encabezados, iterable $filas): string
    {
        $flujo = fopen('php://temp', 'r+');
        fwrite($flujo, self::BOM);
        fputcsv($flujo, $encabezados, ';', '"', '');
        foreach ($filas as $fila) {
            fputcsv($flujo, array_map(fn ($v) => is_float($v) ? self::numero($v) : self::textoSeguro((string) $v), $fila), ';', '"', '');
        }
        rewind($flujo);
        $texto = stream_get_contents($flujo);
        fclose($flujo);

        return $texto;
    }

    /** Escribe a un temporal y lo renombra: nunca queda un CSV a medias si se va la luz. */
    public function escribir(string $ruta, array $encabezados, iterable $filas): void
    {
        File::ensureDirectoryExists(dirname($ruta));
        File::put($ruta.'.tmp', $this->aTexto($encabezados, $filas));
        File::move($ruta.'.tmp', $ruta);
    }

    public const SEPARADORES = [';' => 'punto y coma', "\t" => 'tabulación', ',' => 'coma'];

    /**
     * Lee un CSV de cualquier sistema: detecta la codificación y el separador, y
     * devuelve cada fila con su número (el de la fila en Excel) y sus celdas limpias.
     * Las filas en blanco se saltan; las celdas entre comillas pueden tener saltos de línea.
     *
     * @return array{codificacion: string, separador: string, filas: list<array{linea: int, celdas: list<string>}>}
     */
    public function leerArchivo(string $contenido): array
    {
        [$texto, $codificacion] = $this->decodificar($contenido);
        // Finales de línea de Windows, Linux o Mac antiguo: todos como \n
        $texto = str_replace(["\r\n", "\r"], "\n", $texto);
        $separador = $this->detectarSeparador($texto);

        $flujo = fopen('php://temp', 'r+');
        fwrite($flujo, $texto);
        rewind($flujo);
        $filas = [];
        $numero = 0;
        while (($celdas = fgetcsv($flujo, null, $separador, '"', '')) !== false) {
            $numero++;
            $limpias = array_map(
                // Espacio duro de Excel como espacio normal; quita el apóstrofo que textoSeguro() agregó al exportar
                fn ($v) => preg_replace('/^\'(?=[=+\-@])/', '', trim(str_replace("\u{A0}", ' ', (string) $v))),
                $celdas
            );
            if (implode('', $limpias) !== '') {
                $filas[] = ['linea' => $numero, 'celdas' => $limpias];
            }
        }
        fclose($flujo);

        return ['codificacion' => $codificacion, 'separador' => $separador, 'filas' => $filas];
    }

    /** @return array{0: string, 1: string} texto en UTF-8 y nombre de la codificación original */
    private function decodificar(string $contenido): array
    {
        if (str_starts_with($contenido, "PK\x03\x04")) {
            throw ValidationException::withMessages([
                'archivo' => 'Es un libro de Excel (.xlsx), no un CSV. Ábralo en Excel y use Guardar como › "CSV UTF-8".',
            ]);
        }
        // Excel "Texto Unicode" guarda en UTF-16 con su marca al inicio
        foreach (["\xFF\xFE" => 'UTF-16LE', "\xFE\xFF" => 'UTF-16BE'] as $marca => $codificacion) {
            if (str_starts_with($contenido, $marca)) {
                return [mb_convert_encoding(substr($contenido, 2), 'UTF-8', $codificacion), 'UTF-16'];
            }
        }
        if (str_contains($contenido, "\0")) {
            throw ValidationException::withMessages([
                'archivo' => 'El archivo no es un CSV de texto. Expórtelo desde el otro sistema o desde Excel como CSV.',
            ]);
        }
        if (str_starts_with($contenido, self::BOM)) {
            return [substr($contenido, strlen(self::BOM)), 'UTF-8 con BOM'];
        }
        if (mb_check_encoding($contenido, 'UTF-8')) {
            return [$contenido, 'UTF-8'];
        }

        // Excel en Windows guarda "CSV (delimitado por comas)" en Windows-1252
        return [mb_convert_encoding($contenido, 'UTF-8', 'Windows-1252'), 'Windows-1252'];
    }

    /**
     * El separador que divide las primeras filas en la misma cantidad de columnas
     * (al menos dos). Una coma decimal ("1500,50") no lo confunde: cambia de fila en fila.
     */
    private function detectarSeparador(string $texto): string
    {
        // Las primeras líneas alcanzan: no hace falta partir un archivo de miles de filas
        $lineas = array_slice(array_values(array_filter(explode("\n", substr($texto, 0, 65536)), fn ($l) => trim($l) !== '')), 0, 20);
        if (! $lineas) {
            throw ValidationException::withMessages(['archivo' => 'El archivo está vacío.']);
        }

        $mejor = null;
        $mejorPuntaje = 0;
        foreach (array_keys(self::SEPARADORES) as $separador) {
            $frecuencias = array_count_values(array_map(fn ($l) => count(str_getcsv($l, $separador, '"', '')), $lineas));
            arsort($frecuencias);
            $columnas = array_key_first($frecuencias);
            if ($columnas < 2) {
                continue;
            }
            // Primero cuántas filas coinciden; a igualdad, más columnas
            $puntaje = $frecuencias[$columnas] / count($lineas) * 1000 + $columnas;
            if ($puntaje > $mejorPuntaje) {
                [$mejor, $mejorPuntaje] = [$separador, $puntaje];
            }
        }

        return $mejor ?? throw ValidationException::withMessages([
            'archivo' => 'No se encontraron columnas: el archivo debe tener las columnas separadas por punto y coma, coma o tabulación.',
        ]);
    }

    /**
     * Excel ejecuta como fórmula una celda que empieza con = + - @ (por ejemplo, un
     * cliente llamado "=HIPERVINCULO(...)"). Con un apóstrofo delante la muestra como texto.
     */
    private static function textoSeguro(string $texto): string
    {
        return preg_match('/^[=+\-@\t\r]/', $texto) ? "'".$texto : $texto;
    }

    public static function numero(float $valor): string
    {
        return str_replace('.', ',', (string) round($valor, 2));
    }

    /** Acepta 1500 · 1500,50 · 1500.50 · 1.500 · 1.500,50 · 1,500.50 · ₡1 500. Devuelve null si no es un número. */
    public static function leerNumero(string $texto): ?float
    {
        $limpio = preg_replace('/[\s₡$]/u', '', $texto);
        $tienePunto = str_contains($limpio, '.');
        $tieneComa = str_contains($limpio, ',');

        if ($tienePunto && $tieneComa) {
            // El último separador es el decimal ("1,500.50" o "1.500,50")
            if (strrpos($limpio, '.') > strrpos($limpio, ',')) {
                $limpio = str_replace(',', '', $limpio);
            } else {
                $limpio = str_replace(['.', ','], ['', '.'], $limpio);
            }
        } elseif ($tienePunto) {
            // Punto de miles sin decimales ("1.500", "12.345.678"): "0.500" sigue siendo decimal
            if (preg_match('/^-?[1-9]\d{0,2}(\.\d{3})+$/', $limpio)) {
                $limpio = str_replace('.', '', $limpio);
            }
        } elseif ($tieneComa) {
            $limpio = str_replace(',', '.', $limpio);
        }

        return is_numeric($limpio) ? (float) $limpio : null;
    }

    public static function leerBooleano(string $texto): ?bool
    {
        return match (mb_strtolower(trim($texto))) {
            'si', 'sí', '1', 'true', 'verdadero', 'x' => true,
            'no', '0', 'false', 'falso' => false,
            default => null,
        };
    }
}
