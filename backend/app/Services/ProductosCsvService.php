<?php

namespace App\Services;

use App\Models\Departamento;
use App\Models\Producto;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

/**
 * Catálogo de productos en CSV: exportar todo y volver a importarlo.
 * Importar actualiza por codigo_barras (sin tocar las existencias de los productos
 * que ya existen), crea los departamentos que falten y primero se analiza (vista previa con errores por fila) antes de aplicar.
 *
 * Las tres tareas corren con `php artisan cajapos:productos-csv {accion}` como
 * proceso aparte; la pantalla consulta su estado en storage/app/importaciones/tarea.json.
 */
class ProductosCsvService
{
    public const ENCABEZADOS = [
        'codigo_barras', 'nombre', 'departamento', 'precio_compra', 'precio_venta',
        'controlar_stock', 'stock_actual', 'stock_minimo', 'mostrar_boton_rapido', 'activo',
    ];

    private const BOOLEANOS = ['controlar_stock', 'mostrar_boton_rapido', 'activo'];

    // Valores de un producto nuevo cuando la celda viene vacía
    private const POR_DEFECTO = [
        'precio_compra' => 0.0, 'controlar_stock' => true, 'stock_actual' => 0, 'stock_minimo' => 0,
        'mostrar_boton_rapido' => false, 'activo' => true,
    ];

    // Si una tarea quedó "en proceso" más de esto, se da por caída (p. ej. se apagó la PC)
    private const SEGUNDOS_TAREA_CAIDA = 120;

    public function __construct(
        private CsvService $csv,
        private InventarioService $inventario,
        private ProcesoSegundoPlano $procesos,
        private ReporteTurnoService $reportes,
    ) {
    }

    public function rutaArchivoImportar(): string
    {
        return storage_path('app/importaciones/productos.csv');
    }

    public function tarea(): ?array
    {
        $ruta = storage_path('app/importaciones/tarea.json');

        return File::exists($ruta) ? json_decode(File::get($ruta), true) : null;
    }

    /**
     * Valida que se pueda empezar y lanza el proceso aparte. $preparar corre
     * antes del lanzamiento (p. ej. guardar el archivo subido).
     */
    public function iniciar(string $accion, ?int $usuarioId = null, ?\Closure $preparar = null): void
    {
        $tarea = $this->tarea();
        if ($tarea && $tarea['estado'] === 'en_proceso'
            && Carbon::parse($tarea['inicio'])->diffInSeconds(now()) < self::SEGUNDOS_TAREA_CAIDA) {
            throw ValidationException::withMessages(['archivo' => 'Ya hay una tarea de productos CSV en proceso. Espere a que termine.']);
        }
        if ($accion === 'aplicar' && !($tarea && $tarea['accion'] === 'analizar' && $tarea['estado'] === 'listo'
            && $tarea['resultado']['resumen']['errores'] === 0 && File::exists($this->rutaArchivoImportar()))) {
            throw ValidationException::withMessages(['archivo' => 'Primero elija el archivo y revise la vista previa sin errores.']);
        }

        if ($preparar) {
            $preparar();
        }
        $this->guardarTarea(['accion' => $accion, 'estado' => 'en_proceso', 'inicio' => now()->toDateTimeString()]);
        $this->procesos->artisan('cajapos:productos-csv', $accion, ...($usuarioId ? [(string) $usuarioId] : []));
    }

    /** Lo ejecuta el comando artisan: hace la tarea y deja el resultado (o el error) para la pantalla. */
    public function ejecutar(string $accion, ?int $usuarioId = null): array
    {
        $tarea = ['accion' => $accion, 'estado' => 'listo', 'inicio' => $this->tarea()['inicio'] ?? now()->toDateTimeString()];
        try {
            $tarea['resultado'] = match ($accion) {
                'exportar' => ['ruta' => $this->guardarExportacion()],
                'analizar' => $this->analizar(File::get($this->rutaArchivoImportar())),
                'aplicar' => $this->aplicar(File::get($this->rutaArchivoImportar()), (int) $usuarioId),
            };
            if ($accion === 'aplicar') {
                File::delete($this->rutaArchivoImportar());
            }
        } catch (ValidationException $e) {
            $tarea['estado'] = 'error';
            $tarea['error'] = collect($e->errors())->flatten()->first();
        } catch (\Throwable $e) {
            Log::error("Productos CSV ({$accion}): " . $e->getMessage());
            $tarea['estado'] = 'error';
            $tarea['error'] = 'No se pudo completar: ' . $e->getMessage();
        }

        $this->guardarTarea($tarea + ['fin' => now()->toDateTimeString()]);

        return $tarea;
    }

