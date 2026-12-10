import { expect, test, type Page } from '@playwright/test';

// Fase 6: el jugador prepara cócteles con el teclado detrás de la barra.

test.skip(({ isMobile }) => isMobile, 'El recorrido con teclado se prueba en escritorio');
test.setTimeout(90_000);

async function juego(page: Page) {
  return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.juego!);
}

async function frente(page: Page, id: string) {
  await page.evaluate((id) => window.__THREE_GAME_TEST_HOOKS__!.teleportFrente!(id), id);
  await page.waitForTimeout(60);
  await expect.poll(async () => (await juego(page)).objetivo).toBe(id);
}

async function tecla(page: Page, codigo: string) {
  await page.keyboard.press(codigo);
  await page.waitForTimeout(90);
}

async function enMano(page: Page) {
  return (await juego(page)).enMano;
}

test('barra: cuba libre directo y mojito agitado, servidos a un cliente de bar', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.goto('/?pruebas');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('barra'));
  const cliente = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.crearCliente!(['cubaLibre', 'mojito'], 'bar'));
  expect(cliente.mesaId).toMatch(/^barra-/);

  // Tomar nota en la barra cuando el cliente ya está sentado.
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.avanzar!(10));
  await frente(page, cliente.mesaId!);
  await tecla(page, 'KeyE');
  await expect.poll(async () => (await juego(page)).clientes[0].fase).toBe('esperandoComida');

  // Cuba libre: hielo, ron, cola, lima (directo en el vaso).
  await frente(page, 'copas');
  await tecla(page, 'KeyE');
  await expect.poll(() => enMano(page)).toBe('Copa vacía');
  await frente(page, 'hielo');
  await tecla(page, 'KeyE');
  await frente(page, 'botellero');
  await tecla(page, 'Digit1');
  await tecla(page, 'Digit2');
  await frente(page, 'frutero');
  await tecla(page, 'Digit1');
  await expect.poll(() => enMano(page)).toBe('Cuba libre');
  await frente(page, cliente.mesaId!);
  await tecla(page, 'KeyE');
  await expect.poll(async () => (await juego(page)).stats.cocteles).toBe(1);

  // Mojito: menta, azúcar, lima, ron, hielo; luego agitar en la coctelera.
  await frente(page, 'copas');
  await tecla(page, 'KeyE');
  await frente(page, 'frutero');
  await tecla(page, 'Digit2');
  await tecla(page, 'Digit3');
  await tecla(page, 'Digit1');
  await frente(page, 'botellero');
  await tecla(page, 'Digit1');
  await frente(page, 'hielo');
  await tecla(page, 'KeyE');
  await frente(page, 'coctelera');
  await tecla(page, 'KeyE');
  await expect.poll(() => enMano(page)).toBeNull();
  await expect(page.locator('.medidor-agitado')).toBeVisible();
  await page.keyboard.down('Space');
  await expect
    .poll(async () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.juego!.estaciones.coctelera !== null && document.querySelector('#hud-pista')?.textContent?.includes('en su punto')), { timeout: 20_000 })
    .toBe(true);
  await page.keyboard.up('Space');
  await tecla(page, 'KeyE');
  await expect.poll(() => enMano(page)).toBe('Mojito');
  await frente(page, cliente.mesaId!);
  await tecla(page, 'KeyE');
  await expect.poll(async () => (await juego(page)).stats.cocteles).toBe(2);
  await expect.poll(async () => (await juego(page)).clientes[0]?.fase).toBe('comiendo');
  expect(errores).toEqual([]);
});

test('bar de noche: el reloj cambia de fase y la barra se compra en Local', async ({ page }) => {
  await page.goto('/?pruebas');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('noche'));
  await expect(page.locator('#hud-fase')).toContainText('Bar de noche');
  const j = await juego(page);
  expect(j.jornada).toBe('noche');
  expect(j.clientes.every((c) => c.tipo === 'bar' && c.mesa?.startsWith('barra-'))).toBe(true);

  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('local'));
  await expect(page.locator('#panel-gestion')).toContainText('Bar y coctelería');
  await expect(page.locator('[data-accion="barra"]')).toBeDisabled();
  await expect(page.locator('#panel-gestion')).toContainText('Necesitas el local mediano');
});
