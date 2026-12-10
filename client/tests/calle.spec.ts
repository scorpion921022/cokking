import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Ciudad viva: se sale del restaurante andando por la puerta a la calle (sin dejar
 * la sala), se vuelve a entrar por la misma puerta y se invita a un socio que está
 * conectado. Usa el servidor de juego de pruebas (puerto 2568).
 */
const URL = '/?servidor=http://127.0.0.1:2568';

type Juego = {
  red: { rol: string; codigo: string; socios: { nombre: string; fuera: boolean }[] } | null;
  ciudad: { objetivo: string | null; parcelas: { id: string; nombre: string; estado: string }[] } | null;
};
const juego = (p: Page) => p.evaluate(() => (window.__THREE_GAME_DIAGNOSTICS__ as unknown as { juego: Juego }).juego);

async function entrar(browser: Browser, nombre: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  await p.goto(URL);
  // Siempre en línea: no hay botones de partida local.
  await expect(p.locator('#boton-empezar')).toBeHidden();
  await p.locator('#boton-equipo').click({ timeout: 15_000 });
  await p.locator('input[name=nombre]').fill(nombre);
  await p.locator('input[name=contrasena]').fill('clave123');
  await p.locator('button[value=registro]').click();
  await expect(p.locator('form[data-form=crear]')).toBeVisible();
  return p;
}

test.describe('Salir a la calle e invitar socios', () => {
  test.skip(({ isMobile }) => isMobile, 'La prueba de dos navegadores se hace en escritorio');
  test.setTimeout(180_000);

  test('salir por la puerta, volver a entrar e invitar a quien está conectado', async ({ browser }) => {
    const sufijo = String(Date.now() % 100000);
    const local = `Patio ${sufijo}`;
    const ana = await entrar(browser, `Ana${sufijo}`);
    await ana.locator('form[data-form=crear] input').fill(local);
    await ana.locator('form[data-form=crear] button').click();
    await expect(ana.locator('#placa-equipo')).toBeVisible();

    // Andando hacia la puerta se sale a la calle, delante del propio local.
    await ana.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.aLaPuerta!());
    await ana.locator('#game-canvas').focus();
    await ana.keyboard.down('s');
    await expect(ana.locator('#hud-ciudad')).toBeVisible({ timeout: 10_000 });
    await ana.keyboard.up('s');
    const id = (await juego(ana)).ciudad!.parcelas.find((p) => p.nombre === local)!.id;
    await expect.poll(async () => (await juego(ana)).ciudad?.objetivo, { timeout: 10_000 }).toBe(id);
    // La sala sigue viva: el local se ve en la calle y su estado sale arriba.
    expect((await juego(ana)).red?.rol).toBe('socio');
    await expect(ana.locator('#ciudad-local')).toContainText(local);
    await expect.poll(async () => (await juego(ana)).ciudad?.parcelas.find((p) => p.id === id)?.estado, { timeout: 10_000 }).not.toBe('cerrado');

    // Carla pasea y lo ve; Ana vuelve a entrar por su puerta con E.
    const carla = await entrar(browser, `Carla${sufijo}`);
    await carla.locator('[data-ciudad]').click();
    await expect(carla.locator('#hud-ciudad')).toBeVisible();
    await ana.keyboard.press('e');
    await expect(ana.locator('#hud-ciudad')).toBeHidden({ timeout: 10_000 });
    await expect(ana.locator('#placa-equipo')).toContainText('1 de 4 dentro');

    // Invita a Carla, que está conectada; Carla acepta y entra a cocinar.
    await ana.locator('#boton-invitar').click();
    await ana.locator(`[data-invitar-a="Carla${sufijo}"]`).click({ timeout: 10_000 });
    await expect(ana.locator(`[data-invitar-a="Carla${sufijo}"]`)).toHaveText('Invitado ✓');
    await ana.keyboard.press('Escape');
    await carla.locator('.invitacion [data-aceptar]').click({ timeout: 15_000 });
    await expect.poll(async () => (await juego(carla)).red?.rol, { timeout: 15_000 }).toBe('socio');
    await expect(ana.locator('#placa-equipo')).toContainText('2 de 4 dentro', { timeout: 10_000 });

    // Carla sale a la calle con el botón: Ana lo ve en su placa.
    await carla.locator('#boton-calle').click();
    await expect(carla.locator('#hud-ciudad')).toBeVisible({ timeout: 10_000 });
    await expect(ana.locator('#placa-equipo')).toContainText('1 en la calle', { timeout: 10_000 });

    await ana.context().close();
    await carla.context().close();
  });
});
