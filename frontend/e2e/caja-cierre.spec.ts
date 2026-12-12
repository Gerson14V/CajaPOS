import { expect, test, type Page } from '@playwright/test';
import {
  abrirTurnoApi, api, capturarImpresiones, CLAVE_CAJERO, crearProducto, entrar, escanear, impresiones, ingresar, montoRegex,
  reiniciarBase, responderDialogos, type Tokens,
} from './ayudantes';

let t: Tokens;

// La caja la usa el cajero; el admin consulta por la API (al cerrar turno la sesión del cajero se cierra)
test.beforeEach(async ({ page }) => {
  t = reiniciarBase();
  await abrirTurnoApi(t.cajero, 10000);
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1250, stock_actual: 50 });
  await capturarImpresiones(page);
});

const aviso = (page: Page) => page.locator('.cajapos-aviso-flotante');
const modal = (page: Page) => page.locator('.modal.d-block');
const ultimoTurno = async () => (await api(t.admin, 'GET', '/turnos')).datos[0];

async function venderEfectivo(page: Page, codigo = '7441001') {
  await escanear(page, codigo);
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('registrada');
}

async function movimiento(page: Page, tecla: 'F7' | 'F8', monto: string, concepto: string) {
  await page.keyboard.press(tecla);
  await modal(page).locator('input[type=number]').fill(monto);
  await modal(page).getByPlaceholder(/Pago a proveedor/).fill(concepto);
  await page.keyboard.press('Enter');
}

test('S-CAJ-01, S-CAJ-02: entrada F7, salida F8 y salida mayor al efectivo rechazada', async ({ page }) => {
  await entrar(page, t.cajero);
  await movimiento(page, 'F7', '500', 'Ingreso de monedas');
  await expect(aviso(page)).toContainText('Entrada de ₡500 registrada');
  await movimiento(page, 'F8', '999999', 'Retiro imposible');
  await expect(modal(page).locator('.alert-danger')).toContainText('Fondos insuficientes');
  await page.keyboard.press('Escape');
  await movimiento(page, 'F8', '200', 'Pago al repartidor de pan');
  await expect(aviso(page)).toContainText('Salida de ₡200 registrada');
  const turno = (await api(t.admin, 'GET', '/turnos/activo')).datos.turno_activo;
  expect((await api(t.admin, 'GET', `/turnos/${turno.id}/efectivo`)).datos.efectivo_disponible).toBe(10300);
});

test('S-CIE-01, S-CIE-06: cierre exacto desde el Corte con conteo de billetes y tiquete de cierre correcto', async ({ page }) => {
  await api(t.admin, 'PUT', '/configuracion', { configuraciones: { impresion_escpos_activa: '1' } });
  await entrar(page, t.cajero);
  await venderEfectivo(page);
  await movimiento(page, 'F7', '500', 'Monedas');
  await expect(aviso(page)).toContainText('Entrada');
  await movimiento(page, 'F8', '200', 'Hielo');
  await expect(aviso(page)).toContainText('Salida');

  // Esperado: 10 000 + 1 250 + 500 − 200 = 11 550
  await page.getByRole('button', { name: 'Corte' }).click();
  await expect(page.getByText('Debería haber').first()).toBeVisible();
  await page.getByRole('button', { name: /Contar billetes y monedas/ }).click();
  await page.getByLabel('Cantidad de billetes de ₡10 000').fill('1');
  await page.getByLabel('Cantidad de billetes de ₡1 000').fill('1');
  await page.getByLabel('Cantidad de monedas de ₡500').fill('1');
  await page.getByLabel('Cantidad de monedas de ₡50', { exact: true }).fill('1');
  await expect(page.getByText('La caja cuadra')).toBeVisible();
  const dialogos = responderDialogos(page);
  await page.getByRole('button', { name: /Cerrar turno y salir/ }).click();
  await expect(page.getByRole('heading', { name: /Ingresar a la caja|Bienvenido/ })).toBeVisible();

  const turno = await ultimoTurno();
  expect(turno).toMatchObject({ estado: 'cerrado' });
  expect([Number(turno.total_efectivo_esperado), Number(turno.total_efectivo_contado), Number(turno.diferencia_arqueo)]).toEqual([11550, 11550, 0]);
  expect(dialogos.some((d) => d.includes('CIERRE DE CAJA'))).toBe(true);
  const corte = (await impresiones(page)).find((h) => h.includes('Corte de caja'));
  expect(corte, 'Se imprimió el tiquete de cierre').toBeTruthy();
  expect(corte).toContain('CAJA EXACTA');
  expect(corte).toMatch(/11[\s.,]?550,00/);
  expect(corte).toMatch(/10[\s.,]?000,00/);
});

test('S-CIE-02: cierre con faltante desde Salir, dejando parte en caja', async ({ page }) => {
  await entrar(page, t.cajero);
  await venderEfectivo(page);
  responderDialogos(page);
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: /Cerrar turno 1 y salir/ })).toBeVisible();
  await page.getByLabel('Efectivo contado').fill('10750');
  await expect(modal(page).locator('.cajapos-diferencia')).toContainText('Faltan');
  await expect(modal(page).locator('.cajapos-diferencia')).toContainText(montoRegex(500));
  await page.getByLabel('Dejar en caja para el próximo turno').fill('10000');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Ingresar a la caja|Bienvenido/ })).toBeVisible();
  const turno = await ultimoTurno();
  expect([Number(turno.diferencia_arqueo), Number(turno.efectivo_dejado_caja)]).toEqual([-500, 10000]);
});

test('S-CIE-03, S-CIE-04: cierre con sobrante desde el ingreso y dos turnos el mismo día', async ({ page }) => {
  await ingresar(page, 'cajero', CLAVE_CAJERO);
  await page.getByRole('button', { name: /Cerrar este turno y abrir uno nuevo/ }).click();
  await page.getByLabel('Efectivo contado').fill('10100');
  await expect(page.locator('.cajapos-diferencia')).toContainText('Sobran');
  await page.getByRole('button', { name: /Cerrar y abrir uno nuevo/ }).click();
  await expect(page.getByRole('heading', { name: 'Abrir turno' })).toBeVisible();
  // La apertura viene con lo que dejó el turno anterior
  await expect(page.getByLabel('Fondo inicial')).toHaveValue('10100');
  // Recién cerrado para abrir otro: no pregunta "ya se cerró un turno hoy"
  const dialogos = responderDialogos(page);
  await page.getByRole('button', { name: /Abrir turno y vender/ }).click();
  await expect(page.getByRole('toolbar', { name: 'Funciones de caja' })).toContainText('Turno 2');
  expect(dialogos).toEqual([]);
  await venderEfectivo(page);

  const turnos = (await api(t.admin, 'GET', '/turnos')).datos;
  expect(turnos).toHaveLength(2);
  // Pueden abrirse en el mismo segundo: se busca el cerrado por su estado, no por el orden
  expect(Number(turnos.find((x: { estado: string }) => x.estado === 'cerrado').diferencia_arqueo)).toBe(100);

  await page.getByRole('button', { name: 'Corte' }).click();
  await page.getByRole('button', { name: 'Día completo' }).click();
  const tabla = page.getByRole('table').filter({ hasText: 'Turnos del día' });
  await expect(tabla.getByRole('row')).toHaveCount(3);
  await expect(page.getByText(/Efectivo al iniciar el día/).locator('..')).toContainText(montoRegex(10000));
});
