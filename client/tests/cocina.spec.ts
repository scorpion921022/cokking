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

test('preparación: comprar en el mercado y cambiar el menú con Tab, y abrir', async ({ page }) => {
  await page.goto('/');
  await page.locator('#boton-empezar').click();
  await expect.poll(async () => (await juego(page)).jornada).toBe('preparacion');
  await expect(page.locator('#hud-fase')).toHaveText('Día 1 · Preparación');

  await page.keyboard.press('Tab');
  await expect(page.locator('#panel-gestion')).toBeVisible();
  const antes = await juego(page);
  await page.locator('[data-accion="comprar"][data-valor="papa"]').click();
  await expect.poll(async () => (await juego(page)).stock.papa).toBe(5);
  expect((await juego(page)).dinero).toBeLessThan(antes.dinero);

  // El reloj de preparación se para mientras se gestiona.
  const reloj = await page.locator('#hud-reloj').textContent();
  await page.waitForTimeout(1500);
  await expect(page.locator('#hud-reloj')).toHaveText(reloj!);

  await page.locator('.panel-pestanas [data-valor="menu"]').click();
  // Sin licencia, la comida rápida no aparece en el menú.
  await expect(page.locator('[data-accion="menu"][data-valor="papasFritas"]')).toHaveCount(0);
  await expect(page.locator('.panel-nota')).toContainText('Papas fritas');
  await page.locator('[data-accion="subir"][data-valor="ensalada"]').click();
  const menu = (await juego(page)).menu;
  expect(menu.find((m) => m.recetaId === 'ensalada')!.precio).toBe(9);

  await page.keyboard.press('Tab');
  await expect(page.locator('#panel-gestion')).toBeHidden();
  await page.locator('#boton-abrir').click();
  await expect.poll(async () => (await juego(page)).jornada).toBe('servicio');
  await expect(page.locator('#boton-abrir')).toBeHidden();

  // Abierto, el menú ya no se puede tocar y comprar cuesta más.
  await page.keyboard.press('Tab');
  await page.locator('.panel-pestanas [data-valor="mercado"]').click();
  await expect(page.locator('.panel-aviso')).toContainText('urgente');
  await page.locator('.panel-pestanas [data-valor="menu"]').click();
  await expect(page.locator('[data-accion="menu"][data-valor="sandwich"]')).toBeDisabled();
  await page.locator('.panel-pestanas [data-valor="licencias"]').click();
  await expect(page.locator('[data-accion="licencia"][data-valor="refrescos"]')).toBeDisabled();
});

test('fase 2: licencia de bebidas, máquina de bebidas y un camarero contratado que atiende solo', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(err.message));
  await page.goto('/?pruebas');
  await page.locator('#boton-empezar').click();
  await expect.poll(async () => (await juego(page)).jornada).toBe('preparacion');

  // Licencia de refrescos y refresco al menú.
  await page.keyboard.press('Tab');
  await page.locator('.panel-pestanas [data-valor="licencias"]').click();
  const antes = (await juego(page)).dinero;
  await page.locator('[data-accion="licencia"][data-valor="refrescos"]').click();
  await expect.poll(async () => (await juego(page)).licencias).toContain('refrescos');
  expect((await juego(page)).dinero).toBe(antes - 30);
  await page.locator('.panel-pestanas [data-valor="menu"]').click();
  await page.locator('[data-accion="menu"][data-valor="refresco"]').click();
  expect((await juego(page)).menu.map((m) => m.recetaId)).toContain('refresco');

  // Contratar un camarero: aparece en la sala.
  await page.locator('.panel-pestanas [data-valor="personal"]').click();
  await page.locator('.lista-gestion li', { hasText: 'Camarero' }).locator('[data-accion="contratar"]').first().click();
  await expect.poll(async () => (await juego(page)).personal.length).toBe(1);
  expect((await juego(page)).personal[0].rol).toBe('camarero');
  await page.keyboard.press('Tab');
  await expect(page.locator('#panel-gestion')).toBeHidden();
  await expect(page.locator('.burbuja.empleado')).toBeVisible();

  // El chef saca un refresco de la máquina (tecla 1) y lo devuelve.
  await frente(page, 'bebidas');
  await expect(page.locator('#selector')).toContainText('Refresco');
  await page.keyboard.press('Digit1');
  await expect.poll(async () => (await juego(page)).enMano).toBe('Refresco');
  await e(page);
  await expect.poll(async () => (await juego(page)).enMano).toBeNull();

  // Abrir: un cliente pide un refresco y el camarero lo atiende de principio a fin.
  await page.locator('#boton-abrir').click();
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.pararLlegadas!());
  const caja = (await juego(page)).dinero;
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.crearCliente!('refresco'));
  await expect
    .poll(async () => {
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.avanzar!(2));
      return (await juego(page)).stats.atendidos;
    }, { timeout: 30_000 })
    .toBe(1);
  expect((await juego(page)).dinero).toBeGreaterThan(caja);
  expect(errores).toEqual([]);
});

