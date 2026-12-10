import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Fase 5 · Economía entre jugadores: un jugador se pone a buscar trabajo en el
 * tablón de la plaza, la dueña de un restaurante le ofrece un puesto desde la
 * pestaña Jugadores, él acepta, entra por la puerta a trabajar (sin poder tocar
 * la caja) y al despedirlo vuelve a la calle y ambos se valoran.
 */
const URL = '/?servidor=http://127.0.0.1:2568';

type Juego = {
  red: { rol: string } | null;
  trabajo: { restaurante: string; rol: string; salario: number } | null;
  ciudad: { objetivo: string | null } | null;
};
const juego = (p: Page) => p.evaluate(() => (window.__THREE_GAME_DIAGNOSTICS__ as unknown as { juego: Juego }).juego);

async function registrar(browser: Browser, nombre: string): Promise<Page> {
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

test.describe('Economía entre jugadores', () => {
  test.skip(({ isMobile }) => isMobile, 'La prueba de dos navegadores se hace en escritorio');
  test.setTimeout(240_000);

  test('buscar trabajo, recibir una oferta, trabajar sin tocar la caja y ser despedido', async ({ browser }) => {
    const sufijo = String(Date.now() % 100000);
    const local = `Fogón ${sufijo}`;
    const pepe = `Pepe${sufijo}`;
    const rosa = await registrar(browser, `Rosa${sufijo}`);
    await rosa.locator('form[data-form=crear] input').fill(local);
    await rosa.locator('form[data-form=crear] button').click();
    await expect(rosa.locator('#placa-equipo')).toBeVisible({ timeout: 15_000 });

    // Pepe sale a la ciudad y en el tablón se pone a buscar trabajo.
    const p = await registrar(browser, pepe);
    await p.locator('[data-ciudad]').click();
    await expect(p.locator('#hud-ciudad')).toBeVisible({ timeout: 15_000 });
    await p.locator('#ciudad-empleo').click();
    await expect(p.locator('#pantalla-empleo')).toBeVisible();
    await p.locator('[data-empleo=buscar]').click();
    await expect(p.locator('[data-empleo=buscar]')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
    await p.locator('#empleo-cerrar').click();

    // Rosa lo ve en la pestaña Jugadores y le ofrece un puesto por debajo del mínimo (no vale) y luego bien.
    await rosa.keyboard.press('Tab');
    await expect(rosa.locator('#panel-gestion')).toBeVisible();
    const ofrecer = rosa.locator(`[data-accion=empleo-ofrecer][data-valor="${pepe}"]`);
    await expect
      .poll(
        async () => {
          await rosa.locator('.panel-pestanas [data-valor=jugadores]').click();
          return ofrecer.count();
        },
        { timeout: 20_000, intervals: [1000, 2000, 3000] },
      )
      .toBe(1);
    const sueldo = rosa.locator(`[data-campo="a:${pepe}:salario"]`);
    await sueldo.fill('5');
    await ofrecer.click();
    await expect(rosa.locator('#avisos')).toContainText('mínimo', { timeout: 10_000 });
    await sueldo.fill('45');
    await ofrecer.click();
    await expect(rosa.locator('#panel-cuerpo')).toContainText(`Oferta enviada a ${pepe}`, { timeout: 10_000 });

    // A Pepe le llega la oferta y la acepta.
    await p.locator('.invitacion [data-aviso=aceptar-oferta]').click({ timeout: 15_000 });
    await expect.poll(async () => (await juego(p)).trabajo?.salario, { timeout: 15_000 }).toBe(45);

    // Va a su puerta desde el tablón y entra a trabajar con E.
    await p.locator('#ciudad-empleo').click();
    await p.locator('[data-empleo=ir]').click({ timeout: 10_000 });
    await expect(p.locator('#pista-ciudad')).toContainText('entrar a trabajar en', { timeout: 10_000 });
    await p.keyboard.press('KeyE');
    await expect.poll(async () => (await juego(p)).red?.rol, { timeout: 15_000 }).toBe('contratado');
    await expect(p.locator('#placa-equipo')).toContainText('Trabajas en');
    await expect(p.locator('#placa-equipo')).toContainText('45 €/día');
    // No toca la caja.
    await p.keyboard.press('Tab');
    await expect(p.locator('#panel-gestion')).toBeHidden();

    // Rosa lo ve dentro y lo despide.
    await expect
      .poll(
        async () => {
          await rosa.locator('.panel-pestanas [data-valor=jugadores]').click();
          return rosa.locator('#panel-cuerpo').textContent();
        },
        { timeout: 20_000, intervals: [1000, 2000, 3000] },
      )
      .toContain('Dentro ahora');
    const despedir = rosa.locator(`[data-accion=empleo-despedir][data-valor="${pepe}"]`);
    await despedir.click();
    await rosa.locator(`[data-accion=empleo-despedir][data-valor="${pepe}"]`).click();

    // Pepe vuelve a la calle y ambos se valoran.
    await expect(p.locator('#hud-ciudad')).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await juego(p)).trabajo, { timeout: 15_000 }).toBeNull();
    await p.locator('.invitacion [data-aviso=valorar][data-estrellas="4"]').click({ timeout: 15_000 });
    await rosa.locator('.invitacion [data-aviso=valorar][data-estrellas="5"]').click({ timeout: 15_000 });
  });
});
