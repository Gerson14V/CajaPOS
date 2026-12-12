<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Migración aditiva: efectivo que se deja en la gaveta al cerrar el turno para el
 * siguiente (lo demás va a la caja fuerte). Vacío en los turnos anteriores a este
 * cambio: se interpreta como "se dejó todo lo contado". No modifica datos guardados.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('turnos_caja', 'efectivo_dejado_caja')) {
            Schema::table('turnos_caja', function (Blueprint $table) {
                $table->decimal('efectivo_dejado_caja', 10, 2)->nullable();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('turnos_caja', 'efectivo_dejado_caja')) {
            Schema::table('turnos_caja', function (Blueprint $table) {
                $table->dropColumn('efectivo_dejado_caja');
            });
        }
    }
};
