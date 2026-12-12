import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, entrar, reiniciarBase, responderDialogos, type Tokens } from './ayudantes';
import { TMP } from './rutas';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const TEMAS = ['Azul neutro', 'Verde bosque', 'Turquesa', 'Morado', 'Vino', 'Terracota', 'Café', 'Grafito'];

let t: Tokens;

test.beforeEach(async ({ page }) => {
  t = reiniciarBase();
  await abrirTurnoApi(t.admin, 5000);
  await entrar(page, t.admin);
  await page.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible();
});

const seccion = (page: Page, nombre: string) => page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: nombre }).click();
// Las etiquetas de Ajustes no están asociadas a su campo (anotado como mejora): se busca el campo que sigue
const campo = (page: Page, etiqueta: string) =>
  page.locator('label', { hasText: etiqueta }).first().locator('xpath=following-sibling::*[self::input or self::select or self::textarea or self::div][1]').locator('xpath=descendant-or-self::*[self::input or self::select or self::textarea][1]');
const mensaje = (page: Page) => page.locator('.alert').first();
const config = async () => (await api(t.admin, 'GET', '/configuracion')).datos as Record<string, string>;
const guardar = (page: Page) => page.getByRole('button', { name: 'Guardar cambios' }).click();

test('S-CFG-01: datos del negocio con tildes se guardan y se ven en la barra', async ({ page }) => {
  await seccion(page, 'Datos y logo');
  await campo(page, 'Nombre del Negocio').fill('Pulpería La Ñapa "Doña Inés"');
  await guardar(page);
  await expect(mensaje(page)).toContainText('Cambios guardados');
  await expect.poll(async () => (await config()).nombre_negocio).toBe('Pulpería La Ñapa "Doña Inés"');
  await expect(page.getByRole('navigation', { name: 'Módulos' }).getByTitle('Pulpería La Ñapa "Doña Inés"')).toBeVisible();
});

test('S-CFG-03: cambios sin guardar piden confirmación; Descartar y Ctrl+S', async ({ page }) => {
  await seccion(page, 'Datos y logo');
  await campo(page, 'Nombre del Negocio').fill('Nombre sin guardar');
  await expect(page.getByText('Hay cambios sin guardar')).toBeVisible();
  const respuestas = [false, true];
  const vistos: string[] = [];
  page.on('dialog', async (d) => {
    vistos.push(d.message());
    if (respuestas.shift()) await d.accept();
    else await d.dismiss();
  });
  await seccion(page, 'Tiquete');
  await expect(campo(page, 'Nombre del Negocio')).toHaveValue('Nombre sin guardar');
  await seccion(page, 'Tiquete');
  expect(vistos[0]).toContain('cambios sin guardar');
  await seccion(page, 'Datos y logo');
  await expect(campo(page, 'Nombre del Negocio')).toHaveValue('Pulpería de prueba');

  await campo(page, 'Nombre del Negocio').fill('Otro nombre');
  await page.getByRole('button', { name: 'Descartar' }).click();
  await expect(campo(page, 'Nombre del Negocio')).toHaveValue('Pulpería de prueba');

  await campo(page, 'Nombre del Negocio').fill('Guardado con Ctrl S');
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await config()).nombre_negocio).toBe('Guardado con Ctrl S');
});

// Rutas de Windows (C:\\...) solo se pueden validar en Windows: ver ReglasNegocio/Personalizacion y la lista manual
test('S-CFG-04: ruta completa con espacios y tildes se guarda; relativa se rechaza', async ({ page }) => {
  const ruta = path.join(TMP, 'Respaldos de la Pulpería');
  await seccion(page, 'Respaldos');
  await campo(page, 'Carpeta Local de Respaldos').fill(ruta);
  await guardar(page);
  await expect(mensaje(page)).toContainText('Cambios guardados');
  expect((await config()).ruta_respaldo_local).toBe(ruta);
  await campo(page, 'Carpeta Local de Respaldos').fill('respaldos');
  await guardar(page);
  await expect(mensaje(page)).toHaveClass(/alert-danger/);
  expect((await config()).ruta_respaldo_local).toBe(ruta);
});

test('S-CFG-05: los 8 temas en claro y oscuro cambian los colores; el modo se recuerda por usuario', async ({ page }) => {
  await seccion(page, 'Tema de color');
  const colores = new Set<string>();
  for (const modo of ['light', 'dark']) {
    if (modo === 'dark') await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', modo);
    for (const tema of TEMAS) {
      await page.getByRole('button', { name: new RegExp(tema) }).first().click();
      const valores = await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        return [css.getPropertyValue('--color-primario').trim(), css.getPropertyValue('--color-fondo').trim(), css.getPropertyValue('--color-texto').trim()];
      });
      expect(valores.every((v) => v !== ''), `${tema} ${modo}: variables definidas`).toBe(true);
      expect(valores[1], `${tema} ${modo}: texto distinto del fondo`).not.toBe(valores[2]);
      colores.add(`${modo}:${valores[0]}`);
    }
  }
  expect(colores.size, 'cada tema y modo tiene su color primario').toBe(16);
  await page.getByRole('button', { name: /Vino/ }).first().click();
  await guardar(page);
  await expect.poll(async () => (await config()).tema_color).toBe('vino');
  const yo = (await api(t.admin, 'GET', '/auth/me')).datos.usuario;
  expect(yo.tema_preferido).toBe('dark');
});

