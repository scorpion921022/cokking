import { expect, test, type Page } from '@playwright/test';

// Fase 7: el tutorial del primer día avanza con lo que hace el jugador.

test.skip(({ isMobile }) => isMobile, 'Con teclado, en escritorio');
test.setTimeout(90_000);

async function juego(page: Page) {
  return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.juego!);
}

test('tutorial: moverse, coger, cortar y gestionar; se puede saltar', async ({ page }) => {
  await page.goto('/?pruebas');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('tutorial'));
  const tarjeta = page.locator('#tutorial');
  await expect(tarjeta).toBeVisible();
  await expect(tarjeta).toHaveAttribute('data-paso', 'mover');
  await expect(page.locator('#tutorial-paso')).toContainText('paso 1 de 9');

  // Andar hasta que el tutorial lo note (sin GPU van pocos fotogramas por segundo).
  await page.keyboard.down('KeyW');
  await expect(tarjeta).toHaveAttribute('data-paso', 'coger', { timeout: 15_000 });
  await page.keyboard.up('KeyW');

  // Coger un ingrediente de la nevera y cortarlo en una tabla.
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.teleportFrente!('nevera-verduras'));
  await expect.poll(async () => (await juego(page)).objetivo).toBe('nevera-verduras');
  await page.keyboard.press('KeyE');
  await expect(tarjeta).toHaveAttribute('data-paso', 'cortar');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.teleportFrente!('tabla-1'));
  await expect.poll(async () => (await juego(page)).objetivo).toBe('tabla-1');
  await page.keyboard.press('KeyE');
  await page.keyboard.down('Space');
  await expect(tarjeta).toHaveAttribute('data-paso', 'emplatar', { timeout: 20_000 });
  await page.keyboard.up('Space');
  await expect(page.locator('#tutorial-puntos i.hecho')).toHaveCount(3);

  // Abrir la gestión cumple su paso aunque no toque todavía.
  await page.keyboard.press('Tab');
  await expect(page.locator('#panel-gestion')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.locator('#tutorial-puntos i.hecho')).toHaveCount(4);

  await page.locator('#tutorial-saltar').click();
  await expect(tarjeta).toBeHidden();
});
