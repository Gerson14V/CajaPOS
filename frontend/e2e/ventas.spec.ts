import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearCliente, crearProducto, entrar, escanear, escaner, reiniciarBase, type Tokens } from './ayudantes';

let t: Tokens;

test.beforeEach(async ({ page }) => {
  t = reiniciarBase();
  await abrirTurnoApi(t.admin, 10000);
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz Tío Pelón 1 kg', precio_venta: 1250, stock_actual: 20 });
  await crearProducto(t.admin, { codigo_barras: '7441002', nombre: 'Frijoles Ducal', precio_venta: 900, stock_actual: 1 });
  await crearProducto(t.admin, { codigo_barras: '7441003', nombre: 'Pan casero', precio_venta: 300, controlar_stock: false, stock_actual: 0 });
  await crearProducto(t.admin, { codigo_barras: '05', nombre: 'Hielo 2 kg', precio_venta: 800, stock_actual: 10, mostrar_boton_rapido: true });
  await entrar(page, t.admin);
});

const linea = (page: Page, nombre: string) => page.getByRole('region', { name: 'Venta en curso' }).getByRole('row').filter({ hasText: nombre });
const cobro = (page: Page) => page.getByRole('dialog').or(page.locator('.modal.d-block'));
const aviso = (page: Page) => page.locator('.cajapos-aviso-flotante');

async function ventas(token: string) {
  return (await api(token, 'GET', '/ventas')).datos as Array<{ total: string | number; estado: string; pagos: Array<{ metodo_pago: string; monto: string; monto_recibido: string | null }> }>;
}

async function cobrar(page: Page, metodo?: string) {
  await page.keyboard.press('F12');
  await expect(page.getByRole('heading', { name: 'Cobrar' })).toBeVisible();
  if (metodo) await page.getByRole('radio', { name: metodo }).click();
}

test('S-VEN-01: el lector agrega con Enter inmediato, suma la cantidad y acepta cantidad*código', async ({ page }) => {
  await escanear(page, '7441001');
  await escanear(page, '7441001');
  await expect(linea(page, 'Arroz Tío Pelón').getByLabel(/Cantidad de/)).toHaveValue('2');
  await escanear(page, '3*7441003');
  await expect(linea(page, 'Pan casero').getByLabel(/Cantidad de/)).toHaveValue('3');
  // Código corto de un dígito: "5" busca el "05"
  await escanear(page, '5');
  await expect(linea(page, 'Hielo 2 kg')).toBeVisible();
  await escanear(page, 'NOEXISTE999');
  await expect(aviso(page)).toContainText('No se encontró');
  // Escribir sin foco en el campo también va al lector (la caja nunca pierde el código)
  await page.getByRole('heading', { name: 'Botones rápidos' }).click();
  await page.keyboard.type('7441001');
  await page.keyboard.press('Enter');
  await expect(linea(page, 'Arroz Tío Pelón').getByLabel(/Cantidad de/)).toHaveValue('3');
});

test('S-VEN-12: búsqueda por nombre con flechas, Esc limpia', async ({ page }) => {
  await escaner(page).fill('ar');
  await escaner(page).fill('arr');
  await escaner(page).press('ArrowDown');
  await escaner(page).press('Enter');
  await expect(linea(page, 'Arroz Tío Pelón')).toBeVisible();
  await escaner(page).fill('fri');
  await escaner(page).press('Escape');
  await expect(escaner(page)).toHaveValue('');
});

