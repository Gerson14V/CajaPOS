import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearCliente, crearProducto, entrar, reiniciarBase, responderDialogos, type Tokens } from './ayudantes';

let t: Tokens;
let turnoId: number;
let productoId: number;

test.beforeEach(async () => {
  t = reiniciarBase();
  turnoId = (await abrirTurnoApi(t.admin, 10000)).id;
  productoId = (await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 3000, stock_actual: 50 })).id;
});

const modal = (page: Page) => page.locator('.modal.d-block');
const alerta = (page: Page) => page.locator('.alert').first();
const deuda = async (id: number) => Number((await api(t.admin, 'GET', '/clientes')).datos.find((c: { id: number }) => c.id === id).saldo_deudor);

async function fiar(clienteId: number, monto = 3000) {
  const res = await api(t.admin, 'POST', '/ventas', {
    idempotency_key: `fiado-${Date.now()}`, turno_id: turnoId, estado: 'completada', cliente_id: clienteId,
    items: [{ producto_id: productoId, cantidad: monto / 3000 }], pagos: [{ metodo_pago: 'credito', monto }],
  });
  expect(res.status).toBe(201);
}

async function irAClientes(page: Page) {
  await entrar(page, t.admin);
  await page.keyboard.press('F2');
  await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
}

test('S-CLI-01: crear cliente con tildes, ñ, comillas y espacios; nombre vacío no se guarda', async ({ page }) => {
  await irAClientes(page);
  await page.getByRole('button', { name: 'Nuevo cliente' }).click();
  await page.getByRole('button', { name: 'Guardar Cliente' }).click();
  await expect(modal(page)).toBeVisible(); // el campo es obligatorio
  await modal(page).locator('input').nth(0).fill('  José Ñúñez "Chepe"  ');
  await modal(page).locator('input').nth(1).fill('8888-8888');
  await modal(page).locator('textarea').fill('Vecino de la esquina');
  await page.getByRole('button', { name: 'Guardar Cliente' }).click();
  await expect(modal(page)).toBeHidden();
  await expect(page.getByText('José Ñúñez "Chepe"')).toBeVisible();
  const clientes = (await api(t.admin, 'GET', '/clientes')).datos;
  expect(clientes.map((c: { nombre: string }) => c.nombre)).toContain('José Ñúñez "Chepe"');
});

test('S-CLI-04: abonar por efectivo, SINPE y tarjeta; solo el efectivo entra a la gaveta', async ({ page }) => {
  const cliente = await crearCliente(t.admin, 'Rosa Mora');
  await fiar(cliente.id, 3000);
  await irAClientes(page);
  await page.getByText('Rosa Mora').first().click();
  await expect(page.locator('.cajapos-saldo')).toContainText(/3\s000/);
  const efectivoAntes = (await api(t.admin, 'GET', `/turnos/${turnoId}/efectivo`)).datos.efectivo_disponible;

  for (const [metodo, queda] of [['efectivo', 2000], ['sinpe', 1000], ['tarjeta', 0]] as const) {
    await page.getByRole('button', { name: 'Registrar abono' }).click();
    await modal(page).locator('input[type=number]').fill('1000');
    await modal(page).locator('select').selectOption(metodo);
    await modal(page).locator('input[type=text], input:not([type])').last().fill(`Abono por ${metodo}`);
    await page.getByRole('button', { name: 'Confirmar Operación' }).click();
    await expect(modal(page)).toBeHidden();
    await expect.poll(() => deuda(cliente.id)).toBe(queda);
  }
  await expect(page.getByRole('button', { name: 'Registrar abono' })).toBeDisabled();
  expect((await api(t.admin, 'GET', `/turnos/${turnoId}/efectivo`)).datos.efectivo_disponible).toBe(efectivoAntes + 1000);
});

test('S-CLI-05: abono mayor a la deuda se rechaza en pantalla', async ({ page }) => {
  const cliente = await crearCliente(t.admin, 'Luis');
  await fiar(cliente.id, 3000);
  await irAClientes(page);
  await page.getByText('Luis').first().click();
  await page.getByRole('button', { name: 'Registrar abono' }).click();
  await modal(page).locator('input[type=number]').fill('5000');
  await modal(page).locator('input[type=text], input:not([type])').last().fill('Abono de más');
  await page.getByRole('button', { name: 'Confirmar Operación' }).click();
  await expect(modal(page).locator('.alert-danger').or(alerta(page))).toContainText(/más de lo que debe|deuda/i);
  expect(await deuda(cliente.id)).toBe(3000);
});

test('S-CLI-06: préstamo mayor al efectivo de la caja se rechaza; uno válido suma a la deuda', async ({ page }) => {
  const cliente = await crearCliente(t.admin, 'Ana');
  await irAClientes(page);
  await page.getByText('Ana').first().click();
  await page.getByRole('button', { name: /Prestar efectivo/ }).click();
  await modal(page).locator('input[type=number]').fill('50000');
  await modal(page).locator('input[type=text], input:not([type])').last().fill('Préstamo');
  await page.getByRole('button', { name: 'Confirmar Operación' }).click();
  await expect(modal(page).locator('.alert-danger').or(alerta(page))).toContainText('No hay suficiente efectivo en caja');
  await modal(page).locator('input[type=number]').fill('2000');
  await page.getByRole('button', { name: 'Confirmar Operación' }).click();
  await expect(modal(page)).toBeHidden();
  await expect.poll(() => deuda(cliente.id)).toBe(2000);
});

test('S-CLI-07, S-CLI-08: eliminar con deuda se rechaza; sin deuda se elimina tras confirmar', async ({ page }) => {
  const conDeuda = await crearCliente(t.admin, 'Debe Plata');
  await crearCliente(t.admin, 'Sin Deuda');
  await fiar(conDeuda.id, 3000);
  await irAClientes(page);

  await page.getByText('Debe Plata').first().click();
  await page.getByRole('button', { name: 'Eliminar a Debe Plata' }).click();
  await expect(alerta(page)).toContainText('No se puede eliminar');

  const dialogos = responderDialogos(page);
  await page.getByText('Sin Deuda').first().click();
  await page.getByRole('button', { name: 'Eliminar a Sin Deuda' }).click();
  await expect(alerta(page)).toContainText('eliminado correctamente');
  expect(dialogos[0]).toContain('¿Está seguro de eliminar');
  const nombres = (await api(t.admin, 'GET', '/clientes')).datos.map((c: { nombre: string }) => c.nombre);
  expect(nombres).toEqual(['Debe Plata']);
});
