import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, type Room } from '@colyseus/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearServidor } from '../src/servidor';

const PUERTO = 25670;
const URL = `http://127.0.0.1:${PUERTO}`;
let dir: string;
let cerrar: () => Promise<void>;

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
  const { server } = await crearServidor({ port: PUERTO, host: '127.0.0.1', dataDir: dir, clientDir: join(dir, 'sin-cliente') });
  cerrar = () => server.gracefullyShutdown(false);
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
