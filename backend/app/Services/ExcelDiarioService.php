<?php

namespace App\Services;

use App\Models\ConfiguracionSistema;
use App\Models\TurnoCaja;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

/**
 * Excel diario (Ventas_Diarias_CajaPOS.xlsx), como el de PanPOS: una fila por día con las
 * ventas y el arqueo de los turnos cerrados que se abrieron ese día, y el total acumulado.
 *
 * Se regenera completo desde la base con `php artisan cajapos:excel-diario` al cerrar cada
 * turno (o con el botón de Configuración). Es un .xlsx real armado con ZipArchive (la
 * extensión zip de PHP que ya trae CajaPOS), sin librerías.
 */
class ExcelDiarioService
{
    public const ARCHIVO = 'Ventas_Diarias_CajaPOS.xlsx';

    public const HOJA = 'Ventas_Diarias_CajaPOS';

    public const ENCABEZADOS = ['Fecha', 'Ventas Totales del Día', 'Efectivo Esperado', 'Efectivo Contado', 'Estado de Caja', 'Alerta entre turnos'];

    // Índices de estilo (cellXfs de styles.xml)
    private const ESTILO_TITULO = 1;

    private const ESTILO_ACTUALIZADO = 2;

    private const ESTILO_ENCABEZADO = 3;

    private const ESTILO_FECHA = 4;

    private const ESTILO_MONTO = 5;

    private const ESTILO_ESTADO = ['FALTANTE' => 6, 'EXACTO' => 7, 'SOBRANTE' => 8];

    private const ESTILO_TOTAL_ETIQUETA = 9;

    private const ESTILO_TOTAL_MONTO = 10;

    private const ESTILO_TOTAL_VACIO = 11;

    private const ESTILO_SIN_DATOS = 12;

    private const ESTILO_ALERTA = 13;

    private const ESTILO_SIN_ALERTA = 14;

    public function __construct(private CsvService $csv) {}

    /**
     * Una fila por día (fecha de apertura de los turnos cerrados), en orden.
     *
     * @return list<array{fecha: string, ventas: float, esperado: float, contado: float, diferencia: float, estado: string, alerta_apertura: float}>
     */
    public function filas(): array
    {
        // Mismo criterio que el corte de turno: lo cobrado (todas las formas de pago) en ventas completadas
        $ventasPorTurno = DB::table('pagos_venta')
            ->join('ventas', 'pagos_venta.venta_id', '=', 'ventas.id')
            ->where('ventas.estado', 'completada')
            ->selectRaw('ventas.turno_id, SUM(pagos_venta.monto) as total')
            ->groupBy('ventas.turno_id')
            ->pluck('total', 'turno_id');

        $dias = [];
        $turnos = TurnoCaja::where('estado', 'cerrado')->orderBy('fecha_apertura')->orderBy('id')
            ->get(['id', 'fecha_apertura', 'monto_inicial', 'total_efectivo_esperado', 'diferencia_arqueo', 'diferencia_apertura']);
        foreach ($turnos as $turno) {
            $fecha = $turno->fecha_apertura->toDateString();
            $alerta = (float) $turno->diferencia_apertura;
            if (! isset($dias[$fecha])) {
                // El día arranca con la apertura del primer turno (ya incluye su alerta, si la tuvo)
                $dias[$fecha] = ['ventas' => 0.0, 'esperado' => (float) $turno->monto_inicial, 'diferencia' => 0.0, 'alerta' => 0.0];
            } else {
                // Turnos siguientes: su apertura es lo que dejó el anterior (no se suma de nuevo);
                // solo entra la diferencia al abrir, aparte de ventas y sobrantes/faltantes
                $dias[$fecha]['esperado'] += $alerta;
            }
            $dias[$fecha]['ventas'] += (float) ($ventasPorTurno[$turno->id] ?? 0);
            $dias[$fecha]['esperado'] += (float) $turno->total_efectivo_esperado - (float) $turno->monto_inicial;
            $dias[$fecha]['diferencia'] += (float) $turno->diferencia_arqueo;
            $dias[$fecha]['alerta'] += $alerta;
        }

        $filas = [];
        foreach ($dias as $fecha => $dia) {
            // Redondeo a céntimos: 0.0000001 de diferencia es una caja exacta (+ 0.0 quita el -0)
            $diferencia = round($dia['diferencia'], 2) + 0.0;
            $filas[] = [
                'fecha' => $fecha,
                'ventas' => round($dia['ventas'], 2),
                'esperado' => round($dia['esperado'], 2),
                'contado' => round($dia['esperado'] + $dia['diferencia'], 2),
                'diferencia' => $diferencia,
                'estado' => $diferencia < 0 ? 'FALTANTE' : ($diferencia > 0 ? 'SOBRANTE' : 'EXACTO'),
                'alerta_apertura' => round($dia['alerta'], 2) + 0.0,
            ];
        }

        return $filas;
    }

