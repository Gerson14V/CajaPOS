import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearCliente, crearProducto, entrar, escanear, reiniciarBase, responderDialogos, type Tokens } from './ayudantes';

let t: Tokens;
let arroz: { id: number };
let frijol: { id: number };

test.beforeEach(async ({ page }) => {
  t = reiniciarBase();
  await abrirTurnoApi(t.admin, 10000);
  arroz = await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1000, stock_actual: 10 });
  frijol = await crearProducto(t.admin, { codigo_barras: '7441002', nombre: 'Frijoles', precio_venta: 900, stock_actual: 10 });
  await entrar(page, t.admin);
});

const linea = (page: Page, nombre: string) => page.getByRole('region', { name: 'Venta en curso' }).getByRole('row').filter({ hasText: nombre });
const aviso = (page: Page) => page.locator('.cajapos-aviso-flotante');
const stock = async (id: number) => Number((await api(t.admin, 'GET', '/productos')).datos.find((p: { id: number }) => p.id === id).stock_actual);

/** Pone la venta en espera y espera la confirmación del servidor antes de seguir. */
async function ponerEnEspera(page: Page) {
  await page.getByRole('button', { name: 'Poner en espera' }).click();
  await expect(aviso(page)).toContainText('guardado en espera');
}

async function volverAEntrar(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /Continuar este turno/ }).click();
}

async function cobrarEfectivo(page: Page) {
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('registrada');
}

