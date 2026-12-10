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

async function post(ruta: string, cuerpo: unknown, token?: string) {
  const r = await fetch(URL + ruta, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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
  const creado = await crearServidor({ port: PUERTO, host: '127.0.0.1', dataDir: dir, clientDir: join(dir, 'sin-cliente') });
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
    expect(re.datos).toMatchObject({ ok: true, cartera: 5 });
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
