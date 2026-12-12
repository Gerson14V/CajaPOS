import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { BASE, E2E, STORAGE, TMP } from './rutas';

export const API = 'http://127.0.0.1:8181/api';
export const CLAVE_ADMIN = 'admin-e2e';
export const CLAVE_CAJERO = 'cajero-e2e';
export type Tokens = { admin: string; cajero: string };

/** Base nueva para cada archivo de pruebas: 'vacia' = instalación recién hecha; 'configurada' = lista para vender. */
export function reiniciarBase(modo: 'vacia' | 'configurada' = 'configurada'): Tokens {
  const salida = execFileSync('php', [path.join(E2E, 'preparar_base.php'), BASE, TMP, modo], {
    encoding: 'utf8',
    env: { ...process.env, LARAVEL_STORAGE_PATH: STORAGE },
  });
  return JSON.parse(salida.trim() || '{}');
}

/** Llamada directa a la API (para preparar datos o comprobar el resultado de la pantalla). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(token: string | null, metodo: string, ruta: string, cuerpo?: unknown): Promise<{ status: number; datos: T }> {
  const res = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await res.text();
  return { status: res.status, datos: texto ? JSON.parse(texto) : null };
}

let codigo = 0;
export async function crearProducto(token: string, datos: Record<string, unknown> = {}) {
  codigo++;
  const deps = await api(token, 'GET', '/departamentos');
  const res = await api(token, 'POST', '/productos', {
    departamento_id: deps.datos[0].id,
    codigo_barras: `E2E${String(codigo).padStart(4, '0')}`,
    nombre: `Producto ${codigo}`,
    precio_compra: 500,
    precio_venta: 1000,
    controlar_stock: true,
    stock_actual: 20,
    stock_minimo: 0,
    ...datos,
  });
  expect(res.status, JSON.stringify(res.datos)).toBe(201);
  return res.datos;
}

export async function crearCliente(token: string, nombre: string) {
  const res = await api(token, 'POST', '/clientes', { nombre });
  expect(res.status).toBe(201);
  return res.datos;
}

export async function abrirTurnoApi(token: string, monto = 10000) {
  const res = await api(token, 'POST', '/turnos/abrir', { monto_inicial: monto });
  expect(res.status, JSON.stringify(res.datos)).toBe(201);
  return res.datos;
}

/**
 * Entra con una sesión ya creada y un turno abierto (como al volver a abrir la ventana a mitad
 * del turno): la caja pregunta si continuar el turno y se continúa.
 */
export async function entrar(page: Page, token: string) {
  await page.goto('/');
  await page.evaluate((t) => localStorage.setItem('cajapos_auth_token', t), token);
  await page.reload();
  await page.getByRole('button', { name: /Continuar este turno/ }).click();
  await expect(escaner(page)).toBeVisible();
}

/** Ingreso por la pantalla, como lo hace el cajero. */
export async function ingresar(page: Page, usuario: string, clave: string) {
  await page.goto('/');
  await page.getByLabel('Usuario').fill(usuario);
  await page.getByLabel('Contraseña').fill(clave);
  await page.getByRole('button', { name: /Ingresar/ }).click();
}

/** Las alertas del navegador (confirm/prompt) se responden con lo indicado y se anotan. */
export function responderDialogos(page: Page, respuesta: string | boolean = true): string[] {
  const vistos: string[] = [];
  page.on('dialog', async (d) => {
    vistos.push(d.message());
    if (respuesta === false) await d.dismiss();
    else await d.accept(typeof respuesta === 'string' && d.type() === 'prompt' ? respuesta : undefined);
  });
  return vistos;
}

export const escaner = (page: Page) => page.getByLabel('Código o nombre del producto');

/** Escanea un código como el lector: lo escribe y manda Enter de inmediato. */
export async function escanear(page: Page, codigo: string) {
  await escaner(page).fill(codigo);
  await escaner(page).press('Enter');
}

/**
 * Guarda lo que la caja manda a imprimir (tiquetes y cortes se escriben en un iframe oculto):
 * queda en window.__impresiones para comprobar las cifras impresas.
 */
export async function capturarImpresiones(page: Page) {
  await page.addInitScript(() => {
    const escribir = Document.prototype.write;
    Document.prototype.write = function (...partes: string[]) {
      const raiz = window.top as unknown as { __impresiones?: string[] };
      (raiz.__impresiones ??= []).push(partes.join(''));
      return escribir.apply(this, partes);
    };
    // La hoja carta (window.print de la página) se cuenta aparte de los tiquetes del iframe
    window.print = () => {
      if (window === window.top) {
        const raiz = window as unknown as { __hojasImpresas?: number };
        raiz.__hojasImpresas = (raiz.__hojasImpresas ?? 0) + 1;
      }
    };
  });
}

export const hojasImpresas = (page: Page) => page.evaluate(() => (window as unknown as { __hojasImpresas?: number }).__hojasImpresas ?? 0);

export const impresiones = (page: Page) => page.evaluate(() => (window as unknown as { __impresiones?: string[] }).__impresiones ?? []);

/** Monto como lo muestra la caja (es-CR: separador de miles con espacio fino). */
export const montoRegex = (n: number) => new RegExp(n.toLocaleString('es-CR').replace(/\s/g, '\\s'));
