import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  abrirTurnoApi, api, capturarImpresiones, CLAVE_ADMIN, crearCliente, crearProducto, entrar, escanear, escaner, hojasImpresas,
  impresiones, ingresar, reiniciarBase, responderDialogos, type Tokens,
} from './ayudantes';
import { BASE, TMP } from './rutas';

// Elementos de cada pantalla que no recorren los flujos principales (ver PRUEBAS_FUNCIONALES.md)
let t: Tokens;
let turnoId: number;

const aviso = (page: Page) => page.locator('.cajapos-aviso-flotante');
const modal = (page: Page) => page.locator('.modal.d-block');
const tiquete = (page: Page) => page.getByRole('region', { name: 'Venta en curso' });
const linea = (page: Page, nombre: string) => tiquete(page).getByRole('row').filter({ hasText: nombre });
const modulos = (page: Page) => page.getByRole('navigation', { name: 'Módulos' });
const sql = (consulta: string) => execFileSync('sqlite3', [BASE, consulta], { encoding: 'utf8' }).trim();

async function venderEfectivo(page: Page, codigo: string) {
  await escanear(page, codigo);
  await page.keyboard.press('F12');
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('registrada');
}

test.beforeEach(async ({ page }) => {
  t = reiniciarBase();
  turnoId = (await abrirTurnoApi(t.admin, 10000)).id;
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1000, stock_actual: 20 });
  await crearProducto(t.admin, { codigo_barras: '7441002', nombre: 'Frijoles', precio_venta: 900, stock_actual: 3, mostrar_boton_rapido: true });
  await crearProducto(t.admin, { codigo_barras: '7441003', nombre: 'Frijoles rojos', precio_venta: 950, stock_actual: 0, mostrar_boton_rapido: true });
  await capturarImpresiones(page);
});

