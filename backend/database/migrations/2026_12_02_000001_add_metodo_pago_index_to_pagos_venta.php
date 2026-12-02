<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * El último fiado de cada cliente (pantalla y catálogo de clientes) buscaba entre
 * todas las ventas del historial; con este índice parte solo de los pagos a crédito.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pagos_venta', function (Blueprint $table) {
            $table->index(['metodo_pago', 'venta_id']);
        });
    }

    public function down(): void
    {
        Schema::table('pagos_venta', function (Blueprint $table) {
            $table->dropIndex(['metodo_pago', 'venta_id']);
        });
    }
};
