<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Migración aditiva: diferencia entre lo que pone el cajero al abrir y lo que
 * dejó el turno anterior (alerta de arqueo entre turnos). Vacío en el primer turno
 * y en los anteriores a este cambio. No modifica datos guardados.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('turnos_caja', 'diferencia_apertura')) {
            Schema::table('turnos_caja', function (Blueprint $table) {
                $table->decimal('diferencia_apertura', 10, 2)->nullable();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('turnos_caja', 'diferencia_apertura')) {
            Schema::table('turnos_caja', function (Blueprint $table) {
                $table->dropColumn('diferencia_apertura');
            });
        }
    }
};