    /** Texto de la columna "Alerta entre turnos" (vacío si cada turno abrió con lo que dejó el anterior). */
    public static function textoAlerta(float $alerta): string
    {
        return $alerta == 0 ? '' : ($alerta < 0 ? 'FALTÓ AL ABRIR' : 'SOBRÓ AL ABRIR').' (₡'.number_format(abs($alerta), 2).')';
    }

    public static function textoEstado(string $estado, float $diferencia): string
    {
        return "{$estado} (₡".number_format(abs($diferencia), 2).')';
    }

    public function carpeta(): string
    {
        $ruta = trim((string) ConfiguracionSistema::where('clave', 'ruta_excel_diario')->value('valor'));
        if ($ruta === '' || (PHP_OS_FAMILY === 'Windows' && str_starts_with($ruta, '/'))) {
            return $this->csv->carpetaReportes();
        }

        return rtrim($ruta, '/\\');
    }

    /**
     * Regenera el archivo completo. Se escribe al lado (…_pendiente.xlsx) y se reemplaza el
     * definitivo; si está abierto en Excel, los datos quedan en el pendiente y se avisa.
     * El resultado queda en excel_diario_estado para Configuración.
     *
     * @return array{estado: string, ruta: string, fecha: string, mensaje: string}
     */
    public function generar(): array
    {
        $carpeta = $this->carpeta();
        $aviso = '';
        try {
            File::ensureDirectoryExists($carpeta);
            if (! is_writable($carpeta)) {
                throw new \RuntimeException('sin permiso de escritura');
            }
        } catch (\Throwable $e) {
            // Carpeta no disponible (p. ej. una USB desconectada): el Excel no se pierde
            $aviso = "No se pudo usar la carpeta {$carpeta} ({$e->getMessage()}); se guardó en la de reportes de CajaPOS.";
            Log::error("Excel diario: {$aviso}");
            $carpeta = storage_path('app/reportes');
            File::ensureDirectoryExists($carpeta);
        }

        $ruta = $carpeta.DIRECTORY_SEPARATOR.self::ARCHIVO;
        $pendiente = $carpeta.DIRECTORY_SEPARATOR.'Ventas_Diarias_CajaPOS_pendiente.xlsx';
        $this->escribirXlsx($pendiente, $this->filas());

        if (@rename($pendiente, $ruta)) {
            $resultado = ['estado' => $aviso === '' ? 'ok' : 'aviso', 'ruta' => $ruta, 'mensaje' => $aviso];
        } else {
            $mensaje = "No se pudo reemplazar {$ruta} (¿está abierto en Excel?). Los datos quedaron en {$pendiente}; "
                .'cierre el archivo: el próximo cierre de turno o el botón "Regenerar Excel diario" lo vuelve a intentar.';
            Log::error("Excel diario: {$mensaje}");
            $resultado = ['estado' => 'pendiente', 'ruta' => $pendiente, 'mensaje' => $mensaje];
        }

        return $this->guardarEstado($resultado);
    }

