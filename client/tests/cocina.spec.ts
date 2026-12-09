import { expect, test, type Page } from '@playwright/test';

// Partida real con teclado: el bot se coloca frente a cada estación con el hook
// de pruebas y pulsa las mismas teclas que un jugador (E y Espacio).

test.skip(({ isMobile }) => isMobile, 'El recorrido con teclado se prueba en escritorio');

async function juego(page: Page) {
  return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.juego!);
}

async function frente(page: Page, id: string) {
  await page.evaluate((id) => window.__THREE_GAME_TEST_HOOKS__!.teleportFrente!(id), id);
  await page.waitForTimeout(60);
  await expect.poll(async () => (await juego(page)).objetivo).toBe(id);
}

async function e(page: Page) {
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(80);
}

/** Mantiene Espacio hasta que se cumpla la condición (el tiempo de juego depende de los FPS). */
async function mantenerEspacioHasta(page: Page, condicion: () => Promise<boolean>) {
  await page.keyboard.down('Space');
  await expect.poll(condicion, { timeout: 20_000 }).toBe(true);
  await page.keyboard.up('Space');
}

test.setTimeout(90_000);

test('servir una ensalada completa con teclado: pedido, corte, emplatado, cobro y fregado', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errores.push(m.text()));

  await page.goto('/');
  await page.locator('#boton-empezar').click();
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.pararLlegadas!());
  const { mesaId } = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.crearCliente!('ensalada'));
  expect(mesaId).toBeTruthy();
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.avanzar!(8));
  await expect.poll(async () => (await juego(page)).clientes[0]?.fase).toBe('pidiendo');

  // Tomar el pedido.
  await frente(page, mesaId!);
  await e(page);
  await expect.poll(async () => (await juego(page)).clientes[0]?.fase).toBe('esperandoComida');
  await expect(page.locator('.ticket')).toContainText('Ensalada');

  // Lechuga y tomate a las tablas, y cortar manteniendo Espacio.
  for (const [nevera, tabla, nombre] of [
    ['nevera-lechuga', 'tabla-1', 'Lechuga cortada'],
    ['nevera-tomate', 'tabla-2', 'Tomate cortado'],
  ]) {
    await frente(page, nevera);
    await e(page);
    await frente(page, tabla);
    await e(page);
    await mantenerEspacioHasta(page, async () => (await juego(page)).estaciones[tabla] === nombre);
  }

  // Plato limpio + emplatar las dos cosas.
  await frente(page, 'platos');
  await e(page);
  await frente(page, 'tabla-1');
  await e(page);
  await frente(page, 'tabla-2');
  await e(page);
  expect((await juego(page)).enMano).toBe('Plato con lechuga cortada, tomate cortado');

  // Servir.
  await frente(page, mesaId!);
  await e(page);
  await expect.poll(async () => (await juego(page)).clientes[0]?.fase).toBe('comiendo');

  // Terminar de comer y cobrar.
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.avanzar!(7));
  await expect.poll(async () => (await juego(page)).clientes[0]?.fase).toBe('esperandoCuenta');
  await e(page);
  await expect.poll(async () => (await juego(page)).dinero).toBeGreaterThanOrEqual(8);
  expect((await juego(page)).resenas).toEqual([5]);
  await expect(page.locator('#hud-caja')).not.toHaveText('0 €');

  // Recoger el plato sucio y fregarlo.
  await e(page);
  expect((await juego(page)).enMano).toBe('Plato sucio');
  await frente(page, 'fregadero');
  await e(page);
  expect((await juego(page)).enMano).toBeNull();
  await mantenerEspacioHasta(page, async () => (await page.locator('.contador').filter({ hasText: 'limpio' }).textContent()) === '3 limpios');
  await expect(page.locator('.contador').filter({ hasText: 'limpios' })).toHaveText('3 limpios');

  expect(errores).toEqual([]);
});

test('la jornada termina con el resumen y se puede volver a jugar', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('complete'));
  await expect(page.locator('#pantalla-resumen')).toBeVisible();
  await page.locator('#boton-reiniciar').click();
  await expect(page.locator('#pantalla-resumen')).toBeHidden();
  await expect.poll(async () => (await juego(page)).fase).toBe('jugando');
  await expect(page.locator('#hud-reloj')).toHaveText(/^[34]:\d\d$/);
});