test.describe('Ventas', () => {
  test.beforeEach(async ({ page }) => entrar(page, t.admin));

  test('S-EL-VEN-01: Vaciar tiquete borra el tiquete y olvida el ticket recuperado', async ({ page }) => {
    await escanear(page, '7441001');
    await page.getByRole('button', { name: 'Poner en espera' }).click();
    await expect(aviso(page)).toContainText('guardado en espera');
    await page.keyboard.press('F6');
    await page.getByRole('button', { name: /Ticket #1/ }).click();
    await expect(linea(page, 'Arroz')).toBeVisible();
    await page.getByRole('button', { name: /Vaciar tiquete/ }).click();
    await expect(tiquete(page).getByRole('row')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /Vaciar tiquete/ })).toHaveCount(0);
    // Lo siguiente es una venta nueva: el ticket recuperado sigue en espera
    await venderEfectivo(page, '7441001');
    const ventas = (await api(t.admin, 'GET', '/ventas')).datos;
    expect(ventas.map((v: { estado: string }) => v.estado).sort()).toEqual(['completada', 'en_espera']);
  });

  test('S-EL-VEN-02: sugerencias con clic, botón Enter, varios resultados y foco del lector', async ({ page }) => {
    await escaner(page).fill('frij');
    await page.getByRole('button', { name: /Frijoles rojos/ }).first().waitFor();
    await escaner(page).press('Enter');
    await expect(aviso(page)).toContainText('2 productos coinciden');
    await page.locator('.list-group button').filter({ hasText: 'Frijoles' }).first().click();
    await expect(linea(page, 'Frijoles')).toBeVisible();
    await escaner(page).fill('7441001');
    await page.getByTitle('Agregar producto').click();
    await expect(linea(page, 'Arroz')).toBeVisible();
    // Clic en una zona vacía devuelve el foco al lector
    await page.getByRole('heading', { name: 'Botones rápidos' }).click();
    await expect(escaner(page)).toBeFocused();
    // Con el foco en un botón, escribir y borrar va igual al lector
    await page.getByRole('button', { name: 'Artículo común' }).focus();
    await page.keyboard.type('7441');
    await page.getByRole('button', { name: 'Artículo común' }).focus();
    await page.keyboard.press('Backspace');
    await expect(escaner(page)).toHaveValue('744');
  });

  test('S-EL-VEN-03: botones rápidos muestran Quedan / Agotado; agotado no se agrega', async ({ page }) => {
    const panel = page.getByRole('complementary', { name: 'Botones rápidos y cobro' });
    await expect(panel.getByRole('button', { name: /Frijoles Ducal|^Frijoles ₡/ }).or(panel.getByRole('button', { name: /Frijoles.*Quedan 3/ }))).toContainText('Quedan 3');
    await expect(panel.getByRole('button', { name: /Frijoles rojos/ })).toContainText('Agotado');
    await panel.getByRole('button', { name: /Frijoles rojos/ }).click();
    await expect(aviso(page)).toContainText('Sin existencias');
    await expect(linea(page, 'Frijoles rojos')).toHaveCount(0);
  });

  test('S-EL-VEN-04: cantidad en la línea: mayor a la existencia se ajusta, 0 quita la línea', async ({ page }) => {
    await escanear(page, '7441002');
    const cantidad = linea(page, 'Frijoles').getByLabel(/Cantidad de/);
    await cantidad.fill('9');
    await expect(aviso(page)).toContainText('Máximo disponible: 3');
    await expect(cantidad).toHaveValue('3');
    await cantidad.fill('0');
    await expect(linea(page, 'Frijoles')).toHaveCount(0);
  });

  test('S-EL-VEN-05: avisos del cobro (falta cliente, mixto no cuadra, efectivo insuficiente) y botón Imprimir tiquete del aviso', async ({ page }) => {
    await escanear(page, '7441001');
    await page.keyboard.press('F12');
    // Los montos no aceptan negativos: la tecla "-" no escribe
    await page.getByLabel('Paga con').fill('');
    await page.getByLabel('Paga con').press('-');
    await page.getByLabel('Paga con').press('5');
    await expect(page.getByLabel('Paga con')).toHaveValue('5');
    await page.getByLabel('Paga con').fill('500');
    await expect(modal(page)).toContainText('El monto recibido en efectivo es menor al total');
    await page.getByRole('radio', { name: 'Crédito (fiado)' }).click();
    await expect(modal(page)).toContainText(/cliente/i);
    await page.getByRole('radio', { name: 'Mixto' }).click();
    await modal(page).locator('.col-6', { hasText: 'Monto en Efectivo' }).locator('input').fill('100');
    await expect(modal(page)).toContainText(/no (cuadra|coincide)|Faltan|suma/i);
    await page.getByRole('radio', { name: 'Efectivo' }).click();
    await page.getByLabel('Paga con').fill('1000');
    await page.getByRole('button', { name: /Confirmar cobro/ }).click();
    await aviso(page).getByRole('button', { name: /Imprimir tiquete/ }).click();
    await expect.poll(async () => (await impresiones(page)).some((h) => h.includes('Comprobante interno'))).toBe(true);
  });

  test('S-EL-VEN-06: Ventas del día: filtros, reimprimir copia y anular un ticket en espera no cambia existencias', async ({ page }) => {
    await venderEfectivo(page, '7441001');
    await escanear(page, '2*7441002');
    await page.getByRole('button', { name: 'Poner en espera' }).click();
    await expect(aviso(page)).toContainText('guardado en espera');
    await page.getByRole('button', { name: 'Ventas del día' }).click();
    const filas = modal(page).locator('tbody tr');
    await expect(filas).toHaveCount(2);
    await modal(page).getByRole('group', { name: 'Filtrar tickets' }).getByRole('button', { name: 'Completadas' }).click();
    await expect(filas).toHaveCount(1);
    await modal(page).getByRole('group', { name: 'Filtrar tickets' }).getByRole('button', { name: 'Anuladas' }).click();
    await expect(filas).toContainText('No hay tickets con este filtro');
    await modal(page).getByRole('group', { name: 'Filtrar tickets' }).getByRole('button', { name: 'En espera' }).click();
    await expect(filas).toHaveCount(1);
    await modal(page).getByRole('group', { name: 'Filtrar tickets' }).getByRole('button', { name: 'Todas' }).click();
    await expect(modal(page)).toContainText(/Total Cobrado Hoy: ₡\s*1\s000/);

    await modal(page).getByTitle('Reimprimir tiquete').click();
    await expect.poll(async () => (await impresiones(page)).some((h) => h.includes('(COPIA)'))).toBe(true);

    const stockAntes = (await api(t.admin, 'GET', '/productos')).datos.find((p: { codigo_barras: string }) => p.codigo_barras === '7441002').stock_actual;
    responderDialogos(page, 'Cliente no volvió');
    await modal(page).getByRole('group', { name: 'Filtrar tickets' }).getByRole('button', { name: 'En espera' }).click();
    await modal(page).getByRole('button', { name: /Eliminar/ }).click();
    await expect(aviso(page)).toContainText('anulado');
    const stockDespues = (await api(t.admin, 'GET', '/productos')).datos.find((p: { codigo_barras: string }) => p.codigo_barras === '7441002').stock_actual;
    expect(stockDespues).toBe(stockAntes);
  });

  test('S-EL-VEN-07: F6 sin tickets en espera y Esc cierra cada ventana', async ({ page }) => {
    await page.keyboard.press('F6');
    await expect(modal(page)).toContainText('No hay tickets en espera actualmente.');
    await page.keyboard.press('Escape');
    await expect(modal(page)).toHaveCount(0);
    for (const abrir of [
      () => page.getByRole('button', { name: 'Artículo común' }).click(),
      () => page.keyboard.press('F7'),
      () => page.keyboard.press('F8'),
      () => page.getByRole('button', { name: 'Ventas del día' }).click(),
    ]) {
      await abrir();
      await expect(modal(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(modal(page)).toHaveCount(0);
    }
    // Con una ventana abierta, F2/F3 no cambian de pantalla
    await page.keyboard.press('F7');
    await page.keyboard.press('F3');
    await expect(page.getByRole('heading', { name: 'Productos' })).toHaveCount(0);
  });
});

test('S-EL-ING-01: apertura con Usar sugerido, sumas, Borrar, Lo dejado y Volver', async ({ page }) => {
  await api(t.admin, 'POST', `/turnos/${turnoId}/cerrar`, { total_efectivo_contado: 10000, efectivo_dejado_caja: 8000 });
  await api(t.admin, 'PUT', '/configuracion', { configuraciones: { fondo_inicial_sugerido: '15000' } });
  await ingresar(page, 'admin', CLAVE_ADMIN);
  const fondo = page.getByLabel('Fondo inicial');
  await expect(fondo).toHaveValue('8000');
  await page.getByRole('button', { name: /Usar sugerido/ }).click();
  await expect(fondo).toHaveValue('15000');
  await page.getByRole('button', { name: '+ ₡5 000' }).click();
  await expect(fondo).toHaveValue('20000');
  await page.getByRole('button', { name: 'Borrar' }).click();
  await expect(fondo).toHaveValue('0');
  await page.getByRole('button', { name: /Lo dejado/ }).click();
  await expect(fondo).toHaveValue('8000');
  // Ya se cerró un turno hoy: pregunta antes de abrir otro; cancelar no abre
  const dialogos = responderDialogos(page, false);
  await page.getByRole('button', { name: /Abrir turno y vender/ }).click();
  await expect.poll(() => dialogos[0] ?? '').toContain('ABRIR UN TURNO NUEVO');
  await expect(page.getByRole('heading', { name: 'Abrir turno' })).toBeVisible();
  await page.getByRole('button', { name: 'Volver' }).click();
  await expect(page.getByRole('heading', { name: /Ingresar a la caja/ })).toBeVisible();
});

test('S-EL-ING-02: venta sin terminar se ofrece al volver y se puede descartar', async ({ page }) => {
  await entrar(page, t.admin);
  await escanear(page, '7441001');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByText('Venta sin terminar')).toBeVisible();
  await page.getByRole('button', { name: 'Descartar esa venta' }).click();
  await expect(page.getByText('Venta sin terminar')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(escaner(page)).toBeVisible();
  await expect(linea(page, 'Arroz')).toHaveCount(0);
});

test('S-EL-ING-03: cajero con la configuración inicial pendiente ve el aviso y Salir', async ({ page }) => {
  t = reiniciarBase('vacia');
  sql("INSERT INTO usuarios (nombre, username, password, rol, activo, created_at, updated_at) VALUES ('Caja', 'caja', '$2y$12$abcdefghijklmnopqrstuuJ6h4zN0q0k1m2n3o4p5q6r7s8t9u0v1w', 'cajero', 1, datetime('now'), datetime('now'))");
  // Contraseña conocida para el cajero: se le asigna desde la API del admin no disponible sin asistente; se usa el hash de 'admin123' del admin
  sql("UPDATE usuarios SET password = (SELECT password FROM usuarios WHERE username = 'admin') WHERE username = 'caja'");
  await ingresar(page, 'caja', 'admin123');
  await expect(page.getByRole('heading', { name: 'La caja todavía no está configurada' })).toBeVisible();
  await page.locator('.cajapos-hoja').getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: 'Bienvenido a CajaPOS' })).toBeVisible();
});

