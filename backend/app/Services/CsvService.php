<?php

namespace App\Services;

use Illuminate\Support\Facades\File;
use Illuminate\Validation\ValidationException;

/**
 * Formato común de todos los CSV de CajaPOS: UTF-8 con BOM (Excel en español
 * reconoce tildes y eñes), separador `;` y coma decimal.
 */
class CsvService
{
    private const BOM = "\xEF\xBB\xBF";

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
        File::put($ruta . '.tmp', $this->aTexto($encabezados, $filas));
        File::move($ruta . '.tmp', $ruta);
    }

    /**
     * Lee el contenido y devuelve cada fila como [linea, datos por encabezado].
     * Las líneas en blanco se ignoran.
     */
    public function leer(string $contenido, array $encabezadosEsperados): array
    {
        if (str_starts_with($contenido, self::BOM)) {
            $contenido = substr($contenido, strlen(self::BOM));
        }
        if (!mb_check_encoding($contenido, 'UTF-8')) {
            // Excel en Windows a veces guarda "CSV (delimitado por comas)" en Windows-1252
            $contenido = mb_convert_encoding($contenido, 'UTF-8', 'Windows-1252');
        }

        $lineas = preg_split('/\r\n|\n|\r/', $contenido);
        $encabezados = array_map(fn ($e) => mb_strtolower(trim($e)), str_getcsv(array_shift($lineas) ?? '', ';', '"', ''));
        $faltantes = array_diff($encabezadosEsperados, $encabezados);
        if ($faltantes) {
            throw ValidationException::withMessages([
                'archivo' => 'El archivo no tiene las columnas esperadas (separadas por punto y coma). Faltan: ' . implode(', ', $faltantes) . '.',
            ]);
        }

        $filas = [];
        foreach ($lineas as $i => $linea) {
            if (trim($linea, " \t;") === '') {
                continue;
            }
            $valores = str_getcsv($linea, ';', '"', '');
            $datos = [];
            foreach ($encabezados as $j => $encabezado) {
                // Quita el apóstrofo que textoSeguro() agregó al exportar
                $datos[$encabezado] = preg_replace('/^\'(?=[=+\-@])/', '', trim($valores[$j] ?? ''));
            }
            $filas[] = ['linea' => $i + 2, 'datos' => $datos];
        }

        return $filas;
    }

    /**
     * Excel ejecuta como fórmula una celda que empieza con = + - @ (por ejemplo, un
     * cliente llamado "=HIPERVINCULO(...)"). Con un apóstrofo delante la muestra como texto.
     */
    private static function textoSeguro(string $texto): string
    {
        return preg_match('/^[=+\-@\t\r]/', $texto) ? "'" . $texto : $texto;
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
