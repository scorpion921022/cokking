import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, type Room } from '@colyseus/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearServidor } from '../src/servidor';
import type { Almacen } from '../src/Almacen';
import { CIUDAD, cargarPartida } from '../src/juego';

const PUERTO = 25670;
const URL = `http://127.0.0.1:${PUERTO}`;
let dir: string;
let cerrar: () => Promise<void>;
let almacen: Almacen;

async function get(ruta: string, token: string) {
  const r = await fetch(URL + ruta, { headers: { Authorization: `Bearer ${token}` } });
  return (await r.json()) as Record<string, unknown>;
}

async function post(ruta: string, cuerpo: unknown, token?: string, red?: string) {
  const r = await fetch(URL + ruta, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(red ? { 'X-Forwarded-For': red } : {}) },
    body: JSON.stringify(cuerpo),
  });
  return { status: r.status, datos: (await r.json()) as Record<string, unknown> };
}

/** Espera a que llegue un mensaje que cumpla la condición. */
function esperar<T>(sala: Room, tipo: string, cumple: (m: T) => boolean = () => true, ms = 5000): Promise<T> {
  return new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error(`Sin mensaje ${tipo}`)), ms);
    const quitar = sala.onMessage(tipo, (m: T) => {
      if (!cumple(m)) return;
      clearTimeout(t);
      quitar();
      ok(m);
    });
  });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'fogones-'));
  const creado = await crearServidor({ port: PUERTO, host: '127.0.0.1', dataDir: dir, clientDir: join(dir, 'sin-cliente'), confiarProxy: true, admins: ['Moderadora'] });
  almacen = creado.almacen;
  cerrar = () => creado.server.gracefullyShutdown(false);
});

afterAll(async () => {
  await cerrar();
  rmSync(dir, { recursive: true, force: true });
});

describe('Servidor – cuentas y restaurantes', () => {
  it('registro, entrada y errores claros', async () => {
    expect((await post('/api/registro', { nombre: 'Lu', contrasena: '1234' })).datos.error).toMatch(/3 a 16/);
    const a = await post('/api/registro', { nombre: 'Lucía', contrasena: 'secreta' });
    expect(a.status).toBe(200);
    expect((await post('/api/registro', { nombre: 'lucía', contrasena: 'otra1' })).datos.error).toBe('Ese nombre ya está cogido');
    expect((await post('/api/entrar', { nombre: 'LUCÍA', contrasena: 'mal' })).status).toBe(400);
    expect((await post('/api/entrar', { nombre: 'lucía', contrasena: 'secreta' })).datos.nombre).toBe('Lucía');
    expect((await fetch(`${URL}/api/yo`)).status).toBe(401);
  });

  it('dos socios en la misma sala: invitación, cocina compartida y reconexión', async () => {
    const ana = (await post('/api/registro', { nombre: 'Ana', contrasena: '1234' })).datos.token as string;
    const beto = (await post('/api/registro', { nombre: 'Beto', contrasena: '1234' })).datos.token as string;
    const { datos: r } = await post('/api/restaurantes', { nombre: 'La Esquina' }, ana);
    expect(r.codigo).toMatch(/^[A-Z2-9]{6}$/);
    // Sin ser socio no se entra.
    const cliente = new Client(URL);
    await expect(cliente.joinOrCreate('restaurante', { restauranteId: r.id, token: beto })).rejects.toThrow();
    expect((await post('/api/unirse', { codigo: String(r.codigo).toLowerCase() }, beto)).datos.id).toBe(r.id);

    const salaA = await new Client(URL).joinOrCreate('restaurante', { restauranteId: r.id, token: ana });
    const bienvenidaA = esperar<{ yo: string }>(salaA, 'bienvenida');
    const salaB = await new Client(URL).joinOrCreate('restaurante', { restauranteId: r.id, token: beto });
    expect(salaB.roomId).toBe(salaA.roomId);
    const yoA = (await bienvenidaA).yo;

    // Ana coge un plato: Beto lo ve en sus manos en la instantánea.
    salaA.send('i', { t: 'mover', x: 6, z: -3.05, rumbo: 0, andando: false });
    salaA.send('i', { t: 'interactuar', id: 'platos' });
    await esperar<{ jugadores?: { id: string; mano: unknown }[] }>(salaB, 's', (s) =>
      !!s.jugadores?.some((j) => j.id === yoA && (j.mano as { clase?: string } | null)?.clase === 'plato'),
    );

    // La gestión responde a quien la pide; el dinero es común.
    const respuesta = esperar<{ ok: boolean }>(salaB, 'gestion');
    salaB.send('i', { t: 'gestion', accion: 'licencia', valor: 'refrescos' });
    expect(await respuesta).toMatchObject({ ok: true, mensaje: 'Licencia comprada' });
    const yo = await fetch(`${URL}/api/yo`, { headers: { Authorization: `Bearer ${ana}` } }).then((x) => x.json());
    expect(yo.restaurantes[0]).toMatchObject({ nombre: 'La Esquina', socios: ['Ana', 'Beto'], conectados: 2 });

    await salaA.leave();
    await salaB.leave();
  });
});