test('S-EL-APP-01: turno abierto desde ayer: franja con Ir al corte y aviso en el corte', async ({ page }) => {
  sql(`UPDATE turnos_caja SET fecha_apertura = datetime(fecha_apertura, '-1 day') WHERE id = ${turnoId}`);
  await entrar(page, t.admin);
  await expect(page.getByText(/está abierto desde el .*\(ayer\)/)).toBeVisible();
  await page.getByRole('button', { name: /Ir al corte/ }).click();
  await expect(page.getByRole('heading', { name: 'Corte', exact: true })).toBeVisible();
  await expect(page.getByText(/lleva 2 días abierto/)).toBeVisible();
});

test('S-EL-APP-02: cerrar la ventana con sesión pide confirmación', async ({ page }) => {
  await entrar(page, t.admin);
  let tipo = '';
  page.on('dialog', async (d) => {
    tipo = d.type();
    await d.dismiss();
  });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => tipo).toBe('beforeunload');
});

test.describe('Clientes, productos y proveedores', () => {
  test.beforeEach(async ({ page }) => entrar(page, t.admin));

  test('S-EL-CLI-01: buscar por teléfono, filtros Con deuda y Pasados del límite, Saldar Total', async ({ page }) => {
    await api(t.admin, 'PUT', '/configuracion', { configuraciones: { limite_credito_default: '1500' } });
    const rosa = await crearCliente(t.admin, 'Rosa');
    await api(t.admin, 'PUT', `/clientes/${rosa.id}`, { telefono: '8888-1111' });
    await crearCliente(t.admin, 'Ana');
    await api(t.admin, 'POST', '/ventas', { idempotency_key: 'f-rosa', turno_id: turnoId, estado: 'completada', cliente_id: rosa.id,
      items: [{ producto_id: 1, cantidad: 2 }], pagos: [{ metodo_pago: 'credito', monto: 2000 }] });
    await page.reload();
    await page.getByRole('button', { name: /Continuar este turno/ }).click();
    await page.keyboard.press('F2');
    const filas = page.locator('table tbody tr');
    await expect(filas).toHaveCount(2);
    await page.getByLabel('Buscar cliente').fill('8888-1111');
    await expect(filas).toHaveCount(1);
    await page.getByLabel('Buscar cliente').fill('');
    await page.getByRole('group', { name: 'Filtrar clientes' }).getByRole('button', { name: 'Con deuda' }).click();
    await expect(filas).toHaveCount(1);
    await page.getByRole('group', { name: 'Filtrar clientes' }).getByRole('button', { name: 'Pasados del límite' }).click();
    await expect(filas.first()).toContainText('Pasó el límite');
    await filas.first().click();
    await page.getByRole('button', { name: 'Registrar abono' }).click();
    await page.getByRole('button', { name: /Saldar Total/ }).click();
    await expect(modal(page).locator('input[type=number]')).toHaveValue(/^2000(\.00)?$/);
    await modal(page).locator('input[type=text], input:not([type])').last().fill('Salda la cuenta');
    await page.getByRole('button', { name: 'Confirmar Operación' }).click();
    await expect.poll(async () => Number((await api(t.admin, 'GET', '/clientes')).datos.find((c: { id: number }) => c.id === rosa.id).saldo_deudor)).toBe(0);
    await expect(page.locator('.cajapos-movimientos')).toContainText('abono', { ignoreCase: true });
  });

  test('S-EL-PRO-01: filtros de productos, Historial (kardex) del admin y Esc', async ({ page }) => {
    await api(t.admin, 'PUT', '/configuracion', { configuraciones: { habilitar_bitacora_kardex: '1' } });
    await page.reload();
    await page.getByRole('button', { name: /Continuar este turno/ }).click();
    await page.keyboard.press('F3');
    const filas = page.locator('table tbody tr');
    await expect(filas).toHaveCount(3);
    await page.getByRole('group', { name: 'Filtrar por existencia' }).getByRole('button', { name: /Agotados \(1\)/ }).click();
    await expect(filas).toHaveCount(1);
    await page.getByRole('group', { name: 'Filtrar por existencia' }).getByRole('button', { name: /Por agotarse/ }).click();
    await expect(filas).toContainText('Frijoles');
    await page.getByRole('group', { name: 'Filtrar por existencia' }).getByRole('button', { name: 'Todos' }).click();
    await page.getByLabel('Buscar producto').fill('7441001');
    await expect(filas).toHaveCount(1);
    await page.getByLabel('Buscar producto').fill('');
    await page.getByRole('button', { name: 'Ajustar existencia de Arroz' }).click();
    await page.locator('.modal.d-block input[type=number]').fill('4');
    await page.getByRole('button', { name: 'Guardar Existencia' }).click();
    await expect(modal(page)).toHaveCount(0);
    await page.getByRole('button', { name: /Historial/ }).click();
    await expect(modal(page)).toContainText('Arroz');
    await page.keyboard.press('Escape');
    await expect(modal(page)).toHaveCount(0);
  });

  test('S-EL-PRV-01: proveedores 7 días, Este mes, rango, detalle del proveedor', async ({ page }) => {
    await venderEfectivo(page, '7441001');
    await page.keyboard.press('F4');
    for (const periodo of ['7 días', 'Este mes', 'Hoy']) {
      await page.getByRole('group', { name: 'Período' }).getByRole('button', { name: periodo }).click();
      await expect(page.getByRole('main')).toContainText('General');
    }
    await page.getByLabel('Desde').fill('2020-01-01');
    await page.getByLabel('Hasta').fill('2020-01-31');
    await page.getByRole('button', { name: 'Consultar' }).click();
    // Sin ventas en el rango: los proveedores aparecen en ₡0 y no hay líder
    await expect(page.getByRole('main')).toContainText('Sin ventas');
    await page.getByRole('group', { name: 'Período' }).getByRole('button', { name: 'Hoy' }).click();
    await page.locator('table tbody tr').filter({ hasText: 'General' }).click();
    await expect(page.getByRole('complementary', { name: 'Productos del proveedor' })).toContainText('Arroz');
  });
});

