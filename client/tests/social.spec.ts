import { expect, test } from '@playwright/test';

/**
 * Fase 7 · Logros, rankings semanales y bandeja de avisos (GDD 14), en línea.
 */
const URL = '/?servidor=http://127.0.0.1:2568';

test.describe('Logros, rankings y avisos', () => {
  test.skip(({ isMobile }) => isMobile, 'En escritorio');
  test.setTimeout(120_000);

  test('la campana guarda los avisos importantes y el panel muestra logros y rankings', async ({ page }) => {
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    const sufijo = String(Date.now() % 100000);
    await page.goto(URL);
    await page.locator('#boton-equipo').click({ timeout: 15_000 });
    await page.locator('input[name=nombre]').fill(`Lola${sufijo}`);
    await page.locator('input[name=contrasena]').fill('clave123');
    await page.locator('button[value=registro]').click();
    await page.locator('form[data-form=crear] input').fill(`Casa Lola ${sufijo}`);
    await page.locator('form[data-form=crear] button').click();
    await expect(page.locator('#placa-equipo')).toBeVisible({ timeout: 15_000 });

    // Un aviso de juego normal no se guarda; un urgente y lo que llega del servidor (un logro) sí.
    const campana = page.locator('#placa-equipo [data-social=avisos]');
    await page.evaluate(() => {
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      h.avisar!('Pedido tomado', 'info');
      h.avisar!('¡Fuego en la cocina!', 'urgente');
      h.avisar!('¡Barra instalada!', 'logro');
      h.avisar!('🍽️ Logro: Primer servicio', 'logro', true);
    });
    await expect(campana.locator('.globo')).toHaveText('2');
    await expect(page).toHaveTitle('(2) Fogones Online');

    await campana.click();
    await expect(page.locator('#pantalla-social')).toBeVisible();
    await expect(page.locator('#social-titulo')).toHaveText('Avisos');
    await expect(page.locator('.aviso-guardado')).toHaveCount(2);
    await expect(page.locator('.aviso-guardado.aviso-urgente')).toContainText('Fuego');
    await expect(campana.locator('.globo')).toBeHidden();
    await expect(page).toHaveTitle('Fogones Online');

    // Logros: los diez del GDD, sin conseguir todavía, con su recompensa.
    await page.locator('#pantalla-social [data-pestana=logros]').click();
    await expect(page.locator('.logro')).toHaveCount(10);
    await expect(page.locator('.logro.hecho')).toHaveCount(0);
    await expect(page.locator('[data-logro=coctelero]')).toContainText('0 / 100');
    await expect(page.locator('.social-nota')).toContainText('0 de 10');

    // Rankings de la semana (aún sin días cerrados).
    await page.locator('#pantalla-social [data-pestana=rankings]').click();
    await expect(page.locator('.ranking')).toHaveCount(3);
    await expect(page.locator('.social-nota')).toContainText('se reinicia cada lunes');

    // Ajustes: los volúmenes se guardan en el navegador (la música ya suena: se pulsaron teclas).
    await page.locator('#pantalla-social [data-pestana=ajustes]').click();
    await page.locator('[data-ajuste=musica]').fill('0');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('fogones-sonido') ?? '{}').musica)).toBe(0);
    await page.locator('[data-ajuste=efectos]').fill('40');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('fogones-sonido') ?? '{}').efectos)).toBe(0.4);
    // En http://127.0.0.1 (contexto seguro) la casilla de notificaciones del navegador está disponible.
    await expect(page.locator('[data-ajuste=navegador]')).toBeEnabled();

    // Mientras está abierto el chef no se mueve; con Esc se cierra.
    await page.keyboard.press('Escape');
    await expect(page.locator('#pantalla-social')).toBeHidden();

    // También desde la calle.
    await page.locator('#boton-calle').click();
    await expect(page.locator('#hud-ciudad')).toBeVisible({ timeout: 15_000 });
    await page.locator('#hud-ciudad [data-social=logros]').click();
    await expect(page.locator('#social-titulo')).toHaveText('Logros');
    expect(errores).toEqual([]);
  });
});
