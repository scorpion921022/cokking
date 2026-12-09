import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Fase 4: ciudad compartida. Ana abre su restaurante; Carla pasea por la ciudad,
 * entra a comer como cliente, vuelve a la calle y hace un turno en el Gran Hotel.
 * Usa el servidor de juego de pruebas (puerto 2568, ver playwright.config.ts).
 */
const URL = '/?servidor=http://127.0.0.1:2568';

type Juego = {
  red: { codigo: string; rol: string; visita: { fase: string } | null } | null;
  ciudad: { parcelas: { id: string; nombre: string; estado: string }[]; objetivo: string | null } | null;
  clientes: { jugador?: string }[];
  menu: { recetaId: string }[];
};
const juego = (p: Page) => p.evaluate(() => (window.__THREE_GAME_DIAGNOSTICS__ as unknown as { juego: Juego }).juego);

async function entrar(browser: Browser, nombre: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  await p.goto(URL);
  await p.locator('#boton-equipo').click({ timeout: 15_000 });
  await p.locator('input[name=nombre]').fill(nombre);
  await p.locator('input[name=contrasena]').fill('clave123');
  await p.locator('button[value=registro]').click();
  await expect(p.locator('form[data-form=crear]')).toBeVisible();
  return p;
}

test.describe('Ciudad compartida', () => {
  test.skip(({ isMobile }) => isMobile, 'La prueba de dos navegadores se hace en escritorio');
  test.setTimeout(180_000);

  test('pasear, comer como cliente y trabajar un turno', async ({ browser }) => {
    const sufijo = String(Date.now() % 100000);
    const nombreLocal = `Casa ${sufijo}`;
    const ana = await entrar(browser, `Ana${sufijo}`);
    await ana.locator('form[data-form=crear] input').fill(nombreLocal);
    await ana.locator('form[data-form=crear] button').click();
    await expect(ana.locator('#placa-equipo')).toBeVisible();
    await ana.locator('#boton-abrir').click();

    // Carla sale a la ciudad y ve el restaurante de Ana abierto.
    const carla = await entrar(browser, `Carla${sufijo}`);
    await carla.locator('[data-ciudad]').click();
    await expect(carla.locator('#hud-ciudad')).toBeVisible();
    await expect(carla.locator('#ciudad-cartera')).toContainText('40');
    await expect
      .poll(async () => (await juego(carla)).ciudad?.parcelas.find((p) => p.nombre === nombreLocal)?.estado, { timeout: 15_000 })
      .toBe('abierto');
    const id = (await juego(carla)).ciudad!.parcelas.find((p) => p.nombre === nombreLocal)!.id;

    // Chat de la plaza.
    await carla.locator('#chat-texto').fill('¡Hola, plaza!');
    await carla.locator('#chat-texto').press('Enter');
    await expect(carla.locator('#chat-lista')).toContainText('¡Hola, plaza!');

    // Va a la puerta y mira la ficha.
    await carla.evaluate((id) => window.__THREE_GAME_TEST_HOOKS__!.ciudadIr!(id), id);
    await expect.poll(async () => (await juego(carla)).ciudad?.objetivo).toBe(id);
    await carla.locator('#game-canvas').focus();
    await carla.keyboard.press('e');
    await expect(carla.locator('#pantalla-ficha')).toBeVisible();
    await expect(carla.locator('#ficha-titulo')).toHaveText(nombreLocal);

    // Entra a comer: Ana la ve como clienta jugadora.
    await carla.locator('.carta button[type=submit]').click();
    await expect.poll(async () => (await juego(carla)).red?.rol, { timeout: 15_000 }).toBe('cliente');
    await expect(carla.locator('#visita')).toBeVisible();
    await expect
      .poll(async () => (await juego(ana)).clientes.some((c) => c.jugador === `Carla${sufijo}`), { timeout: 15_000 })
      .toBe(true);

    // Se va sin comer y vuelve a la calle, junto a la puerta.
    await carla.locator('#visita-salir').click();
    await expect(carla.locator('#hud-ciudad')).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await juego(carla)).ciudad?.objetivo, { timeout: 10_000 }).toBe(id);

    // Turno en el Gran Hotel.
    await carla.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.ciudadIr!('trabajo:granHotel'));
    await expect.poll(async () => (await juego(carla)).ciudad?.objetivo).toBe('trabajo:granHotel');
    await carla.locator('#game-canvas').focus();
    await carla.keyboard.press('e');
    await carla.locator('[data-ficha=trabajar]').click();
    await expect.poll(async () => (await juego(carla)).red?.rol, { timeout: 15_000 }).toBe('empleado');
    expect((await juego(carla)).menu.map((m) => m.recetaId)).toContain('espaguetis');
    await carla.keyboard.press('Tab');
    await expect(carla.locator('#panel-gestion')).toBeHidden();

    await ana.context().close();
    await carla.context().close();
  });
});