    private function guardarTarea(array $tarea): void
    {
        $ruta = storage_path('app/importaciones/tarea.json');
        File::ensureDirectoryExists(dirname($ruta));
        File::put($ruta . '.tmp', json_encode($tarea, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        File::move($ruta . '.tmp', $ruta);
    }

    /** Guarda el catálogo en la carpeta de reportes y devuelve la ruta del archivo. */
    public function guardarExportacion(): string
    {
        $ruta = $this->reportes->carpeta() . DIRECTORY_SEPARATOR . 'productos_' . now()->format('Y-m-d_H-i-s') . '.csv';
        $this->csv->escribir($ruta, self::ENCABEZADOS, $this->filasExportacion());

        return $ruta;
    }

    public function exportar(): string
    {
        return $this->csv->aTexto(self::ENCABEZADOS, $this->filasExportacion());
    }

    private function filasExportacion(): iterable
    {
        $productos = Producto::with('departamento:id,nombre')->orderBy('nombre')->get();

        return $productos->map(fn (Producto $p) => [
            $p->codigo_barras,
            $p->nombre,
            $p->departamento?->nombre ?? '',
            (float) $p->precio_compra,
            (float) $p->precio_venta,
            $p->controlar_stock ? 'si' : 'no',
            (int) $p->stock_actual,
            (int) $p->stock_minimo,
            $p->mostrar_boton_rapido ? 'si' : 'no',
            $p->activo ? 'si' : 'no',
        ]);
    }

    /**
     * Vista previa: qué haría la importación con cada fila, sin guardar nada.
     * Cada fila trae su acción (crear, actualizar, sin_cambios) o sus errores.
     */
    public function analizar(string $contenido): array
    {
        $filas = $this->csv->leer($contenido, self::ENCABEZADOS);
        if (!$filas) {
            throw ValidationException::withMessages(['archivo' => 'El archivo no tiene productos.']);
        }

        $existentes = Producto::with('departamento:id,nombre')->get()->keyBy('codigo_barras');
        $departamentos = Departamento::pluck('nombre')->mapWithKeys(fn ($n) => [mb_strtolower($n) => $n]);
        $departamentosNuevos = [];
        $vistos = [];
        $resultado = [];

        foreach ($filas as ['linea' => $linea, 'datos' => $datos]) {
            $existente = $existentes->get($datos['codigo_barras']);
            [$valores, $errores] = $this->validarFila($datos, $existente);

            if (isset($vistos[$datos['codigo_barras']])) {
                $errores[] = "El código de barras ya aparece en la línea {$vistos[$datos['codigo_barras']]}.";
            } elseif ($datos['codigo_barras'] !== '') {
                $vistos[$datos['codigo_barras']] = $linea;
            }

            $cambios = [];
            if (!$errores) {
                $clave = mb_strtolower($valores['departamento']);
                if (!isset($departamentos[$clave]) && !isset($departamentosNuevos[$clave])) {
                    $departamentosNuevos[$clave] = $valores['departamento'];
                }
                $cambios = $existente ? $this->cambios($existente, $valores) : [];
            }

            $resultado[] = [
                'linea' => $linea,
                'codigo_barras' => $datos['codigo_barras'],
                'nombre' => $datos['nombre'],
                'accion' => $errores ? 'error' : (!$existente ? 'crear' : ($cambios ? 'actualizar' : 'sin_cambios')),
                'cambios' => $cambios,
                'errores' => $errores,
                'valores' => $errores ? null : $valores,
            ];
        }

        $conteo = array_count_values(array_column($resultado, 'accion'));

        return [
            'filas' => $resultado,
            'departamentos_nuevos' => array_values($departamentosNuevos),
            'resumen' => [
                'crear' => $conteo['crear'] ?? 0,
                'actualizar' => $conteo['actualizar'] ?? 0,
                'sin_cambios' => $conteo['sin_cambios'] ?? 0,
                'errores' => $conteo['error'] ?? 0,
            ],
        ];
    }

    /** Aplica todo en una sola transacción; con cualquier error no se guarda nada. */
    public function aplicar(string $contenido, int $usuarioId): array
    {
        return DB::transaction(function () use ($contenido, $usuarioId) {
            $analisis = $this->analizar($contenido);
            if ($analisis['resumen']['errores'] > 0) {
                throw ValidationException::withMessages([
                    'archivo' => "El archivo tiene {$analisis['resumen']['errores']} filas con errores. Corríjalas y vuelva a intentarlo.",
                ]);
            }

            foreach ($analisis['departamentos_nuevos'] as $nombre) {
                Departamento::create(['nombre' => $nombre, 'activo' => true]);
            }
            $idsDepartamento = Departamento::pluck('id', 'nombre')->mapWithKeys(fn ($id, $n) => [mb_strtolower($n) => $id]);

            $aplicar = array_filter($analisis['filas'], fn ($f) => $f['accion'] !== 'sin_cambios');
            // Un departamento eliminado queda inactivo y la caja no lo muestra: si el archivo lo usa, vuelve
            Departamento::whereIn('id', array_map(fn ($f) => $idsDepartamento[mb_strtolower($f['valores']['departamento'])], $aplicar))
                ->where('activo', false)
                ->update(['activo' => true]);

            foreach ($aplicar as $fila) {
                $valores = $fila['valores'];
                $stock = $valores['stock_actual'];
                $datos = collect($valores)->except(['departamento', 'stock_actual'])->all()
                    + ['departamento_id' => $idsDepartamento[mb_strtolower($valores['departamento'])]];

                if ($fila['accion'] === 'crear') {
                    $producto = Producto::create($datos + ['stock_actual' => 0]);
                    // Las existencias iniciales entran por movimiento: el kardex sigue cuadrando
                    if ($stock > 0) {
                        $this->inventario->registrarMovimiento($producto, $usuarioId, 'ajuste', $stock, 'Importación de productos CSV');
                    }
                } else {
                    // Nunca se tocan existencias de productos existentes (evita deshacer ventas concurrentes)
                    $producto = Producto::where('codigo_barras', $valores['codigo_barras'])->firstOrFail();
                    $producto->update($datos);
                }
            }

            return $analisis['resumen'] + ['departamentos_nuevos' => count($analisis['departamentos_nuevos'])];
        });
    }

    /** @return array{0: array, 1: string[]} valores normalizados y mensajes de error */
    private function validarFila(array $datos, ?Producto $existente): array
    {
        $errores = [];
        $actual = $existente ? [
            'precio_compra' => (float) $existente->precio_compra,
            'controlar_stock' => (bool) $existente->controlar_stock,
            'stock_actual' => (int) $existente->stock_actual,
            'stock_minimo' => (int) $existente->stock_minimo,
            'mostrar_boton_rapido' => (bool) $existente->mostrar_boton_rapido,
            'activo' => (bool) $existente->activo,
        ] : self::POR_DEFECTO;

        $valores = [
            'codigo_barras' => $datos['codigo_barras'],
            'nombre' => $datos['nombre'],
            'departamento' => $datos['departamento'],
        ];
        foreach (['codigo_barras' => 50, 'nombre' => 150, 'departamento' => 100] as $campo => $maximo) {
            if ($datos[$campo] === '') {
                $errores[] = "Falta {$campo}.";
            } elseif (mb_strlen($datos[$campo]) > $maximo) {
                $errores[] = "{$campo} tiene más de {$maximo} caracteres.";
            }
        }

        foreach (['precio_compra', 'precio_venta'] as $campo) {
            if ($datos[$campo] === '' && $campo === 'precio_compra') {
                $valores[$campo] = $actual[$campo];
                continue;
            }
            $numero = CsvService::leerNumero($datos[$campo]);
            if ($numero === null || $numero < 0) {
                $errores[] = $datos[$campo] === '' ? "Falta {$campo}." : "{$campo} debe ser un número de 0 o más (\"{$datos[$campo]}\").";
            }
            $valores[$campo] = $numero;
        }

        foreach (['stock_actual', 'stock_minimo'] as $campo) {
            // Las existencias de un producto que ya existe no se toman del archivo: un CSV
            // exportado horas antes desharía las ventas del día. Se ajustan con Entradas o Ajustes.
            if ($datos[$campo] === '' || ($campo === 'stock_actual' && $existente)) {
                $valores[$campo] = $actual[$campo];
                continue;
            }
            $numero = CsvService::leerNumero($datos[$campo]);
            if ($numero === null || $numero < 0 || floor($numero) !== $numero) {
                $errores[] = "{$campo} debe ser un número entero de 0 o más (\"{$datos[$campo]}\").";
            }
            $valores[$campo] = (int) $numero;
        }

        foreach (self::BOOLEANOS as $campo) {
            $booleano = $datos[$campo] === '' ? $actual[$campo] : CsvService::leerBooleano($datos[$campo]);
            if ($booleano === null) {
                $errores[] = "{$campo} debe ser si o no (\"{$datos[$campo]}\").";
            }
            $valores[$campo] = (bool) $booleano;
        }

        return [$valores, $errores];
    }

    private function cambios(Producto $existente, array $valores): array
    {
        $actual = [
            'nombre' => $existente->nombre,
            'departamento' => $existente->departamento?->nombre ?? '',
            'precio_compra' => (float) $existente->precio_compra,
            'precio_venta' => (float) $existente->precio_venta,
            'controlar_stock' => (bool) $existente->controlar_stock,
            'stock_actual' => (int) $existente->stock_actual,
            'stock_minimo' => (int) $existente->stock_minimo,
            'mostrar_boton_rapido' => (bool) $existente->mostrar_boton_rapido,
            'activo' => (bool) $existente->activo,
        ];

        $cambios = [];
        foreach ($actual as $campo => $antes) {
            $despues = $valores[$campo];
            $distinto = $campo === 'departamento' ? mb_strtolower($antes) !== mb_strtolower($despues) : $antes !== $despues;
            if ($distinto) {
                $cambios[$campo] = ['antes' => $antes, 'despues' => $despues];
            }
        }

        return $cambios;
    }
}
