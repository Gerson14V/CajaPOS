import { expect, test, type Page } from '@playwright/test';
import { api, ingresar, reiniciarBase } from './ayudantes';

// PNG de 1×1 píxel válido
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.describe.configure({ mode: 'serial' });

async function pasoNombre(page: Page, nombre: string) {
  await expect(page.getByRole('heading', { name: '¿Cómo se llama su negocio?' })).toBeVisible();
  await page.getByLabel('Nombre del negocio').fill(nombre);
  await page.getByRole('button', { name: 'Siguiente' }).click();
}

test('S-ASI-02: cancelar el asistente a mitad no guarda nada y la contraseña temporal sigue sirviendo', async ({ page }) => {
  reiniciarBase('vacia');
  await ingresar(page, 'admin', 'admin123');
  await pasoNombre(page, 'Negocio a medias');
  await expect(page.getByRole('heading', { name: 'Logo del negocio' })).toBeVisible();

  // Se cierra la ventana (recarga) a mitad del asistente: sin turno abierto se vuelve a ingresar
  // (comportamiento de PosContext) y el asistente empieza de nuevo
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Bienvenido a CajaPOS' })).toBeVisible();
  await ingresar(page, 'admin', 'admin123');
  await expect(page.getByRole('heading', { name: '¿Cómo se llama su negocio?' })).toBeVisible();
  await expect(page.getByLabel('Nombre del negocio')).toHaveValue('');
  const login = await api(null, 'POST', '/auth/login', { username: 'admin', password: 'admin123' });
  expect(login.status).toBe(200);
  const config = await api(login.datos.token, 'GET', '/configuracion');
  expect(config.datos.nombre_negocio).toBe('Mi negocio');
  expect(config.datos.asistente_completado).toBe('0');
  // Mientras no se complete, nadie abre turno
  expect((await api(login.datos.token, 'POST', '/turnos/abrir', { monto_inicial: 0 })).status).toBe(422);
});

test('S-ASI-01, S-ASI-03, S-ASI-04: asistente completo con logo inválido, contraseñas que no coinciden y luego bien', async ({ page }) => {
  reiniciarBase('vacia');
  await ingresar(page, 'admin', 'admin123');
  await pasoNombre(page, '  Pulpería La Ñapa "El Sol"  ');

  // Logo inválido (un .txt) y luego uno válido
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.txt', mimeType: 'text/plain', buffer: Buffer.from('no soy imagen') });
  await expect(page.getByRole('alert').or(page.locator('.alert-danger'))).toContainText(/logo/i);
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByAltText('Logo actual')).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente' }).click();

  // Tema y papel
  await page.getByRole('button', { name: /Verde bosque/ }).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('radio', { name: /58 mm/ }).or(page.getByRole('button', { name: /58 mm/ })).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();

  // Contraseña: no coinciden, muy corta, igual a la temporal y por fin una buena
  const nueva = page.getByLabel('Contraseña nueva');
  const repetida = page.getByLabel('Repítala');
  const terminar = page.getByRole('button', { name: /Terminar y abrir la caja/ });
  await nueva.fill('clave-nueva-1');
  await repetida.fill('clave-nueva-2');
  await terminar.click();
  await expect(page.getByText('Las contraseñas no coinciden.')).toBeVisible();
  await nueva.fill('abc');
  await repetida.fill('abc');
  await terminar.click();
  await expect(page.getByText(/al menos 6 caracteres/)).toBeVisible();
  await nueva.fill('admin123');
  await repetida.fill('admin123');
  await terminar.click();
  await expect(page.getByText(/distinta de la temporal/)).toBeVisible();
  await nueva.fill('clave-nueva-1');
  await repetida.fill('clave-nueva-1');
  await terminar.click();

  await expect(page.getByRole('heading', { name: 'Abrir turno' })).toBeVisible();
  // La temporal ya no sirve; la nueva sí
  expect((await api(null, 'POST', '/auth/login', { username: 'admin', password: 'admin123' })).status).toBe(422);
  const login = await api(null, 'POST', '/auth/login', { username: 'admin', password: 'clave-nueva-1' });
  expect(login.status).toBe(200);
  const config = (await api(login.datos.token, 'GET', '/configuracion')).datos;
  expect(config).toMatchObject({ nombre_negocio: 'Pulpería La Ñapa "El Sol"', tema_color: 'verde', ancho_papel_mm: '58', asistente_completado: '1' });
  expect(config.logo_archivo).toBeTruthy();
  // Limpieza: el logo de prueba no queda en la carpeta de CajaPOS
  expect((await api(login.datos.token, 'DELETE', '/configuracion/logo')).status).toBe(200);
});
