import { expect, test, type Page } from '@playwright/test';
import { abrirTurnoApi, api, crearCliente, crearProducto, entrar, escanear, ingresar, CLAVE_ADMIN, reiniciarBase, type Tokens } from './ayudantes';

/**
 * Servidor que no responde en cada acción: la caja debe avisar, sin quedarse colgada ni caer en
 * la pantalla de error, y sin perder lo que se estaba haciendo (tiquete, montos, formulario).
 * El reintento cuando el servidor vuelve se prueba al ingresar y al abrir turno (y en el cobro,
 * que reintenta solo: ver postConReintento).
 */
let t: Tokens;
let turnoId: number;

const ERROR = /No hay conexión con el servidor|No se pudo|Error al|no se pudieron|No se pudieron/i;
const modulos = (page: Page) => page.getByRole('navigation', { name: 'Módulos' });
const modal = (page: Page) => page.locator('.modal.d-block');
const seccion = async (page: Page, nombre: string) => {
  await modulos(page).getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: nombre }).click();
};

/** Espera un aviso de error en pantalla o en una alerta del navegador. */
async function esperarError(page: Page, alertas: string[]) {
  await expect
    .poll(async () => {
      if (alertas.some((a) => ERROR.test(a))) return true;
      const textos = await page.locator('.alert, .cajapos-aviso-flotante, [role=alert]').allInnerTexts();
      return textos.some((x) => ERROR.test(x));
    }, { timeout: 20_000 })
    .toBe(true);
}

type Caso = {
  nombre: string;
  ruta: string | RegExp;
  metodo?: string;
  preparar?: (page: Page) => Promise<void>;
  accion: (page: Page) => Promise<void>;
  despues?: (page: Page) => Promise<void>;
};