    /** Lo usa el comando cuando algo falla antes de poder escribir: también se avisa en Configuración. */
    public function registrarError(\Throwable $e): array
    {
        Log::error('Excel diario: no se pudo generar: '.$e->getMessage());

        return $this->guardarEstado(['estado' => 'error', 'ruta' => '', 'mensaje' => 'No se pudo generar el Excel diario: '.$e->getMessage()]);
    }

    private function guardarEstado(array $resultado): array
    {
        $resultado['fecha'] = now()->toDateTimeString();
        ConfiguracionSistema::updateOrCreate(
            ['clave' => 'excel_diario_estado'],
            ['valor' => json_encode($resultado, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]
        );

        return $resultado;
    }

    // ------------------------------------------------------------------ .xlsx

    private function escribirXlsx(string $ruta, array $filas): void
    {
        if (File::exists($ruta) && ! @unlink($ruta)) {
            throw new \RuntimeException("no se pudo reemplazar {$ruta} (¿está abierto?)");
        }
        $zip = new \ZipArchive;
        if ($zip->open($ruta, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException("no se pudo crear {$ruta}");
        }
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            .'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            .'<Default Extension="xml" ContentType="application/xml"/>'
            .'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            .'</Types>');
        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            .'</Relationships>');
        $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            .'<sheets><sheet name="'.self::HOJA.'" sheetId="1" r:id="rId1"/></sheets></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            .'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            .'</Relationships>');
        $zip->addFromString('xl/styles.xml', $this->estilosXml());
        $zip->addFromString('xl/worksheets/sheet1.xml', $this->hojaXml($filas));
        if (! $zip->close()) {
            throw new \RuntimeException("no se pudo guardar {$ruta}");
        }
    }

