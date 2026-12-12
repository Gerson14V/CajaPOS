import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, capturarImpresiones, crearProducto, entrar, escanear, ingresar, CLAVE_ADMIN, impresiones, reiniciarBase, type Tokens } from './ayudantes';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SECCIONES = ['Datos y logo', 'Tema de color', 'Tiquete', 'Formas de pago y crédito', 'Corte de caja', 'Módulos y opciones',
  'Impresora', 'Lector de códigos', 'Cajón de dinero', 'Cajeros', 'Respaldos', 'Productos CSV', 'Base de datos'];

let t: Tokens;

const seccion = (page: Page, nombre: string) => page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: nombre }).click();
const campo = (page: Page, etiqueta: string) =>
  page.locator('label', { hasText: etiqueta }).first().locator('xpath=following-sibling::*[self::input or self::select or self::textarea or self::div][1]').locator('xpath=descendant-or-self::*[self::input or self::select or self::textarea][1]');
const interruptor = (page: Page, etiqueta: string) => page.locator('label', { hasText: etiqueta }).first().locator('xpath=preceding-sibling::input[1]');
const guardar = async (page: Page) => {
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.locator('.alert').first()).toContainText('Cambios guardados');
};
const modulos = (page: Page) => page.getByRole('navigation', { name: 'Módulos' });

async function irAAjustes(page: Page) {
  await modulos(page).getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  t = reiniciarBase();
  await abrirTurnoApi(t.admin, 5000);
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz Tío Pelón', precio_venta: 1250, mostrar_boton_rapido: true });
  await capturarImpresiones(page);
  await entrar(page, t.admin);
  await irAAjustes(page);
});

test('S-CFG-07: cada sección de Ajustes abre sin errores', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  for (const nombre of SECCIONES) {
    await seccion(page, nombre);
    await expect(page.getByRole('main')).toBeVisible();
  }
  expect(errores).toEqual([]);
});

test('S-CFG-08: apagar Clientes y Botones rápidos los oculta en la caja', async ({ page }) => {
  await seccion(page, 'Módulos y opciones');
  await interruptor(page, 'Habilitar Módulo F2 Clientes').uncheck();
  await interruptor(page, 'Mostrar panel lateral de Botones rápidos').uncheck();
  await guardar(page);
  await expect(modulos(page).getByRole('button', { name: /Clientes/ })).toHaveCount(0);
  await page.keyboard.press('F1');
  await page.keyboard.press('F2');
  await expect(page.getByRole('heading', { name: 'Clientes' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Botones rápidos' })).toHaveCount(0);
  await escanear(page, '7441001');
  await expect(page.getByRole('region', { name: 'Venta en curso' })).toContainText('Arroz Tío Pelón');
});

test('S-TIQ-01: tiquete automático de 58 mm con la leyenda y sin el logo', async ({ page }) => {
  await seccion(page, 'Datos y logo');
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect.poll(async () => (await api(t.admin, 'GET', '/configuracion')).datos.logo_archivo).toBeTruthy();
  await campo(page, 'Cédula Física / Jurídica').fill('3-101-123456');
  await campo(page, 'Teléfono').first().fill('2222-3333');
  await campo(page, 'Dirección').fill('100 m norte de la iglesia');
  await guardar(page);
  await seccion(page, 'Tiquete');
  await campo(page, 'Lema / Encabezado del Ticket').fill('Lo mejor del barrio');
  await campo(page, 'Mensaje de Agradecimiento').fill('¡Pura vida, vuelva pronto!');
  await guardar(page);
  await seccion(page, 'Impresora');
  await interruptor(page, 'Imprimir tiquete automáticamente al cobrar').check();
  await campo(page, 'Ancho del Rollo Térmico').selectOption('58');
  await guardar(page);

  await page.keyboard.press('F1');
  await escanear(page, '2*7441001');
  await page.keyboard.press('F12');
  await page.getByLabel('Paga con').fill('5000');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');
  await expect.poll(async () => (await impresiones(page)).length).toBeGreaterThan(0);
  const tiquete = (await impresiones(page)).at(-1)!;
  expect(tiquete).toContain('Comprobante interno - no válido como factura');
  expect(tiquete).toContain('¡Pura vida, vuelva pronto!');
  expect(tiquete).toContain('Lo mejor del barrio');
  expect(tiquete).toContain('3-101-123456');
  expect(tiquete).toContain('2222-3333');
  expect(tiquete).toContain('100 m norte de la iglesia');
  expect(tiquete).toContain('Pulpería de prueba');
  expect(tiquete).toMatch(/58mm/);
  expect(tiquete).toMatch(/2[\s.,]?500,00/);
  expect(tiquete).toMatch(/2[\s.,]?500,00[\s\S]*5[\s.,]?000,00/);
  expect(tiquete, 'el logo nunca va en el tiquete').not.toMatch(/<img/i);
  expect(tiquete.toLowerCase()).not.toContain('iva');
  await api(t.admin, 'DELETE', '/configuracion/logo');
});

test('S-CFG-09: teléfono SINPE en el cobro y fondo sugerido en el primer turno', async ({ page }) => {
  await seccion(page, 'Formas de pago y crédito');
  await campo(page, 'Teléfono SINPE Móvil del Negocio').fill('8888-1234 a nombre de Doña Inés');
  await guardar(page);
  await page.keyboard.press('F1');
  await escanear(page, '7441001');
  await page.keyboard.press('F12');
  await page.getByRole('radio', { name: 'SINPE Móvil' }).click();
  await expect(page.locator('.modal.d-block')).toContainText('8888-1234 a nombre de Doña Inés');
  await page.keyboard.press('Escape');

  // Primer turno del sistema: la apertura viene con el fondo sugerido
  await irAAjustes(page);
  await seccion(page, 'Corte de caja');
  await campo(page, 'Fondo Inicial de Caja por Defecto').fill('25000');
  await guardar(page);
  t = reiniciarBase();
  await api(t.admin, 'PUT', '/configuracion', { configuraciones: { fondo_inicial_sugerido: '25000' } });
  await ingresar(page, 'admin', CLAVE_ADMIN);
  await expect(page.getByLabel('Fondo inicial')).toHaveValue('25000');
});