const CASOS: Caso[] = [
  {
    nombre: 'cobrar (error 500 del servidor)',
    ruta: '**/api/ventas',
    accion: async (page) => {
      await escanear(page, '7441001');
      await page.keyboard.press('F12');
      await page.keyboard.press('Enter');
    },
    despues: async (page) => {
      await expect(page.locator('.cajapos-aviso-flotante')).toContainText('error interno');
    },
  },
  {
    nombre: 'poner en espera',
    ruta: '**/api/ventas',
    accion: async (page) => {
      await escanear(page, '7441001');
      await page.getByRole('button', { name: 'Poner en espera' }).click();
    },
    despues: async (page) => {
      await expect(page.getByRole('region', { name: 'Venta en curso' })).toContainText('Arroz');
    },
  },
  { nombre: 'recuperar F6', ruta: /\/api\/ventas\?turno_id=/, accion: async (page) => page.keyboard.press('F6') },
  { nombre: 'ventas del día', ruta: /\/api\/ventas\?fecha=/, accion: async (page) => page.getByRole('button', { name: 'Ventas del día' }).click() },
  {
    nombre: 'anular un ticket',
    ruta: '**/api/ventas/*/anular',
    preparar: async (page) => {
      await escanear(page, '7441001');
      await page.keyboard.press('F12');
      await page.keyboard.press('Enter');
      await expect(page.locator('.cajapos-aviso-flotante')).toContainText('registrada');
      page.on('dialog', (d) => void d.accept('Prueba'));
      await page.getByRole('button', { name: 'Ventas del día' }).click();
    },
    accion: async (page) => modal(page).getByRole('button', { name: /Eliminar/ }).first().click(),
  },
  {
    nombre: 'entrada F7',
    ruta: '**/api/turnos/*/movimientos',
    accion: async (page) => {
      await page.keyboard.press('F7');
      await modal(page).locator('input[type=number]').fill('500');
      await modal(page).getByPlaceholder(/Pago a proveedor/).fill('Monedas');
      await page.keyboard.press('Enter');
    },
    despues: async (page) => {
      await expect(modal(page).locator('input[type=number]')).toHaveValue('500');
    },
  },
  {
    nombre: 'crear cliente',
    ruta: '**/api/clientes',
    metodo: 'POST',
    preparar: async (page) => {
      await page.keyboard.press('F2');
      await page.getByRole('button', { name: 'Nuevo cliente' }).click();
    },
    accion: async (page) => {
      await modal(page).locator('input').nth(0).fill('Cliente sin red');
      await page.getByRole('button', { name: 'Guardar Cliente' }).click();
    },
  },
  {
    nombre: 'ver la cuenta de un cliente',
    ruta: '**/api/clientes/*/estado-cuenta',
    preparar: async (page) => page.keyboard.press('F2'),
    accion: async (page) => page.getByText('Rosa').first().click(),
  },
  {
    nombre: 'registrar un abono',
    ruta: '**/api/clientes/*/operacion-credito',
    preparar: async (page) => {
      await page.keyboard.press('F2');
      await page.getByText('Rosa').first().click();
      await page.getByRole('button', { name: 'Registrar abono' }).click();
    },
    accion: async (page) => {
      await modal(page).locator('input[type=number]').fill('500');
      await modal(page).locator('input[type=text], input:not([type])').last().fill('Abono');
      await page.getByRole('button', { name: 'Confirmar Operación' }).click();
    },
  },
  {
    nombre: 'eliminar un cliente',
    ruta: '**/api/clientes/*',
    metodo: 'DELETE',
    preparar: async (page) => {
      page.on('dialog', (d) => void d.accept());
      await page.keyboard.press('F2');
      await page.getByText('Ana').first().click();
    },
    accion: async (page) => page.getByRole('button', { name: 'Eliminar a Ana' }).click(),
  },
  {
    nombre: 'crear producto',
    ruta: '**/api/productos',
    metodo: 'POST',
    preparar: async (page) => {
      await page.keyboard.press('F3');
      await page.getByRole('button', { name: 'Nuevo producto' }).click();
    },
    accion: async (page) => {
      await page.getByLabel('Código de barras o código corto').fill('999');
      await page.getByLabel('Nombre', { exact: true }).fill('Sin red');
      await page.getByLabel('Precio de venta').fill('100');
      await page.getByRole('button', { name: 'Guardar producto' }).click();
    },
    despues: async (page) => {
      await expect(page.getByLabel('Nombre', { exact: true })).toHaveValue('Sin red');
    },
  },
  {
    nombre: 'sugerir código corto',
    ruta: '**/api/productos/sugerir-codigo-corto',
    preparar: async (page) => {
      await page.keyboard.press('F3');
      await page.getByRole('button', { name: 'Nuevo producto' }).click();
    },
    accion: async (page) => page.getByRole('button', { name: 'Sugerir 01-99' }).click(),
  },
  {
    nombre: 'ajustar existencias',
    ruta: '**/api/productos/*/stock',
    preparar: async (page) => {
      await page.keyboard.press('F3');
      await page.getByRole('button', { name: 'Ajustar existencia de Arroz' }).click();
    },
    accion: async (page) => {
      await modal(page).locator('input[type=number]').fill('5');
      await page.getByRole('button', { name: 'Guardar Existencia' }).click();
    },
  },
  {
    nombre: 'eliminar producto',
    ruta: '**/api/productos/*',
    metodo: 'DELETE',
    preparar: async (page) => {
      page.on('dialog', (d) => void d.accept());
      await page.keyboard.press('F3');
    },
    accion: async (page) => page.getByRole('button', { name: 'Eliminar Arroz' }).click(),
  },
  {
    nombre: 'historial de existencias',
    ruta: '**/api/inventario/movimientos',
    preparar: async (page) => page.keyboard.press('F3'),
    accion: async (page) => page.getByRole('button', { name: /Historial/ }).click(),
  },
  {
    nombre: 'reporte de proveedores',
    ruta: /\/api\/reportes\/ventas-periodo/,
    preparar: async (page) => page.keyboard.press('F4'),
    accion: async (page) => page.getByRole('button', { name: 'Consultar' }).click(),
  },
  {
    nombre: 'crear proveedor',
    ruta: '**/api/departamentos',
    metodo: 'POST',
    preparar: async (page) => {
      await page.keyboard.press('F4');
      await page.getByRole('button', { name: /Administrar/ }).click();
    },
    accion: async (page) => {
      await page.getByLabel('Nombre del proveedor nuevo').fill('Sin red');
      await page.getByRole('button', { name: 'Agregar' }).click();
    },
  },
  {
    nombre: 'eliminar proveedor',
    ruta: '**/api/departamentos/*',
    metodo: 'DELETE',
    preparar: async (page) => {
      page.on('dialog', (d) => void d.accept());
      await page.keyboard.press('F4');
      await page.getByRole('button', { name: /Administrar/ }).click();
    },
    accion: async (page) => page.getByRole('button', { name: 'Eliminar Lácteos' }).click(),
  },
  {
    nombre: 'actualizar el corte del turno',
    ruta: '**/api/turnos/*/resumen',
    preparar: async (page) => modulos(page).getByRole('button', { name: 'Corte' }).click(),
    accion: async (page) => page.getByRole('button', { name: /Actualizar/ }).click(),
  },
  {
    nombre: 'corte del día',
    ruta: /\/api\/turnos\/corte-dia/,
    preparar: async (page) => modulos(page).getByRole('button', { name: 'Corte' }).click(),
    accion: async (page) => page.getByRole('button', { name: 'Día completo' }).click(),
  },
  {
    nombre: 'reportes por período',
    ruta: /\/api\/reportes\/ventas-periodo/,
    preparar: async (page) => modulos(page).getByRole('button', { name: 'Corte' }).click(),
    accion: async (page) => page.getByRole('button', { name: 'Reportes' }).click(),
  },
  {
    nombre: 'cerrar turno desde el Corte',
    ruta: '**/api/turnos/*/cerrar',
    preparar: async (page) => {
      page.on('dialog', (d) => void d.accept());
      await modulos(page).getByRole('button', { name: 'Corte' }).click();
      await page.locator('.cajapos-panel.is-abajo .cajapos-cuadre-caja.is-entrada input').first().fill('10000');
    },
    accion: async (page) => page.getByRole('button', { name: /Cerrar turno y salir/ }).click(),
    despues: async (page) => {
      await expect(page.getByRole('heading', { name: /Cerrar turno 1/ })).toBeVisible();
    },
  },
  {
    nombre: 'Salir: consultar el efectivo',
    ruta: '**/api/turnos/*/efectivo',
    accion: async (page) => modulos(page).getByRole('button', { name: 'Salir' }).click(),
  },
  {
    nombre: 'Salir: cerrar el turno',
    ruta: '**/api/turnos/*/cerrar',
    preparar: async (page) => {
      await modulos(page).getByRole('button', { name: 'Salir' }).click();
      await page.getByLabel('Efectivo contado').fill('10000');
    },
    accion: async (page) => page.keyboard.press('Enter'),
    despues: async (page) => {
      await expect(page.getByLabel('Efectivo contado')).toHaveValue('10000');
    },
  },
  {
    nombre: 'guardar configuración',
    ruta: '**/api/configuracion',
    metodo: 'PUT',
    preparar: async (page) => {
      await seccion(page, 'Datos y logo');
      await page.locator('label', { hasText: 'Nombre del Negocio' }).locator('xpath=following-sibling::input[1]').fill('Sin red');
    },
    accion: async (page) => page.getByRole('button', { name: 'Guardar cambios' }).click(),
    despues: async (page) => {
      await expect(page.getByText('Hay cambios sin guardar')).toBeVisible();
    },
  },
  {
    nombre: 'subir logo',
    ruta: '**/api/configuracion/logo',
    preparar: async (page) => seccion(page, 'Datos y logo'),
    accion: async (page) =>
      page.locator('input[type=file]').setInputFiles({
        name: 'logo.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
      }),
  },
  {
    nombre: 'crear cajero',
    ruta: '**/api/usuarios',
    metodo: 'POST',
    preparar: async (page) => seccion(page, 'Cajeros'),
    accion: async (page) => {
      await page.getByPlaceholder('Nombre completo').fill('Sin red');
      await page.getByPlaceholder('Usuario login').fill('sinred');
      await page.getByPlaceholder('Contraseña').fill('clave-sin-red');
      await page.getByRole('button', { name: 'Crear Usuario' }).click();
    },
  },
  {
    nombre: 'cambiar rol de un cajero',
    ruta: '**/api/usuarios/*',
    metodo: 'PUT',
    preparar: async (page) => {
      page.on('dialog', (d) => void d.accept());
      await seccion(page, 'Cajeros');
    },
    accion: async (page) => page.getByRole('row').filter({ hasText: 'Cajero de prueba' }).getByRole('button', { name: /Cambiar a ADMIN/ }).click(),
  },
  {
    nombre: 'respaldar ahora',
    ruta: '**/api/sistema/backup',
    preparar: async (page) => seccion(page, 'Respaldos'),
    accion: async (page) => page.getByRole('button', { name: /Respaldar ahora/ }).click(),
  },
  {
    nombre: 'regenerar Excel diario',
    ruta: '**/api/sistema/excel-diario',
    preparar: async (page) => seccion(page, 'Respaldos'),
    accion: async (page) => page.getByRole('button', { name: /Regenerar Excel diario/ }).click(),
  },
  {
    nombre: 'exportar productos CSV',
    ruta: '**/api/productos-csv/exportar',
    preparar: async (page) => seccion(page, 'Productos CSV'),
    accion: async (page) => page.getByRole('button', { name: /Exportar productos/ }).click(),
  },
  {
    nombre: 'subir un CSV de productos',
    ruta: '**/api/productos-csv/subir',
    preparar: async (page) => seccion(page, 'Productos CSV'),
    accion: async (page) =>
      page.locator('input[type=file]').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from('codigo_barras;nombre;precio_venta\nX1;Uno;100\n') }),
  },
  {
    nombre: 'modo oscuro',
    ruta: '**/api/auth/preferencias',
    accion: async (page) => modulos(page).getByRole('button', { name: 'Cambiar a modo oscuro' }).click(),
    despues: async (page) => {
      await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'light');
    },
  },
];

