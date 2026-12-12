<?php

/**
 * Pruebas punta a punta: recrea la base SQLite de prueba desde cero (migraciones + seeder)
 * y deja respaldos, reportes y Excel en una carpeta temporal, nunca en los de CajaPOS.
 *
 * Uso: php e2e/preparar_base.php <base.sqlite> <carpeta_tmp> [vacia|configurada]
 *  - vacia: como una instalación nueva (admin/admin123 y el asistente pendiente).
 *  - configurada: asistente completado, admin y cajero con contraseña de prueba.
 * Imprime en JSON los tokens de sesión del admin y del cajero (modo configurada).
 */
[$base, $tmp, $modo] = array_slice($argv, 1) + [null, null, 'configurada'];
if (! $base || ! $tmp) {
    fwrite(STDERR, "Uso: php preparar_base.php <base.sqlite> <carpeta_tmp> [vacia|configurada]\n");
    exit(1);
}
foreach (['', '-wal', '-shm', '-journal'] as $sufijo) {
    @unlink($base.$sufijo);
}
touch($base);
putenv("DB_DATABASE={$base}");
$_ENV['DB_DATABASE'] = $_SERVER['DB_DATABASE'] = $base;

$backend = dirname(__DIR__, 2).'/backend';
require $backend.'/vendor/autoload.php';
$app = require $backend.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

Illuminate\Support\Facades\Artisan::call('migrate', ['--force' => true, '--seed' => true]);

$config = fn (string $clave, string $valor) => App\Models\ConfiguracionSistema::updateOrCreate(['clave' => $clave], ['valor' => $valor]);
foreach (['respaldos' => 'ruta_respaldo_local', 'reportes' => 'ruta_reportes_csv', 'excel' => 'ruta_excel_diario'] as $carpeta => $clave) {
    @mkdir("{$tmp}/{$carpeta}", 0777, true);
    $config($clave, "{$tmp}/{$carpeta}");
}

$tokens = [];
if ($modo === 'configurada') {
    $config('asistente_completado', '1');
    $config('nombre_negocio', 'Pulpería de prueba');
    $admin = App\Models\Usuario::where('username', 'admin')->first();
    $admin->update(['password' => 'admin-e2e']);
    $cajero = App\Models\Usuario::create(['nombre' => 'Cajero de prueba', 'username' => 'cajero', 'password' => 'cajero-e2e', 'rol' => 'cajero', 'activo' => true]);
    $tokens = [
        'admin' => $admin->createToken('e2e')->plainTextToken,
        'cajero' => $cajero->createToken('e2e')->plainTextToken,
    ];
}
echo json_encode($tokens);