describe('Servidor – ciudad compartida (fase 4)', () => {
  it('pasear por la ciudad: se ven las parcelas, a los demás y el chat', async () => {
    const dani = (await post('/api/registro', { nombre: 'Dani', contrasena: '1234' })).datos.token as string;
    const eva = (await post('/api/registro', { nombre: 'Eva', contrasena: '1234' })).datos.token as string;
    await post('/api/restaurantes', { nombre: 'Casa Dani' }, dani);
    expect((await get('/api/yo', dani)).cartera).toBe(CIUDAD.carteraInicial);

    const cd = await new Client(URL).joinOrCreate('ciudad', { token: dani });
    const bd = await esperar<{ parcelas: { nombre: string; estado: string; parcela: number }[] }>(cd, 'bienvenida');
    const casa = bd.parcelas.find((p) => p.nombre === 'Casa Dani')!;
    expect(casa.estado).toBe('cerrado');
    const ce = await new Client(URL).joinOrCreate('ciudad', { token: eva });
    expect(ce.roomId).toBe(cd.roomId);
    // Eva ve moverse a Dani.
    cd.send('mover', { x: 3, z: 1, rumbo: 1, andando: true });
    await esperar<{ nombre: string; x: number }[]>(ce, 'j', (js) => js.some((j) => j.nombre === 'Dani' && j.x === 3));
    // Chat de la plaza, recortado y con límite.
    const llega = esperar<{ nombre: string; texto: string }>(ce, 'chat');
    cd.send('chat', { texto: '  ¡Hola   vecinos!  ' });
    expect(await llega).toMatchObject({ nombre: 'Dani', texto: '¡Hola vecinos!' });
    await cd.leave();
    await ce.leave();
  });

  it('comer en el restaurante de otro: hace falta servicio, carta y cartera', async () => {
    const fran = (await post('/api/registro', { nombre: 'Fran', contrasena: '1234' })).datos.token as string;
    const gala = (await post('/api/registro', { nombre: 'Gala', contrasena: '1234' })).datos.token as string;
    const { datos: r } = await post('/api/restaurantes', { nombre: 'Lo de Fran' }, fran);
    // Cerrado: no hay sala a la que ir a comer.
    await expect(new Client(URL).join('restaurante', { restauranteId: r.id, token: gala, rol: 'cliente', pedido: ['ensalada'] })).rejects.toThrow();

    const sf = await new Client(URL).joinOrCreate('restaurante', { restauranteId: r.id, token: fran });
    await expect(new Client(URL).join('restaurante', { restauranteId: r.id, token: gala, rol: 'cliente', pedido: ['ensalada'] })).rejects.toThrow(/no está sirviendo/);
    sf.send('i', { t: 'abrir' });
    await new Promise((ok) => setTimeout(ok, 200));
    const ficha = await get(`/api/restaurantes/${r.id}/ficha`, gala);
    expect(ficha).toMatchObject({ nombre: 'Lo de Fran', estado: 'abierto' });
    expect((ficha.carta as { id: string }[]).map((x) => x.id)).toContain('ensalada');
    await expect(new Client(URL).join('restaurante', { restauranteId: r.id, token: gala, rol: 'cliente', pedido: ['vino'] })).rejects.toThrow(/carta/);

    const sg = await new Client(URL).join('restaurante', { restauranteId: r.id, token: gala, rol: 'cliente', pedido: ['ensalada'] });
    const bg = await esperar<{ rol: string; perfil: { cartera: number } }>(sg, 'bienvenida');
    expect(bg.rol).toBe('cliente');
    // Fran ve a Gala entre sus clientes, marcada como jugadora.
    await esperar<{ clientes?: { jugador?: string }[] }>(sf, 's', (s) => !!s.clientes?.some((c) => c.jugador === 'Gala'));
    // Si Fran se va, el restaurante cierra y Gala sale.
    const fuera = new Promise<number>((ok) => sg.onLeave((code) => ok(code)));
    await sf.leave();
    expect(await fuera).toBe(4001);
  });

  it('turno en el Gran Hotel y reabrir tras la quiebra con lo ganado', async () => {
    const hugo = (await post('/api/registro', { nombre: 'Hugo', contrasena: '1234' })).datos.token as string;
    const t = CIUDAD.trabajos[0];
    await expect(new Client(URL).joinOrCreate('trabajo', { trabajoId: t.id, cuenta: 'Otro', token: hugo })).rejects.toThrow();
    const st = await new Client(URL).joinOrCreate('trabajo', { trabajoId: t.id, cuenta: 'Hugo', token: hugo });
    const b = await esperar<{ rol: string; restaurante: { nombre: string } }>(st, 'bienvenida');
    expect(b).toMatchObject({ rol: 'empleado', restaurante: { nombre: t.nombre } });
    const no = esperar<{ ok: boolean; motivo: string }>(st, 'gestion');
    st.send('i', { t: 'gestion', accion: 'comprar', valor: 'lechuga' });
    expect((await no).motivo).toMatch(/empleado/);
    await st.leave();

    // Un restaurante en quiebra se reabre con la cartera.
    const { datos: r } = await post('/api/restaurantes', { nombre: 'Segunda Vuelta' }, hugo);
    const f = almacen.restaurante(String(r.id))!;
    const p = cargarPartida(f.partida);
    p.estado.quebrado = true;
    p.estado.dia = 7;
    f.partida = p.serializar();
    almacen.guardar(f);
    almacen.moverCartera('Hugo', -1000);
    expect((await post(`/api/restaurantes/${r.id}/reabrir`, {}, hugo)).datos.error).toMatch(/cartera/);
    almacen.moverCartera('Hugo', CIUDAD.reapertura.aporte + 5);
    const re = await post(`/api/restaurantes/${r.id}/reabrir`, {}, hugo);
    // Reabrir da el logro «Ave fénix», que se paga a la cartera y llega como aviso dorado.
    expect(re.datos).toMatchObject({ ok: true, cartera: 5 + 40 });
    const logros = (await get('/api/logros', hugo)).logros as { id: string; conseguido: number | null }[];
    expect(logros.find((l) => l.id === 'aveFenix')!.conseguido).toBeGreaterThan(0);
    expect(logros.find((l) => l.id === 'coctelero')!.conseguido).toBeNull();
    const avisos = (await get('/api/avisos', hugo)).noticias as { texto: string; nivel: string }[];
    expect(avisos).toContainEqual(expect.objectContaining({ nivel: 'logro', texto: expect.stringContaining('Ave fénix') }));
    expect(cargarPartida(almacen.restaurante(String(r.id))!.partida).estado).toMatchObject({ quebrado: false, dia: 1, caja: CIUDAD.reapertura.aporte });
  });
});

