import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearProducto, entrar, escanear, reiniciarBase, responderDialogos, type Tokens } from './ayudantes';
import { TMP } from './rutas';

let t: Tokens;

test.beforeEach(async () => {
  t = reiniciarBase();
  await abrirTurnoApi(t.admin, 10000);
});

const productos = async () => (await api(t.admin, 'GET', '/productos')).datos as Array<Record<string, string | number | boolean>>;

async function irACsv(page: Page) {
  await entrar(page, t.admin);
  await page.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: 'Productos CSV' }).click();
}

const elegirArchivo = (page: Page, nombre: string, contenido: string | Buffer) =>
  page.locator('input[type=file]').setInputFiles({ name: nombre, mimeType: 'text/csv', buffer: Buffer.isBuffer(contenido) ? contenido : Buffer.from(contenido) });

test('S-CSV-01: exportar el catálogo en el formato de CajaPOS', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '007', nombre: 'Café "Rey"; molido', precio_venta: 2500.5 });
  await irACsv(page);
  await page.getByRole('button', { name: /Exportar productos/ }).click();
  const csv = () => readdirSync(path.join(TMP, 'reportes')).filter((f) => f.endsWith('.csv'));
  await expect.poll(() => csv().length, { timeout: 30_000 }).toBe(1);
  const texto = readFileSync(path.join(TMP, 'reportes', csv()[0]));
  expect([...texto.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const [encabezado, fila] = texto.toString('utf8').slice(1).split(/\r?\n/);
  expect(encabezado).toBe('codigo_barras;nombre;departamento;precio_compra;precio_venta;controlar_stock;stock_actual;stock_minimo;mostrar_boton_rapido;activo');
  expect(fila).toContain('007;"Café ""Rey""; molido"');
});

test('S-CSV-02: importar un CSV propio con vista previa y aplicar', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '100', nombre: 'Viejo', precio_venta: 100, stock_actual: 9 });
  await irACsv(page);
  responderDialogos(page);
  await elegirArchivo(page, 'productos.csv',
    '﻿codigo_barras;nombre;departamento;precio_compra;precio_venta;controlar_stock;stock_actual;stock_minimo;mostrar_boton_rapido;activo\n' +
    '100;Viejo renombrado;General;50;150;1;0;0;0;1\n200;Leche Dos Pinos;Lácteos;600;850;1;12;2;1;1\n');
  await expect(page.getByRole('region', { name: 'Vista previa de la importación' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /Aplicar cambios/ }).click();
  await expect.poll(async () => (await productos()).length, { timeout: 30_000 }).toBe(2);
  const lista = await productos();
  expect(lista.find((p) => p.codigo_barras === '100')).toMatchObject({ nombre: 'Viejo renombrado', stock_actual: 9 });
  expect(lista.find((p) => p.codigo_barras === '200')).toMatchObject({ nombre: 'Leche Dos Pinos', stock_actual: 12 });
  // Se respaldó la base antes de aplicar
  expect(readdirSync(path.join(TMP, 'respaldos')).some((f) => f.includes('importar') || f.includes('csv'))).toBe(true);
});

test('S-CSV-03, S-CSV-04: CSV ajeno (Excel, coma, Windows-1252) con asignar columnas y uno con errores', async ({ page }) => {
  await irACsv(page);
  responderDialogos(page);
  const ajeno = Buffer.from('Artículo,Descripción,Precio\r\nA1,Azúcar 2 kg,"1.450,00"\r\nA2,Té frío,900\r\n', 'latin1');
  await elegirArchivo(page, 'inventario.csv', ajeno);
  const asignar = page.getByRole('region', { name: 'Asignar columnas' });
  await expect(asignar).toBeVisible({ timeout: 30_000 });
  await asignar.getByLabel('Código de barras *').selectOption({ label: 'Artículo' });
  await asignar.getByLabel('Nombre *').selectOption({ label: 'Descripción' });
  await asignar.getByLabel('Precio de venta *').selectOption({ label: 'Precio' });
  await page.getByRole('button', { name: /Revisar con estas columnas/ }).click();
  await expect(page.getByRole('region', { name: 'Vista previa de la importación' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /Aplicar cambios/ }).click();
  await expect.poll(async () => (await productos()).length, { timeout: 30_000 }).toBe(2);
  expect((await productos()).find((p) => p.codigo_barras === 'A1')).toMatchObject({ nombre: 'Azúcar 2 kg' });
  expect(Number((await productos()).find((p) => p.codigo_barras === 'A1')!.precio_venta)).toBe(1450);

  await elegirArchivo(page, 'malo.csv', 'codigo_barras;nombre;precio_venta\nB1;Sin precio;\nB2;Bien;500\n');
  await expect(page.getByRole('region', { name: 'Vista previa de la importación' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Aplicar cambios|Corrija las filas/ })).toBeDisabled();
  expect(await productos()).toHaveLength(2);
});

test('S-REP-01, S-REP-03: reportes por período y de proveedores en pantalla', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1500, precio_compra: 1000 });
  await entrar(page, t.admin);
  await escanear(page, '2*7441001');
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');

  await page.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Corte' }).click();
  await page.getByRole('button', { name: 'Reportes' }).click();
  for (const periodo of ['Un día', '7 días', 'Este mes']) {
    await page.getByRole('group', { name: 'Período' }).getByRole('button', { name: periodo }).click();
    await expect(page.getByRole('main')).toContainText(/3\s000/);
  }
  // Ganancia del admin: 2 × (1 500 − 1 000)
  await expect(page.getByRole('main')).toContainText(/1\s000/);

  await page.keyboard.press('F4');
  await page.getByRole('button', { name: 'Hoy' }).click();
  await expect(page.getByRole('main')).toContainText('General');
  await expect(page.getByRole('main')).toContainText(/3\s000/);
});

test('S-EXC-02: al cerrar el turno se regenera el Excel diario con la fila del día', async ({ page }) => {
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1500 });
  await entrar(page, t.admin);
  await escanear(page, '7441001');
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');
  responderDialogos(page);
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.getByLabel('Efectivo contado').fill('11000');
  await page.keyboard.press('Enter');
  const excel = path.join(TMP, 'excel', 'Ventas_Diarias_CajaPOS.xlsx');
  await expect.poll(() => existsSync(excel), { timeout: 30_000 }).toBe(true);
  const hoja = execFileSync('unzip', ['-p', excel, 'xl/worksheets/sheet1.xml'], { encoding: 'utf8' });
  expect(hoja).toContain('<v>1500</v>');
  expect(hoja).toContain('<v>11500</v>');
  expect(hoja).toContain('<v>11000</v>');
  expect(hoja).toContain('FALTANTE (₡500.00)');
});
