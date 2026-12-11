<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Excel diario (Ventas_Diarias_CajaPOS.xlsx): carpeta configurable y el resultado de la
 * última generación, que Configuración muestra como aviso si el archivo no se pudo guardar.
 */
return new class extends Migration
{
    private const CLAVES = [
        'ruta_excel_diario' => 'Carpeta del Excel diario (vacío: la carpeta de reportes)',
        'excel_diario_estado' => 'Resultado de la última generación del Excel diario',
    ];

    public function up(): void
    {
        foreach (self::CLAVES as $clave => $descripcion) {
            if (! DB::table('configuracion_sistema')->where('clave', $clave)->exists()) {
                DB::table('configuracion_sistema')->insert([
                    'clave' => $clave, 'valor' => '', 'descripcion' => $descripcion,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        }
    }

    public function down(): void
    {
        DB::table('configuracion_sistema')->whereIn('clave', array_keys(self::CLAVES))->delete();
    }
};