describe('Servidor – invitar a un socio desde el juego', () => {
  it('se ve quién está conectado, se invita y al aceptar se es socio', async () => {
    const ines = (await post('/api/registro', { nombre: 'Ines', contrasena: 'secreta' })).datos.token as string;
    const omar = (await post('/api/registro', { nombre: 'Omar', contrasena: 'secreta' })).datos.token as string;
    const { id } = (await post('/api/restaurantes', { nombre: 'La Brasa' }, ines)).datos as { id: string };
    await get('/api/avisos', omar);
    expect((await get('/api/conectados', ines)).conectados).toContain('Omar');
    expect((await post('/api/invitar', { restauranteId: id, a: 'nadie' }, ines)).datos.error).toBe('Esa cuenta no existe');
    expect((await post('/api/invitar', { restauranteId: id, a: 'Ines' }, omar)).datos.error).toBe('No eres socio de ese restaurante');
    expect((await post('/api/invitar', { restauranteId: id, a: 'omar' }, ines)).datos).toMatchObject({ ok: true, a: 'Omar' });
    const avisos = (await get('/api/avisos', omar)).invitaciones as { id: string; de: string; restaurante: string }[];
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ de: 'Ines', restaurante: 'La Brasa' });
    expect((await post(`/api/invitaciones/${avisos[0].id}`, { aceptar: true }, omar)).datos).toMatchObject({ id, nombre: 'La Brasa' });
    expect(almacen.restaurante(id)!.socios).toEqual(['Ines', 'Omar']);
    expect((await get('/api/avisos', omar)).invitaciones).toHaveLength(0);
    expect((await post('/api/invitar', { restauranteId: id, a: 'Omar' }, ines)).datos.error).toBe('Omar ya es socio');
  });
});