test('S-ESP-01, S-ESP-02: poner en espera, recuperar con F6 y cobrar el mismo ticket', async ({ page }) => {
  await escanear(page, '7441001');
  await escanear(page, '7441002');
  await ponerEnEspera(page);
  await expect(linea(page, 'Arroz')).toHaveCount(0);
  expect(await stock(arroz.id)).toBe(10);

  await page.keyboard.press('F6');
  await page.getByRole('button', { name: /Ticket #1/ }).click();
  await expect(linea(page, 'Arroz')).toBeVisible();
  await expect(linea(page, 'Frijoles')).toBeVisible();
  await cobrarEfectivo(page);
  const lista = (await api(t.admin, 'GET', '/ventas')).datos;
  expect(lista).toHaveLength(1);
  expect(lista[0]).toMatchObject({ estado: 'completada', numero_ticket: 1 });
  expect(await stock(arroz.id)).toBe(9);
});

test('S-ESP-04: recuperar con algo en el tiquete pregunta antes de descartarlo', async ({ page }) => {
  await escanear(page, '7441001');
  await ponerEnEspera(page);
  await escanear(page, '7441002');
  const dialogos = responderDialogos(page, false);
  await page.keyboard.press('F6');
  await page.getByRole('button', { name: /Ticket #1/ }).click();
  await expect.poll(() => dialogos[0]).toContain('se descartará');
  await expect(linea(page, 'Frijoles')).toBeVisible();
  await expect(linea(page, 'Arroz')).toHaveCount(0);
});

test('S-ESP-03: recuperar con precio cambiado usa el precio vigente y cobra sin error', async ({ page }) => {
  await escanear(page, '7441001');
  await ponerEnEspera(page);
  expect((await api(t.admin, 'PUT', `/productos/${arroz.id}`, { precio_venta: 1500 })).status).toBe(200);
  await volverAEntrar(page);

  await page.keyboard.press('F6');
  await page.getByRole('button', { name: /Ticket #1/ }).click();
  await expect(linea(page, 'Arroz')).toContainText(/1\s500/);
  await cobrarEfectivo(page);
  expect(Number((await api(t.admin, 'GET', '/ventas')).datos[0].total)).toBe(1500);
});

test('S-ESP-05: recuperar con un producto eliminado lo omite y avisa', async ({ page }) => {
  await escanear(page, '7441001');
  await escanear(page, '7441002');
  await ponerEnEspera(page);
  expect((await api(t.admin, 'DELETE', `/productos/${frijol.id}`)).status).toBe(200);
  await volverAEntrar(page);

  await page.keyboard.press('F6');
  await page.getByRole('button', { name: /Ticket #1/ }).click();
  await expect(aviso(page)).toContainText('Omitidos: Frijoles (eliminado)');
  await expect(linea(page, 'Frijoles')).toHaveCount(0);
  await cobrarEfectivo(page);
  expect(Number((await api(t.admin, 'GET', '/ventas')).datos[0].total)).toBe(1000);
});

test('S-ANU-01: anular desde Ventas del día devuelve existencias', async ({ page }) => {
  await escanear(page, '3*7441001');
  await cobrarEfectivo(page);
  expect(await stock(arroz.id)).toBe(7);
  responderDialogos(page, 'Se equivocó de producto');
  await page.getByRole('button', { name: 'Ventas del día' }).click();
  await page.getByRole('button', { name: /Eliminar/ }).first().click();
  await expect(aviso(page)).toContainText('anulado');
  expect(await stock(arroz.id)).toBe(10);
  const [venta] = (await api(t.admin, 'GET', '/ventas')).datos;
  expect(venta).toMatchObject({ estado: 'anulada', motivo_anulacion: 'Se equivocó de producto' });
});

test('S-ANU-02, S-ANU-03: anular un fiado devuelve la deuda; con abonos se rechaza', async ({ page }) => {
  const cliente = await crearCliente(t.admin, 'Rosa');
  await volverAEntrar(page);
  const fiar = async () => {
    await escanear(page, '7441001');
    await page.keyboard.press('F12');
    await page.getByRole('radio', { name: 'Crédito (fiado)' }).click();
    await page.locator('.modal.d-block select').selectOption({ value: String(cliente.id) });
    await page.getByRole('button', { name: /Confirmar cobro/ }).click();
    await expect(aviso(page)).toContainText('registrada');
  };
  const deuda = async () => Number((await api(t.admin, 'GET', '/clientes')).datos.find((c: { id: number }) => c.id === cliente.id).saldo_deudor);

  await fiar();
  expect(await deuda()).toBe(1000);
  responderDialogos(page, 'Error de cobro');
  await page.getByRole('button', { name: 'Ventas del día' }).click();
  await page.getByRole('button', { name: /Eliminar/ }).first().click();
  await expect(aviso(page)).toContainText('anulado');
  expect(await deuda()).toBe(0);
  await page.keyboard.press('Escape');

  await fiar();
  const turno = (await api(t.admin, 'GET', '/turnos/activo')).datos.turno_activo;
  expect((await api(t.admin, 'POST', `/clientes/${cliente.id}/operacion-credito`, {
    turno_id: turno.id, tipo: 'abono_cliente', metodo_pago: 'efectivo', monto: 500, concepto: 'Abono',
  })).status).toBeLessThan(300);
  await page.getByRole('button', { name: 'Ventas del día' }).click();
  await page.getByRole('button', { name: /Eliminar/ }).first().click();
  await expect(aviso(page)).toContainText('ya realizó abonos');
  expect(await deuda()).toBe(500);
});

test('S-ESP-06: lo escaneado mientras se guarda en espera no se pierde', async ({ page }) => {
  // Servidor lento (p. ej. la PC ocupada): la venta en espera tarda en guardarse
  await page.route('**/api/ventas', async (ruta) => {
    await new Promise((listo) => setTimeout(listo, 1500));
    await ruta.continue();
  });
  await escanear(page, '7441001');
  await page.getByRole('button', { name: 'Poner en espera' }).click();
  // El siguiente cliente: el lector escribe su código y Enter (el foco quedó en el botón)
  await page.keyboard.type('7441002');
  await page.keyboard.press('Enter');
  await expect(linea(page, 'Frijoles')).toBeVisible();
  await expect(aviso(page)).toContainText('guardado en espera');
  await page.waitForTimeout(300);
  await expect(linea(page, 'Frijoles')).toBeVisible();
  await expect(linea(page, 'Arroz')).toHaveCount(0);
  const [espera] = (await api(t.admin, 'GET', '/ventas')).datos;
  expect(espera.detalles.map((d: { descripcion_producto: string }) => d.descripcion_producto)).toEqual(['Arroz']);
});