test('S-VEN-02: efectivo exacto y con vuelto', async ({ page }) => {
  await escanear(page, '7441001');
  await cobrar(page);
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('Venta #1 registrada.');

  await escanear(page, '7441001');
  await cobrar(page);
  await page.getByLabel('Paga con').fill('5000');
  await expect(cobro(page).locator('.cajapos-vuelto')).toContainText(/3\s750/);
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await expect(aviso(page)).toContainText('Vuelto a entregar: ₡3');

  const lista = await ventas(t.admin);
  expect(lista).toHaveLength(2);
  const conVuelto = lista.find((v) => Number(v.pagos[0].monto_recibido) === 5000);
  expect(conVuelto && Number(conVuelto.pagos[0].monto)).toBe(1250);

  // Paga con menos del total: no deja cobrar
  await escanear(page, '7441001');
  await cobrar(page);
  await page.getByLabel('Paga con').fill('1000');
  await expect(page.getByRole('button', { name: /Confirmar cobro/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Cobrar' })).toBeHidden();
  await expect(linea(page, 'Arroz Tío Pelón')).toBeVisible();
});

test('S-VEN-03, S-VEN-04: tarjeta y SINPE', async ({ page }) => {
  await escanear(page, '7441001');
  await cobrar(page, 'Tarjeta');
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await expect(aviso(page)).toContainText('registrada');
  await escanear(page, '7441001');
  await cobrar(page, 'SINPE Móvil');
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await expect(aviso(page)).toContainText('Venta #2 registrada');
  const metodos = (await ventas(t.admin)).map((v) => v.pagos[0].metodo_pago).sort();
  expect(metodos).toEqual(['sinpe', 'tarjeta']);
});

test('S-VEN-05: pago mixto que no cuadra no se cobra; cuadrado sí', async ({ page }) => {
  await escanear(page, '7441001');
  await escanear(page, '7441001');
  await cobrar(page, 'Mixto');
  const campo = (texto: string) => cobro(page).locator('.col-6', { hasText: texto }).locator('input');
  await campo('Monto en Efectivo').fill('1000');
  await campo('Monto en Tarjeta').fill('1000');
  await expect(page.getByRole('button', { name: /Confirmar cobro/ })).toBeDisabled();
  await campo('Monto en SINPE').fill('500');
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await expect(aviso(page)).toContainText('registrada');
  const [v] = await ventas(t.admin);
  expect(v.pagos.map((p) => [p.metodo_pago, Number(p.monto)]).sort()).toEqual([['efectivo', 1000], ['sinpe', 500], ['tarjeta', 1000]]);
});

test('S-VEN-06: fiado exige cliente y avisa si pasa el límite sugerido', async ({ page }) => {
  await api(t.admin, 'PUT', '/configuracion', { configuraciones: { limite_credito_default: '1000' } });
  await crearCliente(t.admin, 'Doña Ñeca');
  await page.reload();
  await page.getByRole('button', { name: /Continuar este turno/ }).click();

  await escanear(page, '7441001');
  await cobrar(page, 'Crédito (fiado)');
  await expect(page.getByRole('button', { name: /Confirmar cobro/ })).toBeDisabled();
  await cobro(page).locator('select').selectOption({ label: 'Doña Ñeca (Deuda actual: ₡0)' });
  await expect(cobro(page)).toContainText('más que el límite sugerido');
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await expect(aviso(page)).toContainText('registrada');
  const clientes = (await api(t.admin, 'GET', '/clientes')).datos;
  expect(Number(clientes.find((c: { nombre: string }) => c.nombre === 'Doña Ñeca').saldo_deudor)).toBe(1250);
});

test('S-VEN-08, S-VEN-09: sin control de existencias se vende; existencias insuficientes avisa', async ({ page }) => {
  await escanear(page, '10*7441003');
  await expect(linea(page, 'Pan casero').getByLabel(/Cantidad de/)).toHaveValue('10');
  await escanear(page, '7441002');
  await escanear(page, '7441002');
  await expect(aviso(page)).toContainText('Stock insuficiente');
  await expect(linea(page, 'Frijoles Ducal').getByLabel(/Cantidad de/)).toHaveValue('1');
  await cobrar(page);
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('registrada');
  // Ya no hay frijoles: escanear de nuevo avisa sin existencias
  await escanear(page, '7441002');
  await expect(aviso(page)).toContainText('Sin existencias');
});

test('S-VEN-10: artículo común con precio libre', async ({ page }) => {
  await page.getByRole('button', { name: 'Artículo común' }).click();
  // Las etiquetas de esta ventana no están asociadas a su campo (anotado como mejora)
  const campo = (texto: string) => cobro(page).locator(`label:text-is("${texto}")`).locator('xpath=following-sibling::input[1]');
  await campo('Descripción').fill('Bolsa de "regalo" ñandú');
  await campo('Precio Unitario (₡)').fill('350');
  await campo('Cantidad').fill('2');
  await page.getByRole('button', { name: 'Agregar al tiquete' }).click();
  await expect(linea(page, 'Bolsa de "regalo" ñandú')).toBeVisible();
  await cobrar(page);
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('registrada');
  expect(Number((await ventas(t.admin))[0].total)).toBe(700);
});

test('S-VEN-13: botón rápido agrega; quitar y cambiar cantidad en la línea', async ({ page }) => {
  const rapido = page.getByRole('complementary', { name: 'Botones rápidos y cobro' }).getByRole('button', { name: /Hielo 2 kg/ });
  // Un toque doble accidental (menos de 250 ms) agrega uno solo; dos toques separados, dos
  await rapido.dblclick();
  await expect(linea(page, 'Hielo 2 kg').getByLabel(/Cantidad de/)).toHaveValue('1');
  await page.waitForTimeout(300);
  await rapido.click();
  await expect(linea(page, 'Hielo 2 kg').getByLabel(/Cantidad de/)).toHaveValue('2');
  await page.getByLabel('Quitar uno de Hielo 2 kg').click();
  await expect(linea(page, 'Hielo 2 kg').getByLabel(/Cantidad de/)).toHaveValue('1');
  await page.getByLabel('Agregar uno de Hielo 2 kg').click();
  await expect(linea(page, 'Hielo 2 kg').getByLabel(/Cantidad de/)).toHaveValue('2');
  await page.getByLabel('Quitar Hielo 2 kg del tiquete').click();
  await expect(linea(page, 'Hielo 2 kg')).toHaveCount(0);
});

test('S-VEN-14: doble Enter o doble clic al cobrar registra una sola venta', async ({ page }) => {
  await escanear(page, '7441001');
  await cobrar(page);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('registrada');
  await escanear(page, '7441001');
  await cobrar(page);
  await page.getByRole('button', { name: /Confirmar cobro/ }).dblclick();
  await expect(aviso(page)).toContainText('Venta #2 registrada');
  await page.waitForTimeout(500);
  expect(await ventas(t.admin)).toHaveLength(2);
});

test('S-VEN-15: servidor que no responde al cobrar avisa y no pierde el tiquete', async ({ page }) => {
  await escanear(page, '7441001');
  await page.route('**/api/ventas', (ruta) => ruta.abort('connectionrefused'));
  await cobrar(page);
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await expect(aviso(page).or(cobro(page).locator('.alert-danger'))).toBeVisible({ timeout: 30_000 });
  await page.unroute('**/api/ventas');
  await page.keyboard.press('Escape');
  await expect(linea(page, 'Arroz Tío Pelón')).toBeVisible();
  expect(await ventas(t.admin)).toHaveLength(0);
});
