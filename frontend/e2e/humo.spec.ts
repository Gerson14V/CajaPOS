import { expect, test } from '@playwright/test';
import { CLAVE_ADMIN, ingresar, reiniciarBase } from './ayudantes';

test('humo: ingresa, abre turno y llega a Ventas', async ({ page }) => {
  reiniciarBase();
  await ingresar(page, 'admin', CLAVE_ADMIN);
  await page.getByRole('button', { name: /Abrir turno/ }).click();
  await expect(page.getByLabel('Código o nombre del producto')).toBeVisible();
});