test.describe('Corte y reportes', () => {
  test.beforeEach(async ({ page }) => {
    await entrar(page, t.admin);
    await venderEfectivo(page, '7441001');
    await modulos(page).getByRole('button', { name: 'Corte' }).click();
  });

  test('S-EL-COR-01: Otro día, fecha sin movimientos, Actualizar, Hoja y Tiquete', async ({ page }) => {
    // La lista de días trae el de hoy con su cantidad de tiquetes; elegirlo abre el corte de ese día
    await expect(page.getByLabel('Ver el corte de otro día').locator('option').nth(1)).toContainText('1 tiquete');
    await page.getByLabel('Ver el corte de otro día').selectOption({ index: 1 });
    await expect(page.getByRole('heading', { name: /Corte del día/ })).toBeVisible();
    await page.getByLabel('Elegir fecha del corte').fill('2020-01-15');
    await expect(page.getByText(/Sin movimientos el/)).toBeVisible();
    await page.getByRole('button', { name: 'Mi turno' }).click();
    await page.getByRole('button', { name: /Actualizar/ }).click();
    await expect(page.getByText('Turno en curso')).toBeVisible();
    await page.getByTitle('Imprimir en hoja carta').click();
    await expect.poll(() => hojasImpresas(page)).toBe(1);
    await page.getByTitle('Imprimir en la impresora de tiquetes').click();
    await expect.poll(async () => (await impresiones(page)).some((h) => h.includes('Corte de caja'))).toBe(true);
  });

  test('S-EL-COR-02: reportes Rango con y sin ventas', async ({ page }) => {
    await page.getByRole('button', { name: 'Reportes' }).click();
    await page.getByRole('group', { name: 'Período' }).getByRole('button', { name: 'Rango' }).click();
    const hoy = sql("SELECT date('now','localtime')");
    await page.getByLabel('Desde').fill('2020-01-01');
    await page.getByLabel('Hasta').fill(hoy);
    await page.getByRole('button', { name: 'Consultar' }).click();
    await expect(page.getByRole('main')).toContainText(/1\s000/);
    await page.getByLabel('Hasta').fill('2020-02-01');
    await page.getByRole('button', { name: 'Consultar' }).click();
    await expect(page.getByRole('main')).toContainText('No hay ventas en este período.');
  });
});

