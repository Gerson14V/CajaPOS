<?php

namespace Database\Seeders;

use App\Models\ConfiguracionSistema;
use App\Models\Departamento;
use App\Models\Usuario;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        // 1. Usuario Administrador inicial
        Usuario::firstOrCreate(
            ['username' => 'admin'],
            [
                'nombre' => 'Administrador',
                'password' => 'admin123', // Se encripta automáticamente por el cast 'hashed'
                'rol' => 'admin',
                'activo' => true,
                'tema_preferido' => 'light',
            ]
        );

        // 2. Parámetros iniciales de configuración del sistema
        $configuraciones = [
            ['clave' => 'nombre_negocio', 'valor' => 'Mi negocio', 'descripcion' => 'Nombre comercial mostrado en pantalla y tiquetes'],
            ['clave' => 'asistente_completado', 'valor' => '0', 'descripcion' => 'El asistente de primer arranque ya se completó (hasta entonces no se puede vender)'],
            ['clave' => 'tema_color', 'valor' => 'azul', 'descripcion' => 'Tema de color de la interfaz (uno de los 8 predefinidos)'],
            ['clave' => 'simbolo_moneda', 'valor' => '₡', 'descripcion' => 'Símbolo monetario del sistema'],
            ['clave' => 'modulo_clientes_activo', 'valor' => '1', 'descripcion' => 'Habilita o oculta el módulo de Clientes y Fiados (F2)'],
            ['clave' => 'modulo_inventario_activo', 'valor' => '1', 'descripcion' => 'Habilita o oculta el módulo de Inventario (F4)'],
            ['clave' => 'panel_botones_rapidos', 'valor' => '1', 'descripcion' => 'Muestra u oculta el panel de Botones rápidos en caja'],
            ['clave' => 'impresion_escpos_activa', 'valor' => '0', 'descripcion' => 'Activa impresión térmica ESC/POS al cobrar'],
            ['clave' => 'ancho_papel_mm', 'valor' => '80', 'descripcion' => 'Ancho de rollo térmico (58 o 80 mm)'],
            ['clave' => 'nombre_impresora', 'valor' => 'POS-80', 'descripcion' => 'Nombre o recurso compartido de impresora en Windows'],
            // Vacío = storage/app/backups de esta instalación (la base se siembra en otro equipo al armar el instalador)
            ['clave' => 'ruta_respaldo_local', 'valor' => '', 'descripcion' => 'Carpeta local de respaldos automáticos de SQLite (vacío: la de CajaPOS)'],
            ['clave' => 'ruta_respaldo_usb', 'valor' => '', 'descripcion' => 'Ruta opcional de llave maya (USB) para copia automática'],
        ];

        foreach ($configuraciones as $config) {
            ConfiguracionSistema::firstOrCreate(['clave' => $config['clave']], $config);
        }

        // 3. Departamento base para poder vender de inmediato (sin productos de ejemplo)
        Departamento::firstOrCreate(['nombre' => 'General']);
    }
}