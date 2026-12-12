import { expect, test, type Page } from '@playwright/test';
import {
  abrirTurnoApi, api, CLAVE_ADMIN, CLAVE_CAJERO, crearProducto, entrar, escanear, escaner, ingresar, reiniciarBase, type Tokens,
} from './ayudantes';

let t: Tokens;

test.beforeEach(async () => {
  t = reiniciarBase();
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1000, stock_actual: 50 });
  await crearProducto(t.admin, { codigo_barras: '7441002', nombre: 'Frijoles', precio_venta: 900, stock_actual: 50 });
});

const lineas = (page: Page) => page.getByRole('region', { name: 'Venta en curso' }).getByRole('row');
const continuar = (page: Page) => page.getByRole('button', { name: /Continuar este turno/ }).click();

test('S-LOG-01, S-LOG-03: contraseña incorrecta avisa; la correcta entra', async ({ page }) => {
  await ingresar(page, 'admin', 'equivocada');
  await expect(page.locator('.alert-danger, [role=alert]').first()).toBeVisible();
  await expect(page.getByLabel('Contraseña')).toHaveValue('');
  await ingresar(page, '  ADMIN ', CLAVE_ADMIN);
  await expect(page.getByRole('heading', { name: 'Abrir turno' })).toBeVisible();
});

test('S-LOG-06: otro usuario continúa el turno abierto y la venta queda a su nombre', async ({ page }) => {
  await abrirTurnoApi(t.cajero, 5000);
  await ingresar(page, 'admin', CLAVE_ADMIN);
  await expect(page.getByRole('heading', { name: /Turno 1 en curso/ })).toBeVisible();
  await continuar(page);
  await escanear(page, '7441001');
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');
  // Ingresar cierra las otras sesiones del mismo usuario: se consulta con la del cajero
  const cajero = (await api(t.cajero, 'GET', '/auth/me')).datos.usuario;
  const [venta] = (await api(t.cajero, 'GET', '/ventas')).datos;
  expect(venta.usuario_id).not.toBe(cajero.id);
});

test('S-LOG-07: sesión vencida a mitad de venta vuelve al ingreso sin perder el tiquete', async ({ page }) => {
  await abrirTurnoApi(t.cajero, 5000);
  await entrar(page, t.cajero);
  await escanear(page, '7441001');
  await escanear(page, '7441002');
  await page.waitForTimeout(700);
  // La sesión se cierra desde otro lado (p. ej. cambio de contraseña)
  expect((await api(t.cajero, 'POST', '/auth/logout')).status).toBe(200);
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Ingresar a la caja/ })).toBeVisible();
  await ingresar(page, 'cajero', CLAVE_CAJERO);
  await continuar(page);
  await expect(lineas(page).filter({ hasText: 'Arroz' })).toBeVisible();
  await expect(lineas(page).filter({ hasText: 'Frijoles' })).toBeVisible();
  expect((await api(t.admin, 'GET', '/ventas')).datos).toHaveLength(0);
});

test('S-CAR-01: cerrar la ventana a mitad de venta y volver a abrirla recupera el tiquete', async ({ page, context }) => {
  await abrirTurnoApi(t.cajero, 5000);
  await entrar(page, t.cajero);
  await escanear(page, '3*7441001');
  await escanear(page, '7441002');
  await page.close();
  const otra = await context.newPage();
  await otra.goto('/');
  await continuar(otra);
  await expect(lineas(otra).filter({ hasText: 'Arroz' }).getByLabel(/Cantidad de/)).toHaveValue('3');
  await expect(lineas(otra).filter({ hasText: 'Frijoles' })).toBeVisible();
  // Al cobrar, el respaldo se borra
  await otra.keyboard.press('F12');
  await otra.keyboard.press('Enter');
  await expect(otra.locator('.cajapos-aviso-flotante')).toContainText('registrada');
  await otra.waitForTimeout(700);
  expect(await otra.evaluate(() => JSON.parse(localStorage.getItem('cajapos_carrito_respaldo') || '{"items":[]}').items)).toHaveLength(0);
});

test('S-REC-01: recargar en cada pantalla no rompe la caja ni pierde la sesión', async ({ page }) => {
  await abrirTurnoApi(t.admin, 5000);
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await entrar(page, t.admin);
  for (const [boton, titulo] of [['Clientes', 'Clientes'], ['Productos', 'Productos'], ['Proveedores', 'Proveedores'], ['Corte', 'Corte'], ['Ajustes', 'Ajustes']]) {
    await page.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: new RegExp(`^${boton}`) }).click();
    await expect(page.getByRole('heading', { name: titulo }).first()).toBeVisible();
    await page.reload();
    await continuar(page);
    await expect(escaner(page)).toBeVisible();
  }
  await expect(page.getByText(/Ocurrió un error|Limpiar Carrito y Recargar/)).toHaveCount(0);
  expect(errores).toEqual([]);
});

test('S-PER-01: el cajero no ve Ajustes ni la ganancia; F1–F4 cambian de pantalla', async ({ page }) => {
  await abrirTurnoApi(t.cajero, 5000);
  await entrar(page, t.cajero);
  const modulos = page.getByRole('navigation', { name: 'Módulos' });
  await expect(modulos.getByRole('button', { name: 'Ajustes' })).toHaveCount(0);
  for (const [tecla, titulo] of [['F2', 'Clientes'], ['F3', 'Productos'], ['F4', 'Proveedores']]) {
    await page.keyboard.press(tecla);
    await expect(page.getByRole('heading', { name: titulo }).first()).toBeVisible();
  }
  await page.keyboard.press('F1');
  await expect(escaner(page)).toBeVisible();
  await modulos.getByRole('button', { name: 'Corte' }).click();
  await expect(page.getByText('Ganancia')).toHaveCount(0);
  // Por la API tampoco puede entrar a lo del admin
  expect((await api(t.cajero, 'GET', '/usuarios')).status).toBe(403);
  expect((await api(null, 'GET', '/productos')).status).toBe(401);
});