test('S-CFG-06: subir y quitar el logo del negocio', async ({ page }) => {
  await seccion(page, 'Datos y logo');
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect.poll(async () => (await config()).logo_archivo).toBeTruthy();
  await expect(page.getByRole('navigation', { name: 'Módulos' }).locator('img')).toBeVisible();
  responderDialogos(page);
  await page.getByRole('button', { name: 'Quitar logo' }).click();
  await expect.poll(async () => (await config()).logo_archivo ?? '').toBe('');
});

test('S-USR-01..03: crear cajero, repetido rechazado, cambiar rol y eliminar', async ({ page }) => {
  await seccion(page, 'Cajeros');
  await page.getByPlaceholder('Nombre completo').fill('María Fernández');
  await page.getByPlaceholder('Usuario login').fill('maria');
  await page.getByPlaceholder('Contraseña').fill('clave-maria');
  await page.getByRole('button', { name: 'Crear Usuario' }).click();
  await expect(page.getByText('María Fernández')).toBeVisible();
  await page.getByPlaceholder('Nombre completo').fill('Otra María');
  await page.getByPlaceholder('Usuario login').fill('MARIA');
  await page.getByPlaceholder('Contraseña').fill('clave-maria');
  await page.getByRole('button', { name: 'Crear Usuario' }).click();
  await expect(mensaje(page)).toHaveClass(/alert-danger/);

  const fila = page.getByRole('row').filter({ hasText: 'María Fernández' });
  responderDialogos(page);
  await fila.getByRole('button', { name: /Cambiar a ADMIN/ }).click();
  await expect(fila).toContainText(/admin/i);
  await fila.getByRole('button', { name: /Eliminar|Desactivar/ }).click();
  await expect(page.getByRole('row').filter({ hasText: 'María Fernández' })).toHaveCount(0);
  const login = await api(null, 'POST', '/auth/login', { username: 'maria', password: 'clave-maria' });
  expect(login.status).toBe(422);
});

test('S-RES-01, S-RES-03, S-EXC-01: respaldo manual, USB conectada y regenerar Excel diario', async ({ page }) => {
  const usb = path.join(TMP, 'usb');
  await seccion(page, 'Respaldos');
  await campo(page, 'Ruta de Llave Maya').fill(usb);
  await guardar(page);
  await expect(mensaje(page)).toContainText('Cambios guardados');
  const antes = readdirSync(path.join(TMP, 'respaldos')).length;
  await page.getByRole('button', { name: /Respaldar ahora/ }).click();
  await expect.poll(() => readdirSync(path.join(TMP, 'respaldos')).length, { timeout: 30_000 }).toBeGreaterThan(antes);
  await expect.poll(() => existsSync(usb) && readdirSync(usb, { recursive: true }).some((f) => String(f).endsWith('.sqlite')), { timeout: 30_000 }).toBe(true);

  await page.getByRole('button', { name: /Regenerar Excel diario/ }).click();
  await expect.poll(() => existsSync(path.join(TMP, 'excel', 'Ventas_Diarias_CajaPOS.xlsx')), { timeout: 30_000 }).toBe(true);
});

test('S-RES-04: USB configurada pero desconectada no impide el respaldo local', async ({ page }) => {
  await seccion(page, 'Respaldos');
  await campo(page, 'Ruta de Llave Maya').fill('/media/usb-que-no-esta/CajaPOS');
  await guardar(page);
  await expect(mensaje(page)).toContainText('Cambios guardados');
  await page.getByRole('button', { name: /Respaldar ahora/ }).click();
  const manual = () => readdirSync(path.join(TMP, 'respaldos')).filter((f) => f.endsWith('_manual.sqlite'));
  await expect.poll(() => manual().length, { timeout: 30_000 }).toBe(1);
  // Sin la USB el respaldo local queda bien y no se registra como error
  await expect.poll(async () => (await config()).ultimo_respaldo ?? '', { timeout: 30_000 }).toContain('copiado_usb');
  const ultimo = JSON.parse((await config()).ultimo_respaldo);
  expect(ultimo.error).toBeUndefined();
  expect(ultimo.copiado_usb).toBe(false);
});
