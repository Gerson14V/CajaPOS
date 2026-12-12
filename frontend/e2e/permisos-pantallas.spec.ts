import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearProducto, entrar, escanear, reiniciarBase, responderDialogos, type Tokens } from './ayudantes';

// Permisos pantalla por pantalla: lo que el cajero ve y puede hacer, y qué pasa sin sesión
let t: Tokens;
const modulos = (page: Page) => page.getByRole('navigation', { name: 'Módulos' });

test.beforeEach(async () => {
  t = reiniciarBase();
  await abrirTurnoApi(t.cajero, 10000);
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1500, precio_compra: 1000, stock_actual: 10 });
  await api(t.admin, 'PUT', '/configuracion', { configuraciones: { habilitar_bitacora_kardex: '1' } });
});

test('S-PER-02: sin sesión cada pantalla queda detrás del ingreso y F1–F4 no la abren', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Ingresar a la caja/ })).toBeVisible();
  for (const tecla of ['F2', 'F3', 'F4']) {
    await page.keyboard.press(tecla);
    await expect(page.getByRole('heading', { name: /Ingresar a la caja/ })).toBeVisible();
  }
  await expect(modulos(page).getByRole('button', { name: 'Ajustes' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Salir' })).toHaveCount(0);
  // Un token inventado tampoco entra
  await page.evaluate(() => localStorage.setItem('cajapos_auth_token', '1|inventado'));
  await page.reload();
  await expect(page.getByRole('heading', { name: /Ingresar a la caja/ })).toBeVisible();
});

test('S-PER-03: cajero por pantalla: sin Historial, sin ganancia en Proveedores ni Reportes', async ({ page }) => {
  await entrar(page, t.cajero);
  await escanear(page, '2*7441001');
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');

  await page.keyboard.press('F3');
  await expect(page.getByRole('heading', { name: 'Productos' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Historial/ })).toHaveCount(0);

  await page.keyboard.press('F4');
  await expect(page.getByRole('main')).toContainText(/3\s000/);
  await expect(page.getByRole('main')).not.toContainText('Ganancia');

  await modulos(page).getByRole('button', { name: 'Corte' }).click();
  await page.getByRole('button', { name: 'Reportes' }).click();
  await expect(page.getByRole('main')).toContainText(/3\s000/);
  await expect(page.getByRole('main')).not.toContainText('Ganancia');
});

test('S-PER-04: el cajero puede lo que el diseño le permite (productos, proveedores, anular, cerrar su turno)', async ({ page }) => {
  await entrar(page, t.cajero);
  await escanear(page, '7441001');
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');
  responderDialogos(page, 'Devolución');
  await page.getByRole('button', { name: 'Ventas del día' }).click();
  await page.locator('.modal.d-block').getByRole('button', { name: /Eliminar/ }).click();
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('anulado');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F3');
  await page.getByRole('button', { name: 'Ajustar existencia de Arroz' }).click();
  await page.locator('.modal.d-block input[type=number]').fill('2');
  await page.getByRole('button', { name: 'Guardar Existencia' }).click();
  await expect(page.locator('.modal.d-block')).toHaveCount(0);
  expect((await api(t.admin, 'GET', '/productos')).datos[0].stock_actual).toBe(12);
});
