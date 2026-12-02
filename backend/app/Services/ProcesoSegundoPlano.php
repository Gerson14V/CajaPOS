<?php

namespace App\Services;

/**
 * Lanza un comando artisan como proceso aparte y vuelve de inmediato: el servidor
 * (`php -S`) atiende una petición a la vez, así que las tareas pesadas (respaldos,
 * CSV) nunca corren dentro de una petición.
 */
class ProcesoSegundoPlano
{
    public function artisan(string $comando, string ...$argumentos): void
    {
        $partes = [escapeshellarg(PHP_BINARY)];
        // El proceso hijo usa el mismo php.ini que el servidor (extensiones como pdo_sqlite)
        if ($ini = php_ini_loaded_file()) {
            $partes[] = '-c ' . escapeshellarg($ini);
        }
        $partes[] = escapeshellarg(base_path('artisan'));
        $partes[] = $comando;
        foreach ($argumentos as $argumento) {
            $partes[] = escapeshellarg($argumento);
        }
        $linea = implode(' ', $partes);

        if (PHP_OS_FAMILY === 'Windows') {
            pclose(popen('start "" /B ' . $linea . ' > NUL 2>&1', 'r'));
        } else {
            exec($linea . ' > /dev/null 2>&1 &');
        }
    }
}
