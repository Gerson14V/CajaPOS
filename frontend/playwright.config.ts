import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { BASE, STORAGE, TMP } from './e2e/rutas';

/**
 * Pruebas punta a punta (solo desarrollo; no entran al build ni al instalador).
 * Levanta el backend real de CajaPOS con una base SQLite de prueba que se recrea en cada
 * corrida y la interfaz compilada, y las prueba en Chromium como lo usaría la caja.
 *
 * Correr: npm run e2e   (Chromium: CAJAPOS_E2E_CHROMIUM o /snap/bin/chromium si existe)
 */
const chromium = process.env.CAJAPOS_E2E_CHROMIUM ?? (existsSync('/snap/bin/chromium') ? '/snap/bin/chromium' : undefined);

export default defineConfig({
  testDir: './e2e',
  // Una sola caja y `php -S` de un hilo: las pruebas comparten base y corren una tras otra
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e/.tmp/reporte' }]],
  outputDir: 'e2e/.tmp/resultados',
  use: {
    baseURL: 'http://127.0.0.1:4181',
    viewport: { width: 1366, height: 768 },
    locale: 'es-CR',
    timezoneId: 'America/Costa_Rica',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: chromium ? { executablePath: chromium } : {},
  },
  webServer: [
    {
      // php -S como en la caja (un hilo); EGPCS para que Laravel vea LARAVEL_STORAGE_PATH y DB_DATABASE
      command: `LARAVEL_STORAGE_PATH="${STORAGE}" php ../../frontend/e2e/preparar_base.php "${BASE}" "${TMP}" vacia > /dev/null && php -d variables_order=EGPCS -S 127.0.0.1:8181 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php`,
      cwd: '../backend/public',
      // Caché en memoria: el límite de 10 ingresos por minuto (probado en el backend) no frena la suite
      env: { ...process.env, DB_DATABASE: BASE, CACHE_STORE: 'array', LARAVEL_STORAGE_PATH: STORAGE } as Record<string, string>,
      url: 'http://127.0.0.1:8181/up',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npm run build && npx vite preview --config e2e/vite.e2e.config.ts --host 127.0.0.1',
      url: 'http://127.0.0.1:4181',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
