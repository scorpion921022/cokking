import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Fase 3: dos socios en el mismo restaurante, cada uno en su navegador.
 * Usa el servidor de juego de pruebas (puerto 2568, ver playwright.config.ts).
 */
const URL = '/?servidor=http://127.0.0.1:2568';

type Diag = {
  juego: {
    enMano: string | null;
    dinero: number;
    objetivo: string | null;
    jornada: string;
    red: { codigo: string; caido: boolean; socios: { nombre: string; mano: string | null; conectado: boolean }[] } | null;
  };
};

const diag = (p: Page) => p.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__ as unknown as Diag);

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

test.describe('Jugar en equipo', () => {
  test.skip(({ isMobile }) => isMobile, 'La prueba de dos navegadores se hace en escritorio');
  test.setTimeout(180_000);

  test('dos socios comparten cocina, caja y día', async ({ browser }) => {
    const sufijo = String(Date.now() % 100000);
    const ana = await entrar(browser, `Ana${sufijo}`);
    await ana.locator('form[data-form=crear] input').fill('La Esquina');
    await ana.locator('form[data-form=crear] button').click();
    await expect(ana.locator('#placa-equipo')).toBeVisible();
    // El diagnóstico se publica en el siguiente fotograma: se espera a que traiga el código.
    await expect.poll(async () => (await diag(ana)).juego.red?.codigo ?? null).not.toBeNull();
    const codigo = (await diag(ana)).juego.red!.codigo;
    expect(codigo).toMatch(/^[A-Z0-9]{6}$/);

    // Beto entra con el código (en minúsculas también vale).
    const beto = await entrar(browser, `Beto${sufijo}`);
    await beto.locator('form[data-form=unirse] input').fill(codigo.toLowerCase());
    await beto.locator('form[data-form=unirse] button').click();
    await expect(beto.locator('#placa-equipo')).toContainText('2 de 4', { timeout: 15_000 });
    await expect(ana.locator('#placa-equipo')).toContainText('2 de 4');
    await expect(beto.locator('.burbuja.socio')).toContainText(`Ana${sufijo}`);

    // Ana coge algo de la nevera y Beto lo ve en sus manos.
    await ana.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.teleportFrente!('nevera-verduras'));
    await expect.poll(async () => (await diag(ana)).juego.objetivo).toBe('nevera-verduras');
    await ana.locator('#game-canvas').focus();
    await ana.keyboard.press('e');
    await expect.poll(async () => (await diag(ana)).juego.enMano, { timeout: 10_000 }).not.toBeNull();
    const mano = (await diag(ana)).juego.enMano;
    await expect.poll(async () => (await diag(beto)).juego.red!.socios[0]?.mano, { timeout: 10_000 }).toBe(mano);

    // Beto compra en el mercado: la caja es una sola para los dos.
    const caja = (await diag(ana)).juego.dinero;
    await beto.locator('#game-canvas').focus();
    await beto.keyboard.press('Tab');
    await expect(beto.locator('#panel-gestion')).toBeVisible();
    await beto.locator('#panel-gestion [data-accion="comprar"]:not([disabled])').first().click();
    await expect.poll(async () => (await diag(ana)).juego.dinero, { timeout: 10_000 }).toBeLessThan(caja);
    const cajaAna = (await diag(ana)).juego.dinero;
    await expect.poll(async () => (await diag(beto)).juego.dinero, { timeout: 5_000 }).toBe(cajaAna);
    await beto.keyboard.press('Escape');

    // Cualquiera abre el restaurante y los dos lo ven.
    await beto.locator('#boton-abrir').click();
    await expect.poll(async () => (await diag(ana)).juego.jornada, { timeout: 10_000 }).toBe('servicio');

    // Beto sale; Ana se queda sola.
    await beto.locator('#boton-salir-equipo').click();
    await expect(beto.locator('form[data-form=crear]')).toBeVisible();
    await expect(ana.locator('#placa-equipo')).toContainText('1 de 4');
  });
});