test.beforeEach(async () => {
  t = reiniciarBase();
  turnoId = (await abrirTurnoApi(t.admin, 10000)).id;
  await crearProducto(t.admin, { codigo_barras: '7441001', nombre: 'Arroz', precio_venta: 1000, stock_actual: 20 });
  const rosa = await crearCliente(t.admin, 'Rosa');
  await crearCliente(t.admin, 'Ana');
  await api(t.admin, 'POST', '/departamentos', { nombre: 'Lácteos' });
  await api(t.admin, 'PUT', '/configuracion', { configuraciones: { habilitar_bitacora_kardex: '1' } });
  await api(t.admin, 'POST', '/ventas', { idempotency_key: 'fiado-rosa', turno_id: turnoId, estado: 'completada', cliente_id: rosa.id,
    items: [{ producto_id: 1, cantidad: 2 }], pagos: [{ metodo_pago: 'credito', monto: 2000 }] });
});

for (const caso of CASOS) {
  test(`S-RED: servidor sin respuesta al ${caso.nombre}`, async ({ page }) => {
    const alertas: string[] = [];
    await entrar(page, t.admin);
    await caso.preparar?.(page);
    page.on('dialog', (d) => {
      if (d.type() !== 'alert') return;
      alertas.push(d.message());
      void d.accept();
    });
    const es500 = caso.nombre.includes('500');
    await page.route(caso.ruta, (ruta) => {
      if (caso.metodo && ruta.request().method() !== caso.metodo) return ruta.continue();
      return es500 ? ruta.fulfill({ status: 500, body: '{"message":"Server Error"}', contentType: 'application/json' }) : ruta.abort('connectionrefused');
    });
    await caso.accion(page);
    if (es500) await expect(page.locator('.cajapos-aviso-flotante')).toContainText('error interno', { timeout: 20_000 });
    else await esperarError(page, alertas);
    await caso.despues?.(page);
    // La caja sigue viva: no cayó en la pantalla de error inesperado
    await expect(page.getByText('Limpiar Carrito y Recargar')).toHaveCount(0);
  });
}

test('S-RED: servidor sin respuesta al ingresar y al abrir turno', async ({ page }) => {
  await api(t.admin, 'POST', `/turnos/${turnoId}/cerrar`, { total_efectivo_contado: 10000 });
  await page.route('**/api/auth/login', (r) => r.abort('connectionrefused'));
  await ingresar(page, 'admin', CLAVE_ADMIN);
  await esperarError(page, []);
  await page.unroute('**/api/auth/login');
  await page.route('**/api/turnos/abrir', (r) => r.abort('connectionrefused'));
  page.on('dialog', (d) => void d.accept());
  await ingresar(page, 'admin', CLAVE_ADMIN);
  await page.getByRole('button', { name: /Abrir turno y vender/ }).click();
  await esperarError(page, []);
  await page.unroute('**/api/turnos/abrir');
  await page.getByRole('button', { name: /Abrir turno y vender/ }).click();
  await expect(page.getByLabel('Código o nombre del producto')).toBeVisible();
});
