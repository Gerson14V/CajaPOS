import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearProducto, entrar, escanear, reiniciarBase, responderDialogos, type Tokens } from './ayudantes';

let t: Tokens;

test.beforeEach(async () => {
  t = reiniciarBase();
  await abrirTurnoApi(t.admin, 10000);
});

const aviso = (page: Page) => page.locator('.alert, .cajapos-aviso-flotante').first();
const productos = async () => (await api(t.admin, 'GET', '/productos')).datos as Array<Record<string, string | number | boolean>>;

async function irAProductos(page: Page) {
  await entrar(page, t.admin);
  await page.keyboard.press('F3');
  await expect(page.getByRole('heading', { name: 'Productos' })).toBeVisible();
}

test('S-PRO-01, S-PRO-02: crear producto, código repetido rechazado, código corto sugerido', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz' });
  await irAProductos(page);
  await page.getByRole('button', { name: 'Nuevo producto' }).click();
  await page.getByLabel('Código de barras o código corto').fill('7441001');
  await page.getByLabel('Nombre', { exact: true }).fill('Arroz repetido');
  await page.getByLabel('Costo').fill('500');
  await page.getByLabel('Precio de venta').fill('900');
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(aviso(page)).toContainText(/código|ya ha sido|existe/i);

  await page.getByRole('button', { name: 'Sugerir 01-99' }).click();
  await expect(page.getByLabel('Código de barras o código corto')).toHaveValue(/^\d{2}$/);
  await page.getByLabel('Nombre', { exact: true }).fill('Pan de "yema" ñ');
  await page.getByLabel('Controlar existencia').check();
  await page.getByLabel('Existencia inicial').fill('7');
  await page.getByLabel('Mostrar como botón rápido en Ventas').check();
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect.poll(async () => (await productos()).length).toBe(2);
  const pan = (await productos()).find((p) => p.nombre === 'Pan de "yema" ñ')!;
  expect(pan).toMatchObject({ stock_actual: 7, mostrar_boton_rapido: true });
  expect(Number(pan.precio_venta)).toBe(900);
});

test('S-PRO-03: editar precio se refleja en la caja sin recargar', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1000 });
  await irAProductos(page);
  await page.getByRole('button', { name: 'Editar Arroz' }).click();
  await page.getByLabel('Precio de venta').fill('1350');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect.poll(async () => Number((await productos())[0].precio_venta)).toBe(1350);
  await page.keyboard.press('F1');
  await escanear(page, '7441001');
  await expect(page.getByRole('region', { name: 'Venta en curso' })).toContainText(/1\s350/);
});

test('S-INV-01: entrada, merma y cantidad cero en el ajuste de existencias', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', stock_actual: 10 });
  await irAProductos(page);
  const ajustar = async (tipo: string, cantidad: string) => {
    await page.getByRole('button', { name: 'Ajustar existencia de Arroz' }).click();
    await page.locator('.modal.d-block select').selectOption(tipo);
    await page.locator('.modal.d-block input[type=number]').fill(cantidad);
    await page.getByRole('button', { name: 'Guardar Existencia' }).click();
  };
  await ajustar('entrada', '5');
  await expect.poll(async () => (await productos())[0].stock_actual).toBe(15);
  await ajustar('merma', '3');
  await expect.poll(async () => (await productos())[0].stock_actual).toBe(12);
  await ajustar('merma', '50');
  await expect(page.locator('.modal.d-block .alert-danger')).toContainText('no puede quedar negativo');
  // Ajuste manual admite negativos pero no cero
  await page.locator('.modal.d-block select').selectOption('ajuste');
  await page.locator('.modal.d-block input[type=number]').fill('0');
  await page.getByRole('button', { name: 'Guardar Existencia' }).click();
  await expect(page.locator('.modal.d-block .alert-danger')).toContainText('distinta de cero');
  expect((await productos())[0].stock_actual).toBe(12);
});

test('S-PRO-05, S-PRO-06: eliminar producto con ventas lo saca del catálogo y de la caja', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz' });
  await crearProducto(t.admin, { codigo_barras: '7441002', nombre: 'Frijoles' });
  await irAProductos(page);
  await page.keyboard.press('F1');
  await escanear(page, '7441001');
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');
  await page.keyboard.press('F3');
  responderDialogos(page);
  await page.getByRole('button', { name: 'Eliminar Arroz' }).click();
  await expect(aviso(page)).toContainText('eliminado del catálogo');
  await page.getByRole('button', { name: 'Eliminar Frijoles' }).click();
  await expect(aviso(page)).toContainText('eliminado del catálogo');
  await page.keyboard.press('F1');
  await escanear(page, '7441001');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('No se encontró');
});

test('S-DEP-01..03: proveedores crear, renombrar, repetido y eliminar con productos', async ({ page }) => {
  await entrar(page, t.admin);
  await page.keyboard.press('F4');
  await expect(page.getByRole('heading', { name: 'Proveedores' })).toBeVisible();
  await page.getByRole('button', { name: /Administrar/ }).click();
  await page.getByLabel('Nombre del proveedor nuevo').fill('Distribuidora Ñandú');
  await page.getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByRole('button', { name: 'Renombrar Distribuidora Ñandú' })).toBeVisible();
  await page.getByLabel('Nombre del proveedor nuevo').fill('Distribuidora Ñandú');
  await page.getByRole('button', { name: 'Agregar' }).click();
  await expect(aviso(page)).toContainText(/ya ha sido|existe|registrado/i);

  await page.getByRole('button', { name: 'Renombrar Distribuidora Ñandú' }).click();
  await page.getByLabel('Nuevo nombre del proveedor').fill('Distribuidora Central');
  await page.getByRole('button', { name: 'Renombrar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Eliminar Distribuidora Central' })).toBeVisible();

  const dep = (await api(t.admin, 'GET', '/departamentos')).datos.find((d: { nombre: string }) => d.nombre === 'Distribuidora Central');
  await crearProducto(t.admin, { departamento_id: dep.id, nombre: 'Leche' });
  await page.reload();
  await page.getByRole('button', { name: /Continuar este turno/ }).click();
  await page.keyboard.press('F4');
  await page.getByRole('button', { name: /Administrar/ }).click();
  responderDialogos(page);
  await page.getByRole('button', { name: 'Eliminar Distribuidora Central' }).click();
  await expect(aviso(page)).toContainText('producto(s) activo(s)');
});
