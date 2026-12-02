<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Migración aditiva: número de turno del día (1, 2... reinicia cada día) para
 * mostrar en pantalla en lugar del id histórico. Numera los turnos existentes
 * según el día en que se abrieron.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('turnos_caja', 'numero_dia')) {
            Schema::table('turnos_caja', function (Blueprint $table) {
                $table->unsignedInteger('numero_dia')->nullable();
            });
        }

        DB::transaction(function () {
            $contadores = [];
            $turnos = DB::table('turnos_caja')
                ->whereNull('numero_dia')
                ->orderBy('fecha_apertura')
                ->orderBy('id')
                ->get(['id', 'fecha_apertura']);

            foreach ($turnos as $turno) {
                $dia = substr((string) $turno->fecha_apertura, 0, 10);
                $contadores[$dia] = ($contadores[$dia] ?? 0) + 1;
                DB::table('turnos_caja')->where('id', $turno->id)->update(['numero_dia' => $contadores[$dia]]);
            }
        });
    }

    public function down(): void
    {
        Schema::table('turnos_caja', function (Blueprint $table) {
            $table->dropColumn('numero_dia');
        });
    }
};