test.describe('Ajustes', () => {
  test.beforeEach(async ({ page }) => {
    await entrar(page, t.admin);
    await modulos(page).getByRole('button', { name: 'Ajustes' }).click();
  });
  const seccion = (page: Page, nombre: string) => page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: nombre }).click();

  test('S-EL-AJU-01: Base de datos: Compactar y generar copia crea un respaldo', async ({ page }) => {
    await seccion(page, 'Base de datos');
    await page.getByRole('button', { name: /Compactar \(VACUUM\)/ }).click();
    await expect.poll(() => readdirSync(path.join(TMP, 'respaldos')).filter((f) => f.endsWith('_manual.sqlite')).length, { timeout: 30_000 }).toBe(1);
  });

  test('S-EL-AJU-02: Impresora: tiquete de prueba; Lector: apagar sonidos se guarda', async ({ page }) => {
    await seccion(page, 'Impresora');
    await page.getByRole('button', { name: /Imprimir tiquete de prueba/ }).click();
    await expect.poll(async () => (await impresiones(page)).some((h) => h.includes('Artículo de prueba'))).toBe(true);
    await seccion(page, 'Lector de códigos');
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    await page.getByRole('button', { name: /Probar pitido/ }).click();
    await page.getByRole('button', { name: /Probar error/ }).click();
    expect(errores).toEqual([]);
    await page.locator('label', { hasText: 'Sonidos de caja' }).locator('xpath=preceding-sibling::input[1]').uncheck();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect.poll(async () => (await api(t.admin, 'GET', '/configuracion')).datos.sonidos_caja).toBe('0');
    await seccion(page, 'Cajón de dinero');
    await expect(page.getByRole('main')).toContainText('Cajón de Dinero');
  });

  test('S-EL-AJU-03: Cajeros: editar nombre y contraseña, no eliminarse a sí mismo, Esc', async ({ page }) => {
    await seccion(page, 'Cajeros');
    const filaAdmin = page.getByRole('row').filter({ hasText: 'Administrador' });
    await expect(filaAdmin.getByRole('button', { name: 'Eliminar' })).toBeDisabled();
    const fila = page.getByRole('row').filter({ hasText: 'Cajero de prueba' });
    await fila.getByRole('button', { name: /Editar/ }).click();
    await page.keyboard.press('Escape');
    await expect(modal(page)).toHaveCount(0);
    await fila.getByRole('button', { name: /Editar/ }).click();
    await modal(page).locator('label', { hasText: 'Nombre Completo' }).locator('xpath=following-sibling::input[1]').fill('Cajera Ñañez');
    await modal(page).getByPlaceholder('Deje en blanco para mantener la actual').fill('nueva-clave-1');
    await modal(page).getByRole('button', { name: /Guardar Cambios/ }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Cajera Ñañez' })).toBeVisible();
    expect((await api(null, 'POST', '/auth/login', { username: 'cajero', password: 'nueva-clave-1' })).status).toBe(200);
  });
});