test('servir una ensalada completa con teclado: pedido, dispensador, corte, emplatado, cobro y fregado', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errores.push(m.text()));

  await page.goto('/');
  await page.locator('#boton-empezar').click();
  await page.locator('#boton-abrir').click();
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.pararLlegadas!());
  const cajaInicial = (await juego(page)).dinero;
  const { mesaId } = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.crearCliente!('ensalada'));
  expect(mesaId).toBeTruthy();
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.avanzar!(8));
  await expect.poll(async () => (await juego(page)).clientes[0]?.fase).toBe('pidiendo');

  // Tomar el pedido.
  await frente(page, mesaId!);
  await e(page);
  await expect.poll(async () => (await juego(page)).clientes[0]?.fase).toBe('esperandoComida');
  await expect(page.locator('.ticket')).toContainText('Ensalada');

  // Lechuga (tecla 2) y tomate (tecla 1) de la nevera de verduras a las tablas.
  for (const [tecla, tabla, nombre] of [
    ['Digit2', 'tabla-1', 'Lechuga cortada'],
    ['Digit1', 'tabla-2', 'Tomate cortado'],
  ]) {
    await frente(page, 'nevera-verduras');
    await expect(page.locator('#selector')).toBeVisible();
    await page.keyboard.press(tecla);
    await page.waitForTimeout(80);
    await frente(page, tabla);
    await e(page);
    await mantenerEspacioHasta(page, async () => (await juego(page)).estaciones[tabla] === nombre);
  }
  expect((await juego(page)).stock.lechuga).toBe(9);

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
  await expect.poll(async () => (await juego(page)).dinero).toBeGreaterThanOrEqual(cajaInicial + 8);
  expect((await juego(page)).resenas).toEqual([5]);

  // Recoger el plato sucio y fregarlo.
  await e(page);
  expect((await juego(page)).enMano).toBe('Plato sucio');
  await frente(page, 'fregadero');
  await e(page);
  expect((await juego(page)).enMano).toBeNull();
  await mantenerEspacioHasta(page, async () => (await page.locator('.contador').filter({ hasText: 'limpio' }).textContent()) === '3 limpios');

  expect(errores).toEqual([]);
});

test('al cerrar se ve el balance del día y se pasa al siguiente', async ({ page }) => {
  await page.goto('/?pruebas');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('complete'));
  await expect(page.locator('#pantalla-resumen')).toBeVisible();
  await expect(page.locator('.cuentas')).toContainText('Luz y gas');
  await page.locator('#boton-siguiente').waitFor();
  await page.locator('#boton-siguiente').click();
  await expect(page.locator('#pantalla-resumen')).toBeHidden();
  await expect.poll(async () => (await juego(page)).dia).toBe(2);
  await expect(page.locator('#hud-fase')).toHaveText('Día 2 · Preparación');
});

test('la partida se guarda al cerrar el día y se puede continuar', async ({ page }) => {
  await page.goto('/');
  await page.locator('#boton-empezar').click();
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.terminarDia!());
  await expect(page.locator('#pantalla-resumen')).toBeVisible();
  const caja = (await juego(page)).dinero;

  await page.reload();
  await expect(page.locator('#boton-continuar')).toHaveText('Continuar · Día 2');
  await page.locator('#boton-continuar').click();
  await expect.poll(async () => (await juego(page)).dia).toBe(2);
  expect((await juego(page)).dinero).toBe(caja);
});

test('modo edición: arrastrar una mesa con el ratón, con aviso si no cabe', async ({ page }) => {
  await page.goto('/?pruebas');
  await page.locator('#boton-empezar').click();
  await page.keyboard.press('Tab');
  await page.locator('.panel-pestanas [data-valor="local"]').click();
  await page.locator('[data-accion="editar"]').click();
  await expect(page.locator('#edicion')).toBeVisible();
  await page.waitForTimeout(800);
  const reloj = await page.locator('#hud-reloj').textContent();

  const pantalla = (x: number, z: number) => page.evaluate(([x, z]) => window.__THREE_GAME_TEST_HOOKS__!.pantalla!(x, z), [x, z]);
  const arrastrar = async (de: [number, number], a: [number, number]) => {
    const p = await pantalla(...de);
    const q = await pantalla(...a);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(q.x, q.y, { steps: 8 });
    await page.mouse.up();
  };
  const mesa = async (id: string) => (await juego(page)).piezas.find((p) => p.id === id);

  // Pegada a otra mesa no cabe: vuelve a su sitio y dice por qué.
  await arrastrar([-4.5, 2.5], [-2.75, 2.5]);
  await expect(page.locator('#edicion-texto')).toHaveText('Demasiado cerca de otra mesa');
  expect(await mesa('mesa-1')).toMatchObject({ x: -4.5, z: 2.5 });

  await arrastrar([-4.5, 2.5], [-5.25, 2.25]);
  await expect.poll(() => mesa('mesa-1')).toMatchObject({ x: -5.25, z: 2.25 });

  // Esc termina; el reloj de preparación no ha corrido mientras se editaba.
  await page.keyboard.press('Escape');
  await expect(page.locator('#edicion')).toBeHidden();
  await expect(page.locator('#hud-reloj')).toHaveText(reloj!);
});
