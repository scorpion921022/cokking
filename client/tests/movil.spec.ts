import { expect, test, type Page } from '@playwright/test';

// Recorrido táctil en el móvil: los mismos pasos que un jugador con el dedo
// (botones Coger y Usar, selector de ingredientes, panel de gestión y modo edición).

test.skip(({ isMobile }) => !isMobile, 'Solo en el proyecto móvil');
test.setTimeout(90_000);

async function juego(page: Page) {
  return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.juego!);
}

async function frente(page: Page, id: string) {
  await page.evaluate((id) => window.__THREE_GAME_TEST_HOOKS__!.teleportFrente!(id), id);
  await expect.poll(async () => (await juego(page)).objetivo).toBe(id);
}

test('móvil: gestión con el dedo, coger del selector y cortar con Usar', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(err.message));
  await page.goto('/?pruebas');
  await page.locator('#boton-empezar').tap();
  await expect.poll(async () => (await juego(page)).jornada).toBe('preparacion');
  await expect(page.locator('#touch-controls')).toBeVisible();

  // Panel de gestión desde su botón: comprar la licencia de refrescos.
  await page.locator('#boton-gestion').tap();
  await expect(page.locator('#panel-gestion')).toBeVisible();
  await page.locator('.panel-pestanas [data-valor="licencias"]').tap();
  await page.locator('[data-accion="licencia"][data-valor="refrescos"]').tap();
  await expect.poll(async () => (await juego(page)).licencias).toContain('refrescos');
  await page.locator('.panel-cerrar').tap();
  await expect(page.locator('#panel-gestion')).toBeHidden();

  // Elegir lechuga en el selector y cogerla con el botón Coger.
  await frente(page, 'nevera-verduras');
  await page.locator('#selector [data-indice="1"]').tap();
  await expect.poll(async () => (await juego(page)).enMano).toBe('Lechuga entera');

  // Dejarla en la tabla y cortarla manteniendo Usar.
  await frente(page, 'tabla-1');
  await page.locator('#boton-coger').tap();
  await expect.poll(async () => (await juego(page)).estaciones['tabla-1']).toBe('Lechuga entera');
  const usar = page.locator('#boton-usar');
  await usar.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'touch', isPrimary: true });
  await expect.poll(async () => (await juego(page)).estaciones['tabla-1'], { timeout: 20_000 }).toBe('Lechuga cortada');
  await usar.dispatchEvent('pointerup', { pointerId: 7, pointerType: 'touch', isPrimary: true });
  expect(errores).toEqual([]);
});

test('móvil: modo edición del local con el dedo', async ({ page }) => {
  await page.goto('/?pruebas');
  await page.locator('#boton-empezar').tap();
  await page.locator('#boton-gestion').tap();
  await page.locator('.panel-pestanas [data-valor="local"]').tap();
  await page.locator('[data-accion="editar"]').tap();
  await expect(page.locator('#edicion')).toBeVisible();
  await expect(page.locator('#touch-controls')).toBeHidden();
  await expect.poll(async () => (await juego(page)).editando).toBe(true);

  // Arrastrar la mesa 1 con un puntero táctil.
  await page.waitForTimeout(800);
  const de = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.pantalla!(-4.5, 2.5));
  const a = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.pantalla!(-5.25, 2.25));
  const canvas = page.locator('#game-canvas');
  const toque = { pointerId: 3, pointerType: 'touch', isPrimary: true };
  await canvas.dispatchEvent('pointerdown', { ...toque, clientX: de.x, clientY: de.y });
  await canvas.dispatchEvent('pointermove', { ...toque, clientX: a.x, clientY: a.y });
  await canvas.dispatchEvent('pointerup', { ...toque, clientX: a.x, clientY: a.y });
  await expect
    .poll(async () => (await juego(page)).piezas.find((p) => p.id === 'mesa-1'))
    .toMatchObject({ x: -5.25, z: 2.25 });

  await page.locator('#edicion-listo').tap();
  await expect(page.locator('#edicion')).toBeHidden();
  await expect(page.locator('#touch-controls')).toBeVisible();
});

test('móvil en línea: a la calle con su botón y de vuelta con Entrar', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(err.message));
  const sufijo = String(Date.now() % 100000);
  await page.goto('/?servidor=http://127.0.0.1:2568');
  await page.locator('#boton-equipo').tap({ timeout: 15_000 });
  await page.locator('input[name=nombre]').fill(`Movil${sufijo}`);
  await page.locator('input[name=contrasena]').fill('clave123');
  await page.locator('button[value=registro]').tap();
  await page.locator('form[data-form=crear] input').fill(`Bar ${sufijo}`);
  await page.locator('form[data-form=crear] button').tap();
  await expect(page.locator('#placa-equipo')).toBeVisible({ timeout: 15_000 });

  // A la calle: aparece delante de su puerta, con el estado del local y el botón Entrar.
  await page.locator('#boton-calle').tap();
  await expect(page.locator('#hud-ciudad')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#ciudad-local')).toContainText(`Bar ${sufijo}`, { timeout: 10_000 });
  await expect(page.locator('#boton-coger')).toHaveText('Entrar', { timeout: 10_000 });
  // El chat no tapa la fila del local.
  const local = (await page.locator('#ciudad-local').boundingBox())!;
  const chat = (await page.locator('#chat-form').boundingBox())!;
  expect(chat.y).toBeGreaterThanOrEqual(local.y + local.height - 1);

  await page.locator('#boton-coger').tap();
  await expect(page.locator('#hud-ciudad')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('#boton-coger')).toHaveText('Coger');
  expect(errores).toEqual([]);
});
