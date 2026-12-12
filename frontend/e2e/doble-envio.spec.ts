import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearCliente, crearProducto, entrar, escanear, reiniciarBase, type Tokens } from './ayudantes';

// Doble clic o doble Enter (dedo nervioso, mouse que rebota): nada debe quedar repetido
let t: Tokens;
let turnoId: number;

test.beforeEach(async ({ page }) => {
  t = reiniciarBase();
  turnoId = (await abrirTurnoApi(t.admin, 10000)).id;
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1000, stock_actual: 50 });
  await entrar(page, t.admin);
});

const modal = (page: Page) => page.locator('.modal.d-block');

test('S-DOB-01: doble clic en Poner en espera guarda un solo ticket', async ({ page }) => {
  await escanear(page, '7441001');
  await page.getByRole('button', { name: 'Poner en espera' }).dblclick();
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('espera');
  await page.waitForTimeout(800);
  const espera = (await api(t.admin, 'GET', `/ventas?turno_id=${turnoId}&estado=en_espera`)).datos;
  expect(espera).toHaveLength(1);
});

test('S-DOB-02: doble clic al guardar un cliente nuevo crea uno solo', async ({ page }) => {
  await page.keyboard.press('F2');
  await page.getByRole('button', { name: 'Nuevo cliente' }).click();
  await modal(page).locator('input').nth(0).fill('Cliente Único');
  await page.getByRole('button', { name: 'Guardar Cliente' }).dblclick();
  await expect(modal(page)).toBeHidden();
  await page.waitForTimeout(800);
  expect((await api(t.admin, 'GET', '/clientes')).datos.filter((c: { nombre: string }) => c.nombre === 'Cliente Único')).toHaveLength(1);
});

test('S-DOB-03: doble clic al confirmar un abono lo registra una vez', async ({ page }) => {
  const cliente = await crearCliente(t.admin, 'Rosa');
  await api(t.admin, 'POST', '/ventas', { idempotency_key: 'f1', turno_id: turnoId, estado: 'completada', cliente_id: cliente.id,
    items: [{ producto_id: 1, cantidad: 3 }], pagos: [{ metodo_pago: 'credito', monto: 3000 }] });
  await page.reload();
  await page.getByRole('button', { name: /Continuar este turno/ }).click();
  await page.keyboard.press('F2');
  await page.getByText('Rosa').first().click();
  await page.getByRole('button', { name: 'Registrar abono' }).click();
  await modal(page).locator('input[type=number]').fill('1000');
  await modal(page).locator('input[type=text], input:not([type])').last().fill('Abono');
  await page.getByRole('button', { name: 'Confirmar Operación' }).dblclick();
  await expect(modal(page)).toBeHidden();
  await page.waitForTimeout(800);
  const deuda = (await api(t.admin, 'GET', '/clientes')).datos.find((c: { id: number }) => c.id === cliente.id).saldo_deudor;
  expect(Number(deuda)).toBe(2000);
});

test('S-DOB-04: doble Enter en una entrada F7 la registra una vez', async ({ page }) => {
  await page.keyboard.press('F7');
  await modal(page).locator('input[type=number]').fill('500');
  await modal(page).getByPlaceholder(/Pago a proveedor/).fill('Monedas');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('Entrada');
  await page.waitForTimeout(800);
  expect((await api(t.admin, 'GET', `/turnos/${turnoId}/efectivo`)).datos.efectivo_disponible).toBe(10500);
});

test('S-DOB-05: doble clic al ajustar existencias suma una sola vez', async ({ page }) => {
  await page.keyboard.press('F3');
  await page.getByRole('button', { name: 'Ajustar existencia de Arroz' }).click();
  await page.locator('.modal.d-block input[type=number]').fill('5');
  await page.getByRole('button', { name: 'Guardar Existencia' }).dblclick();
  await expect(modal(page)).toBeHidden();
  await page.waitForTimeout(800);
  expect((await api(t.admin, 'GET', '/productos')).datos[0].stock_actual).toBe(55);
});

test('S-DOB-06: doble clic al crear un cajero no muestra error ni lo duplica', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: 'Cajeros' }).click();
  await page.getByPlaceholder('Nombre completo').fill('Pedro');
  await page.getByPlaceholder('Usuario login').fill('pedro');
  await page.getByPlaceholder('Contraseña').fill('clave-pedro');
  await page.getByRole('button', { name: 'Crear Usuario' }).dblclick();
  await expect(page.getByRole('row').filter({ hasText: 'Pedro' })).toHaveCount(1);
  await page.waitForTimeout(800);
  expect((await api(t.admin, 'GET', '/usuarios')).datos.filter((u: { username: string }) => u.username === 'pedro')).toHaveLength(1);
});