describe('Servidor – economía entre jugadores (fase 5)', () => {
  it('tablón, oferta directa, contrato, entrar a trabajar sin gestionar, despido y valoraciones', async () => {
    const dueno = (await post('/api/registro', { nombre: 'Rosa', contrasena: 'secreta' })).datos.token as string;
    const pepe = (await post('/api/registro', { nombre: 'Pepe', contrasena: 'secreta' })).datos.token as string;
    const lola = (await post('/api/registro', { nombre: 'Lola', contrasena: 'secreta' })).datos.token as string;
    const { id } = (await post('/api/restaurantes', { nombre: 'El Fogón' }, dueno)).datos as { id: string };

    // Pepe se pone a buscar trabajo: Rosa lo ve como candidato.
    await post('/api/empleo/buscar', { si: true }, pepe);
    const panel = await get(`/api/restaurantes/${id}/empleo`, dueno);
    expect((panel.candidatos as { nombre: string }[]).map((c) => c.nombre)).toContain('Pepe');
    // Antiabuso: salario mínimo; solo socios ofrecen.
    expect((await post(`/api/restaurantes/${id}/ofertas`, { rol: 'cocinero', salario: 5, a: 'Pepe' }, dueno)).datos.error).toMatch(/mínimo/);
    expect((await post(`/api/restaurantes/${id}/ofertas`, { rol: 'cocinero', salario: 40, a: 'Pepe' }, pepe)).datos.error).toBe('No eres socio de ese restaurante');
    expect((await post(`/api/restaurantes/${id}/ofertas`, { rol: 'cocinero', salario: 40, a: 'Pepe' }, dueno)).datos.ok).toBe(true);
    // Y un anuncio en el tablón (lo ve cualquiera).
    expect((await post(`/api/restaurantes/${id}/ofertas`, { rol: 'camarero', salario: 30 }, dueno)).datos.ok).toBe(true);
    const empleoLola = await get('/api/empleo', lola);
    expect(empleoLola.tablon).toEqual([expect.objectContaining({ restaurante: 'El Fogón', rol: 'camarero', salario: 30 })]);

    // Pepe acepta su oferta.
    const ofertas = (await get('/api/avisos', pepe)).ofertas as { id: string; rol: string }[];
    expect(ofertas).toEqual([expect.objectContaining({ rol: 'cocinero', salario: 40, restaurante: 'El Fogón' })]);
    expect((await post(`/api/ofertas/${ofertas[0].id}`, { aceptar: true }, pepe)).datos).toMatchObject({ id, nombre: 'El Fogón' });
    expect(almacen.restaurante(id)!.empleados).toEqual([expect.objectContaining({ cuenta: 'Pepe', rol: 'cocinero', salario: 40 })]);
    expect((await get('/api/empleo', pepe)).trabajo).toMatchObject({ restauranteId: id, rol: 'cocinero' });
    // Contratar al primer empleado da el logro «Jefe» (fase 7).
    expect((await get('/api/avisos', dueno)).noticias).toEqual([
      expect.objectContaining({ texto: expect.stringContaining('Pepe trabaja ahora') }),
      expect.objectContaining({ nivel: 'logro', texto: expect.stringContaining('Jefe') }),
    ]);
    // Un trabajo a la vez; Lola coge el anuncio del tablón.
    const anuncio = (empleoLola.tablon as { id: string }[])[0];
    expect((await post(`/api/ofertas/${anuncio.id}`, { aceptar: true }, pepe)).datos.error).toMatch(/Ya trabajas/);
    expect((await post(`/api/ofertas/${anuncio.id}`, { aceptar: true }, lola)).datos.id).toBe(id);
    expect((await get('/api/empleo', lola)).tablon).toEqual([]);

    // Pepe entra como contratado: cocina pero no gestiona. Sin contrato no se entra así.
    await expect(new Client(URL).joinOrCreate('restaurante', { restauranteId: id, token: dueno, rol: 'contratado' })).rejects.toThrow();
    const salaRosa = await new Client(URL).joinOrCreate('restaurante', { restauranteId: id, token: dueno });
    await esperar(salaRosa, 'bienvenida');
    const salaPepe = await new Client(URL).joinOrCreate('restaurante', { restauranteId: id, token: pepe, rol: 'contratado' });
    expect((await esperar<{ rol: string }>(salaPepe, 'bienvenida')).rol).toBe('contratado');
    const r = esperar<{ ok: boolean; motivo: string }>(salaPepe, 'gestion');
    salaPepe.send('i', { t: 'gestion', accion: 'comprar', valor: 'papa' });
    expect((await r).motivo).toMatch(/socios/);
    const dentro = (await get(`/api/restaurantes/${id}/empleo`, dueno)).empleados as { cuenta: string; dentro: boolean }[];
    expect(dentro.find((e) => e.cuenta === 'Pepe')!.dentro).toBe(true);

    // Despido: Pepe sale de la sala con el motivo; ambos tienen una valoración pendiente.
    const fuera = new Promise<number>((ok) => salaPepe.onLeave((code) => ok(code)));
    expect((await post(`/api/restaurantes/${id}/despedir`, { cuenta: 'Pepe' }, dueno)).datos.ok).toBe(true);
    expect(await fuera).toBe(4002);
    expect(almacen.restaurante(id)!.empleados!.map((c) => c.cuenta)).toEqual(['Lola']);
    const avisosPepe = await get('/api/avisos', pepe);
    expect(avisosPepe.noticias).toEqual([expect.objectContaining({ texto: 'Te han despedido de El Fogón' })]);
    const valPepe = (avisosPepe.valoraciones as { id: string; tipo: string }[])[0];
    expect(valPepe.tipo).toBe('empleador');
    expect((await post(`/api/valoraciones/${valPepe.id}`, { estrellas: 9 }, pepe)).datos.error).toMatch(/1 a 5/);
    expect((await post(`/api/valoraciones/${valPepe.id}`, { estrellas: 2 }, pepe)).datos.ok).toBe(true);
    const valRosa = ((await get('/api/avisos', dueno)).valoraciones as { id: string; nombre: string }[]).find((v) => v.nombre === 'Pepe')!;
    await post(`/api/valoraciones/${valRosa.id}`, { estrellas: 4 }, dueno);
    expect(almacen.empleador(almacen.restaurante(id)!).valoracion).toBe(2);
    expect(almacen.perfilEmpleo('Pepe').valoracion).toBe(4);

    // Lola renuncia; las ofertas y contratos sobreviven a un reinicio (están en disco).
    expect((await post('/api/empleo/renunciar', {}, lola)).datos.ok).toBe(true);
    expect((await get('/api/empleo', lola)).trabajo).toBeNull();
    await post(`/api/restaurantes/${id}/ofertas`, { rol: 'ayudante', salario: 22 }, dueno);
    const { Almacen: ClaseAlmacen } = await import('../src/Almacen');
    const otro = new ClaseAlmacen(almacen.dir);
    expect(otro.ofertasPublicas()).toEqual([expect.objectContaining({ rol: 'ayudante', salario: 22 })]);
    await salaRosa.leave();
  });
});

