import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearCliente, crearProducto, entrar, escanear, reiniciarBase, type Tokens } from './ayudantes';

// Registros que se desactivan desde otra pantalla (o por el admin) mientras la caja los usa
let t: Tokens;

test.beforeEach(async () => {
  t = reiniciarBase();
  await abrirTurnoApi(t.cajero, 10000);
});

const aviso = (page: Page) => page.locator('.cajapos-aviso-flotante');
const linea = (page: Page, nombre: string) => page.getByRole('region', { name: 'Venta en curso' }).getByRole('row').filter({ hasText: nombre });

test('S-DES-01: producto desactivado con el tiquete abierto: avisa al cobrar y no pierde el tiquete', async ({ page }) => {
  const arroz = await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz' });
  await entrar(page, t.cajero);
  await escanear(page, '7441001');
  expect((await api(t.admin, 'PUT', `/productos/${arroz.id}`, { activo: false })).status).toBe(200);
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('eliminado o desactivado');
  await page.keyboard.press('Escape');
  await expect(linea(page, 'Arroz')).toBeVisible();
  expect((await api(t.admin, 'GET', '/ventas')).datos).toHaveLength(0);
});

test('S-DES-02: cliente desactivado después de elegirlo para fiar: el fiado se rechaza', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz' });
  const cliente = await crearCliente(t.admin, 'Rosa');
  await entrar(page, t.cajero);
  await escanear(page, '7441001');
  await page.keyboard.press('F12');
  await page.getByRole('radio', { name: 'Crédito (fiado)' }).click();
  await page.locator('.modal.d-block select').selectOption({ value: String(cliente.id) });
  expect((await api(t.admin, 'PUT', `/clientes/${cliente.id}`, { activo: false })).status).toBe(200);
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await expect(aviso(page).or(page.locator('.modal.d-block .alert-danger'))).toContainText('desactivado');
  expect((await api(t.admin, 'GET', '/ventas')).datos).toHaveLength(0);
});

test('S-DES-03: cajero desactivado por el admin durante su turno vuelve al ingreso y ya no entra', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz' });
  await entrar(page, t.cajero);
  const yo = (await api(t.cajero, 'GET', '/auth/me')).datos.usuario;
  // No se puede desactivar con el turno abierto (se protege el arqueo): se cierra primero
  const turno = (await api(t.admin, 'GET', '/turnos/activo')).datos.turno_activo;
  expect((await api(t.admin, 'PUT', `/usuarios/${yo.id}`, { activo: false })).status).toBe(422);
  expect((await api(t.admin, 'POST', `/turnos/${turno.id}/cerrar`, { total_efectivo_contado: 10000 })).status).toBe(200);
  expect((await api(t.admin, 'PUT', `/usuarios/${yo.id}`, { activo: false })).status).toBe(200);
  await escanear(page, '7441001');
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Ingresar a la caja/ })).toBeVisible();
  expect((await api(null, 'POST', '/auth/login', { username: 'cajero', password: 'cajero-e2e' })).status).toBe(422);
});

test('S-DES-05: turno cerrado desde otra sesión mientras el cajero vende: avisa y pide abrir turno', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz' });
  await entrar(page, t.cajero);
  await escanear(page, '7441001');
  const turno = (await api(t.admin, 'GET', '/turnos/activo')).datos.turno_activo;
  expect((await api(t.admin, 'POST', `/turnos/${turno.id}/cerrar`, { total_efectivo_contado: 10000 })).status).toBe(200);
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/turno de caja se encuentra cerrado/)).toBeVisible();
  // La caja se entera de que el turno ya no está abierto y pide abrir uno nuevo
  await expect(page.getByRole('heading', { name: 'Abrir turno' })).toBeVisible();
  expect((await api(t.admin, 'GET', '/ventas')).datos).toHaveLength(0);
});