    /**
     * Mismo diseño que el Excel de PanPOS (título combinado, línea de actualización,
     * encabezados, montos en negrita a la derecha, total acumulado), con colores neutros.
     */
    private function estilosXml(): string
    {
        $fuente = fn (string $atributos, int $tamano, string $color) => "<font>{$atributos}<sz val=\"{$tamano}\"/><color rgb=\"FF{$color}\"/><name val=\"Segoe UI\"/><family val=\"2\"/></font>";
        $fuentes = [
            $fuente('', 10, '1E293B'),           // 0 normal
            $fuente('<b/>', 14, 'FFFFFF'),       // 1 título
            $fuente('', 9, '555555'),            // 2 actualización
            $fuente('<b/>', 10, '1E293B'),       // 3 negrita
            $fuente('<b/>', 10, '721C24'),       // 4 faltante
            $fuente('<b/>', 10, '155724'),       // 5 exacto
            $fuente('<b/>', 10, '856404'),       // 6 sobrante
            $fuente('<b/>', 11, '1E293B'),       // 7 total
            $fuente('<i/>', 10, '64748B'),       // 8 sin datos
        ];
        $relleno = fn (string $color) => "<fill><patternFill patternType=\"solid\"><fgColor rgb=\"FF{$color}\"/><bgColor indexed=\"64\"/></patternFill></fill>";
        $rellenos = [
            '<fill><patternFill patternType="none"/></fill>',     // 0 (obligatorio)
            '<fill><patternFill patternType="gray125"/></fill>',  // 1 (obligatorio)
            $relleno('2F4F74'),  // 2 título: azul oscuro neutro
            $relleno('DCE3EB'),  // 3 encabezados
            $relleno('F8D7DA'),  // 4 faltante: rojo claro
            $relleno('D4EDDA'),  // 5 exacto: verde claro
            $relleno('FFF3CD'),  // 6 sobrante: amarillo claro
            $relleno('E2E8F0'),  // 7 total
        ];
        $lado = fn (string $l) => "<{$l} style=\"thin\"><color rgb=\"FFCBD5E1\"/></{$l}>";
        $bordes = '<border><left/><right/><top/><bottom/><diagonal/></border>'
            .'<border>'.$lado('left').$lado('right').$lado('top').$lado('bottom').'<diagonal/></border>';

        // [formato, fuente, relleno, borde, alineación]
        $xf = [
            [0, 0, 0, 0, ''],
            [0, 1, 2, 1, 'center'],                    // 1 título
            [0, 2, 0, 0, 'center'],                    // 2 actualización
            [0, 3, 3, 1, 'center'],                    // 3 encabezado
            [164, 3, 0, 1, 'center'],                  // 4 fecha
            [165, 3, 0, 1, 'right'],                   // 5 monto
            [0, 4, 4, 1, 'center'],                    // 6 FALTANTE
            [0, 5, 5, 1, 'center'],                    // 7 EXACTO
            [0, 6, 6, 1, 'center'],                    // 8 SOBRANTE
            [0, 7, 7, 1, 'center'],                    // 9 total etiqueta
            [165, 7, 7, 1, 'right'],                   // 10 total monto
            [0, 7, 7, 1, ''],                          // 11 total vacío
            [0, 8, 0, 1, 'center'],                    // 12 sin datos
            [0, 6, 6, 1, 'center'],                    // 13 alerta entre turnos (amarillo)
            [0, 0, 0, 1, 'center'],                    // 14 sin alerta (solo borde)
        ];
        $xfXml = '';
        foreach ($xf as [$formato, $f, $r, $b, $alineacion]) {
            $aplica = ($formato ? ' applyNumberFormat="1"' : '').($f ? ' applyFont="1"' : '').($r ? ' applyFill="1"' : '').($b ? ' applyBorder="1"' : '');
            $xfXml .= "<xf numFmtId=\"{$formato}\" fontId=\"{$f}\" fillId=\"{$r}\" borderId=\"{$b}\" xfId=\"0\"{$aplica}"
                .($alineacion ? " applyAlignment=\"1\"><alignment horizontal=\"{$alineacion}\" vertical=\"center\"/></xf>" : '/>');
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            .'<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;₡&quot;#,##0.00"/></numFmts>'
            .'<fonts count="'.count($fuentes).'">'.implode('', $fuentes).'</fonts>'
            .'<fills count="'.count($rellenos).'">'.implode('', $rellenos).'</fills>'
            .'<borders count="2">'.$bordes.'</borders>'
            .'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            .'<cellXfs count="'.count($xf).'">'.$xfXml.'</cellXfs>'
            .'<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            .'</styleSheet>';
    }

    private function hojaXml(array $filas): string
    {
        $texto = fn (string $celda, string $valor, int $estilo) => "<c r=\"{$celda}\" s=\"{$estilo}\" t=\"inlineStr\"><is><t>"
            .htmlspecialchars($valor, ENT_XML1 | ENT_QUOTES, 'UTF-8').'</t></is></c>';
        $numero = fn (string $celda, float|int $valor, int $estilo) => "<c r=\"{$celda}\" s=\"{$estilo}\"><v>{$valor}</v></c>";
        $vacia = fn (string $celda, int $estilo) => "<c r=\"{$celda}\" s=\"{$estilo}\"/>";
        $fila = fn (int $n, string $celdas, ?float $alto = null) => "<row r=\"{$n}\"".($alto ? " ht=\"{$alto}\" customHeight=\"1\"" : '').">{$celdas}</row>";

        $xml = $fila(1, $texto('A1', 'REGISTRO DIARIO DE VENTAS Y CAJA - CAJAPOS', self::ESTILO_TITULO)
            .$vacia('B1', self::ESTILO_TITULO).$vacia('C1', self::ESTILO_TITULO).$vacia('D1', self::ESTILO_TITULO).$vacia('E1', self::ESTILO_TITULO).$vacia('F1', self::ESTILO_TITULO), 30);
        $xml .= $fila(2, $texto('A2', 'Última actualización automática: '.now()->format('d/m/Y H:i'), self::ESTILO_ACTUALIZADO));
        $encabezados = '';
        foreach (self::ENCABEZADOS as $i => $titulo) {
            $encabezados .= $texto(chr(65 + $i).'3', $titulo, self::ESTILO_ENCABEZADO);
        }
        $xml .= $fila(3, $encabezados, 22);

        $combinadas = ['A1:F1', 'A2:F2'];
        $n = 4;
        $total = 0.0;
        foreach ($filas as $dia) {
            $total += $dia['ventas'];
            // Fecha como fecha de Excel (número de días desde 1899-12-30): se puede ordenar y filtrar
            $serial = intdiv(strtotime($dia['fecha'].' 00:00:00 UTC'), 86400) + 25569;
            $xml .= $fila($n, $numero("A{$n}", $serial, self::ESTILO_FECHA)
                .$numero("B{$n}", $dia['ventas'], self::ESTILO_MONTO)
                .$numero("C{$n}", $dia['esperado'], self::ESTILO_MONTO)
                .$numero("D{$n}", $dia['contado'], self::ESTILO_MONTO)
                .$texto("E{$n}", self::textoEstado($dia['estado'], $dia['diferencia']), self::ESTILO_ESTADO[$dia['estado']])
                .($dia['alerta_apertura'] == 0 ? $vacia("F{$n}", self::ESTILO_SIN_ALERTA)
                    : $texto("F{$n}", self::textoAlerta($dia['alerta_apertura']), self::ESTILO_ALERTA)), 20);
            $n++;
        }
        if (! $filas) {
            $xml .= $fila($n, $texto("A{$n}", 'Aún no hay turnos cerrados.', self::ESTILO_SIN_DATOS)
                .$vacia("B{$n}", self::ESTILO_SIN_DATOS).$vacia("C{$n}", self::ESTILO_SIN_DATOS).$vacia("D{$n}", self::ESTILO_SIN_DATOS).$vacia("E{$n}", self::ESTILO_SIN_DATOS).$vacia("F{$n}", self::ESTILO_SIN_DATOS));
            $combinadas[] = "A{$n}:F{$n}";
            $n++;
        }
        $xml .= $fila($n, $texto("A{$n}", 'TOTAL ACUMULADO', self::ESTILO_TOTAL_ETIQUETA)
            .$numero("B{$n}", round($total, 2), self::ESTILO_TOTAL_MONTO)
            .$vacia("C{$n}", self::ESTILO_TOTAL_VACIO).$vacia("D{$n}", self::ESTILO_TOTAL_VACIO).$vacia("E{$n}", self::ESTILO_TOTAL_VACIO).$vacia("F{$n}", self::ESTILO_TOTAL_VACIO), 22);
        $combinadas[] = "C{$n}:F{$n}";

        $columnas = '';
        foreach ([1 => 20, 2 => 26, 3 => 22, 4 => 22, 5 => 30, 6 => 30] as $col => $ancho) {
            $columnas .= "<col min=\"{$col}\" max=\"{$col}\" width=\"{$ancho}\" customWidth=\"1\"/>";
        }
        $merges = implode('', array_map(fn ($r) => "<mergeCell ref=\"{$r}\"/>", $combinadas));

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            ."<dimension ref=\"A1:F{$n}\"/>"
            .'<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
            .'<sheetFormatPr defaultRowHeight="15"/>'
            ."<cols>{$columnas}</cols>"
            ."<sheetData>{$xml}</sheetData>"
            .'<mergeCells count="'.count($combinadas).'">'.$merges.'</mergeCells>'
            .'<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
            .'<pageSetup orientation="landscape"/>'
            .'</worksheet>';
    }
}