describe('Servidor – antiabuso y moderación (fase 7)', () => {
  it('cuentas por red, contratos y reseñas desde la red de un socio', async () => {
    for (let i = 0; i < 5; i += 1) expect((await post('/api/registro', { nombre: `Bot${i}x`, contrasena: 'secreta' }, undefined, '10.9.9.9')).status).toBe(200);
    expect((await post('/api/registro', { nombre: 'Bot6x', contrasena: 'secreta' }, undefined, '10.9.9.9')).datos.error).toMatch(/Demasiadas cuentas/);

    const duena = (await post('/api/registro', { nombre: 'Duena', contrasena: 'secreta' }, undefined, '10.0.0.1')).datos.token as string;
    const primo = (await post('/api/registro', { nombre: 'Primo', contrasena: 'secreta' }, undefined, '10.0.0.1')).datos.token as string;
    await post('/api/registro', { nombre: 'Ajena', contrasena: 'secreta' }, undefined, '10.0.0.2');
    expect(primo).toBeTruthy();
    const { id } = (await post('/api/restaurantes', { nombre: 'Casa Duena' }, duena, '10.0.0.1')).datos as { id: string };
    expect(almacen.mismaConexion('Primo', 'Duena')).toBe(true);
    expect(almacen.mismaConexion('Ajena', 'Duena')).toBe(false);
    const ficha = almacen.restaurante(id)!;
    expect(almacen.motivoResenaSinPeso(ficha, 'Primo')).toMatch(/misma red/);
    expect(almacen.motivoResenaSinPeso(ficha, 'Ajena')).toBeNull();
    // No se puede cobrar sueldo de un restaurante de tu propia red (dinero entre multicuentas).
    expect((await post(`/api/restaurantes/${id}/ofertas`, { rol: 'cocinero', salario: 40, a: 'Primo' }, duena)).datos.ok).toBe(true);
    const oferta = ((await get('/api/avisos', primo)).ofertas as { id: string }[])[0];
    expect((await post(`/api/ofertas/${oferta.id}`, { aceptar: true }, primo)).datos.error).toMatch(/misma red/);
  });

  it('denunciar, moderar y silenciar', async () => {
    const vic = (await post('/api/registro', { nombre: 'Victima', contrasena: 'secreta' })).datos.token as string;
    await post('/api/registro', { nombre: 'Troll', contrasena: 'secreta' });
    const mod = (await post('/api/registro', { nombre: 'Moderadora', contrasena: 'secreta' })).datos.token as string;
    expect((await post('/api/reportar', { tipo: 'chat', contra: 'Victima', contenido: 'x' }, vic)).datos.error).toMatch(/ti mismo/);
    expect((await post('/api/reportar', { tipo: 'chat', contra: 'Nadie', contenido: 'x' }, vic)).datos.error).toMatch(/no existe/);
    expect((await post('/api/reportar', { tipo: 'chat', contra: 'troll', contenido: 'insulto feo' }, vic)).datos.ok).toBe(true);
    expect((await post('/api/reportar', { tipo: 'chat', contra: 'troll', contenido: 'insulto feo' }, vic)).datos.error).toMatch(/Ya lo has/);
    expect((await get('/api/moderacion', vic)).error).toMatch(/moderación/);
    expect((await get('/api/yo', mod)).admin).toBe(true);
    const lista = (await get('/api/moderacion', mod)).reportes as { id: string; contra: string; estado: string }[];
    expect(lista[0]).toMatchObject({ contra: 'Troll', estado: 'pendiente' });
    expect((await post(`/api/moderacion/${lista[0].id}`, { accion: 'silenciar' }, mod)).datos.estado).toBe('silenciado');
    expect(almacen.silenciada('Troll')).toBe(true);
    expect(almacen.motivoResenaSinPeso(almacen.todos()[0], 'Troll')).toMatch(/silenciada/);

    // El silenciado no escribe en la plaza.
    const troll = (await post('/api/entrar', { nombre: 'Troll', contrasena: 'secreta' })).datos.token as string;
    const sala = await new Client(URL).joinOrCreate('ciudad', { token: troll });
    await esperar(sala, 'bienvenida');
    const aviso = esperar<{ nombre: string; texto: string }>(sala, 'chat');
    sala.send('chat', { texto: 'hola' });
    expect(await aviso).toMatchObject({ nombre: 'Moderación', texto: expect.stringContaining('silenciada') });
    await sala.leave();
  });

  it('un restaurante abandonado deja la parcela y la recupera al volver', async () => {
    const t = (await post('/api/registro', { nombre: 'Olvido', contrasena: 'secreta' })).datos.token as string;
    const { id } = (await post('/api/restaurantes', { nombre: 'Casa Olvido' }, t)).datos as { id: string };
    const r = almacen.restaurante(id)!;
    const parcela = r.parcela;
    r.ultimaActividad = Date.now() - 31 * 86_400_000;
    expect(almacen.dormirInactivos().map((x) => x.id)).toEqual([id]);
    expect(almacen.enCiudad().some((x) => x.id === id)).toBe(false);
    expect(r.parcela).toBeUndefined();
    expect(((await get('/api/avisos', t)).noticias as { texto: string }[]).at(-1)?.texto).toMatch(/parcela/);
    almacen.actividad(r);
    expect(r.dormido).toBe(false);
    expect(r.parcela).toBe(parcela);
    expect(almacen.enCiudad().some((x) => x.id === id)).toBe(true);
  });
});
