import { expect, test, type Page } from '@playwright/test';

// Fase 7 (versión móvil): el bar con el dedo y el tutorial en pantalla táctil.

test.skip(({ isMobile }) => !isMobile, 'Solo en el proyecto móvil');
test.setTimeout(90_000);

async function juego(page: Page) {
  return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.juego!);
}

async function frente(page: Page, id: string) {
  await page.evaluate((id) => window.__THREE_GAME_TEST_HOOKS__!.teleportFrente!(id), id);
  await expect.poll(async () => (await juego(page)).objetivo).toBe(id);
}

test('móvil: un mojito con el selector de botellas y agitando con Usar', async ({ page }, info) => {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(err.message));
  await page.goto('/?pruebas');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('barra'));
  await expect(page.locator('#touch-controls')).toBeVisible();

  await frente(page, 'copas');
  await page.locator('#boton-coger').tap();
  await expect.poll(async () => (await juego(page)).enMano).toBe('Copa vacía');
  // Menta, azúcar y lima del frutero; ron del estante: se tocan en el selector.
  await frente(page, 'frutero');
  for (const i of [1, 2, 0]) await page.locator(`#selector [data-indice="${i}"]`).tap();
  await frente(page, 'botellero');
  await page.locator('#selector [data-indice="0"]').tap();
  await frente(page, 'hielo');
  await page.locator('#boton-coger').tap();
  await expect.poll(async () => (await juego(page)).enMano).toContain('Copa con');
  await frente(page, 'coctelera');
  await page.locator('#boton-coger').tap();
  await expect.poll(async () => (await juego(page)).enMano).toBeNull();

  // Mantener Usar hasta que el medidor esté en la zona verde.
  const usar = page.locator('#boton-usar');
  await usar.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'touch', isPrimary: true });
  await expect.poll(() => page.locator('#hud-pista').textContent(), { timeout: 20_000 }).toContain('en su punto');
  await usar.dispatchEvent('pointerup', { pointerId: 7, pointerType: 'touch', isPrimary: true });
  await page.locator('#boton-coger').tap();
  await expect.poll(async () => (await juego(page)).enMano).toBe('Mojito');
  await page.screenshot({ path: info.outputPath('movil-bar.png') });
  expect(errores).toEqual([]);
});

test('móvil: el tutorial usa los textos táctiles y no tapa los controles', async ({ page }) => {
  await page.goto('/?pruebas');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('tutorial'));
  const t = page.locator('#tutorial');
  await expect(t).toBeVisible();
  await expect(page.locator('#tutorial-texto')).toContainText('joystick');
  const a = (await t.boundingBox())!;
  const stick = (await page.locator('#touch-stick').boundingBox())!;
  const botones = (await page.locator('.botones-accion').boundingBox())!;
  const solapa = (x: typeof a, y: typeof a) => x.x < y.x + y.width && y.x < x.x + x.width && x.y < y.y + y.height && y.y < x.y + x.height;
  expect(solapa(a, stick)).toBe(false);
  expect(solapa(a, botones)).toBe(false);
});
