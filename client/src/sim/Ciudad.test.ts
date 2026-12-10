import { describe, expect, it } from 'vitest';
import balanceJson from '../config/balance.json';
import layoutJson from '../config/layout.json';
import { CIUDAD, edificioTrabajo, junto, parcela, partidaTrabajo, trazado } from './Ciudad';
import { Partida } from './Partida';
import { Sala } from './Sala';
import type { Balance, Layout } from './types';

const balance = balanceJson as Balance;
const layout = layoutJson as Layout;

function salaServicio(): Sala {
  const b: Balance = structuredClone(balance);
  b.jornada.primerClienteSegundos = 9999;
  const s = new Sala(Partida.nueva(b, layout, 5));
  return s;
}

function avanzar(s: Sala, segundos: number) {
  const eventos = [];
  for (let t = 0; t < segundos; t += 0.05) eventos.push(...s.tick(0.05));
  return eventos;
}

function ir(s: Sala, id: string, a: string) {
  const r = s.jornada;
  const o = r.estacion(a) ?? r.mesa(a)!;
  s.intencion(id, { t: 'mover', x: o.x, z: o.z + (o.z < -1.5 ? 0.95 : -0.95), rumbo: 0, andando: false });
}

/** Ana (socia) prepara y sirve una ensalada al cliente `clienteId`. */
function servirEnsalada(s: Sala, clienteId: number) {
  const r = s.jornada;
  const c = r.cliente(clienteId)!;
  ir(s, 'a', c.mesaId!);
  s.intencion('a', { t: 'interactuar', id: c.mesaId! });
  for (const [i, tabla] of [[1, 'tabla-1'], [0, 'tabla-2']] as const) {
    ir(s, 'a', 'nevera-verduras');
    s.intencion('a', { t: 'tomarDe', id: 'nevera-verduras', indice: i });
    ir(s, 'a', tabla);
    s.intencion('a', { t: 'interactuar', id: tabla });
    s.intencion('a', { t: 'usar', id: tabla });
    avanzar(s, 3);
    s.intencion('a', { t: 'usar', id: null });
  }
  ir(s, 'a', 'platos');
  s.intencion('a', { t: 'interactuar', id: 'platos' });
  for (const tabla of ['tabla-1', 'tabla-2']) {
    ir(s, 'a', tabla);
    s.intencion('a', { t: 'interactuar', id: tabla });
  }
  ir(s, 'a', c.mesaId!);
  s.intencion('a', { t: 'interactuar', id: c.mesaId! });
}

describe('Fase 4 – ciudad compartida', () => {
  it('las parcelas rodean la plaza, doblan la esquina y la ciudad crece', () => {
    const cajas = [...Array.from({ length: 60 }, (_, i) => parcela(i)), ...CIUDAD.trabajos.map((t) => edificioTrabajo(t))];
    // Ningún edificio pisa a otro.
    for (let a = 0; a < cajas.length; a += 1) {
      for (let b = a + 1; b < cajas.length; b += 1) {
        const x = cajas[a].caja;
        const y = cajas[b].caja;
        const solapan = x.minX < y.maxX - 0.01 && y.minX < x.maxX - 0.01 && x.minZ < y.maxZ - 0.01 && y.minZ < x.maxZ - 0.01;
        expect(solapan, `${a} y ${b}`).toBe(false);
      }
    }
    // Los dos primeros restaurantes miran a la plaza; el tercero ya está a la vuelta de la esquina.
    const a = parcela(0);
    expect(a.manzana).toEqual([1, 0]);
    expect(a.normal).toEqual({ x: -1, z: 0 });
    expect(parcela(1).cara).toBe(a.cara);
    expect(parcela(2).cara).not.toBe(a.cara);
    // Con más restaurantes aparecen más manzanas y calles.
    const poca = trazado(2);
    const mucha = trazado(40);
    expect(mucha.manzanas.length).toBeGreaterThan(poca.manzanas.length);
    expect(mucha.limites.maxX - mucha.limites.minX + mucha.limites.maxZ - mucha.limites.minZ).toBeGreaterThan(
      poca.limites.maxX - poca.limites.minX + poca.limites.maxZ - poca.limites.minZ,
    );
    expect(poca.manzanas.find((m) => m.i === 0 && m.k === 0)?.tipo).toBe('plaza');
    expect(poca.manzanas.some((m) => m.tipo === 'barrio')).toBe(true);
    // Puertas: en la acera, dentro de la zona por la que se anda y fuera de los edificios.
    for (const [n, t] of [[2, poca], [40, mucha]] as const) {
      for (let i = 0; i < n; i += 1) {
        const e = parcela(i);
        const l = t.limites;
        expect(e.puerta.x).toBeGreaterThan(l.minX);
        expect(e.puerta.x).toBeLessThan(l.maxX);
        expect(e.puerta.z).toBeGreaterThan(l.minZ);
        expect(e.puerta.z).toBeLessThan(l.maxZ);
        const c = e.caja;
        expect(e.puerta.x > c.minX && e.puerta.x < c.maxX && e.puerta.z > c.minZ && e.puerta.z < c.maxZ).toBe(false);
      }
    }
    expect(junto(a, a.puerta.x, a.puerta.z)).toBe(true);
    expect(junto(a, a.puerta.x + 10, a.puerta.z)).toBe(false);
  });

  it('un jugador come como cliente: paga de su cartera, se inspira y reseña', () => {
    const s = salaServicio();
    const carteras: Record<string, number> = { carla: 40 };
    const inspirados: string[] = [];
    (s.opciones as { alPagar?: unknown }).alPagar = (cuenta: string, importe: number) => (carteras[cuenta] = (carteras[cuenta] ?? 0) + importe);
    (s.opciones as { alInspirar?: unknown }).alInspirar = (cuenta: string) => inspirados.push(cuenta);
    s.entrar('a', 'ana', 'Ana');
    // Cerrado: no se puede comer.
    expect(s.entrarCliente('v', 'carla', 'Carla', ['ensalada'])).toBe('El restaurante no está sirviendo ahora');
    s.intencion('a', { t: 'abrir' });
    expect(s.entrarCliente('v', 'ana', 'Ana', ['ensalada'])).toMatch(/socio/);
    expect(s.entrarCliente('v', 'carla', 'Carla', ['hamburguesa'])).toBe('Eso no está en la carta');
    const v = s.entrarCliente('v', 'carla', 'Carla', ['ensalada']);
    if (typeof v === 'string') throw new Error(v);
    const c = s.jornada.cliente(v.clienteId)!;
    expect(c.jugador).toBe('Carla');
    avanzar(s, 8);
    expect(c.fase).toBe('pidiendo');
    // Un visitante no puede cocinar.
    s.intencion('v', { t: 'interactuar', id: 'nevera-verduras' });
    servirEnsalada(s, v.clienteId);
    expect(c.fase).toBe('comiendo');
    const caja = s.partida.caja;
    avanzar(s, s.partida.balance.clientes.segundosComiendo + 1);
    ir(s, 'a', c.mesaId!);
    s.intencion('a', { t: 'interactuar', id: c.mesaId! });
    avanzar(s, 0.1);
    expect(v.pagado).toBeGreaterThan(0);
    expect(s.partida.caja).toBe(caja + v.pagado);
    expect(carteras.carla).toBe(40 - v.pagado);
    expect(inspirados).toEqual(['carla']);
    // Sin pruebas de mal servicio no se puede dejar menos de 3 estrellas.
    expect(v.pendiente).toMatchObject({ minimo: 3, evidencias: [] });
    s.intencion('v', { t: 'resenar', estrellas: 1 });
    expect(v.pendiente).not.toBeNull();
    s.intencion('v', { t: 'resenar', estrellas: 5 });
    expect(v.pendiente).toBeNull();
    expect(s.jornada.resenas.at(-1)).toMatchObject({ estrellas: 5, jugador: 'Carla' });
    expect(s.cambios()?.visitantes?.[0]).toMatchObject({ nombre: 'Carla', terminado: true });
  });

  it('si no le atienden, el jugador puede dejar una mala reseña con pruebas', () => {
    const s = salaServicio();
    s.entrar('a', 'ana', 'Ana');
    s.intencion('a', { t: 'abrir' });
    const v = s.entrarCliente('v', 'carla', 'Carla', ['ensalada']);
    if (typeof v === 'string') throw new Error(v);
    avanzar(s, 200);
    expect(v.terminado).toBe(true);
    expect(v.pendiente?.minimo).toBe(1);
    expect(v.pendiente?.evidencias[0]).toMatch(/tomaran nota/);
    s.intencion('v', { t: 'resenar', estrellas: 1 });
    const r = s.jornada.resenas.at(-1)!;
    expect(r).toMatchObject({ estrellas: 1, jugador: 'Carla' });
    expect(r.evidencias?.length).toBeGreaterThan(0);
  });

  it('si el visitante se va sin reseñar cuenta la sugerida, y si se va antes no paga', () => {
    const s = salaServicio();
    s.entrar('a', 'ana', 'Ana');
    s.intencion('a', { t: 'abrir' });
    const v = s.entrarCliente('v', 'carla', 'Carla', ['ensalada']);
    if (typeof v === 'string') throw new Error(v);
    avanzar(s, 5);
    s.salirCliente('v');
    expect(s.jornada.cliente(v.clienteId)?.fase ?? 'saliendo').toBe('saliendo');
    expect(s.visitantes.size).toBe(0);
    expect(s.jornada.resenas.length).toBe(0);
  });

  it('turno en un restaurante de bots: sin gestión y con sueldo al cerrar', () => {
    const t = CIUDAD.trabajos[0];
    const pagos: [string, number][] = [];
    const p = partidaTrabajo(balance, layout, t, 3);
    expect(p.estado.menu.map((m) => m.recetaId)).toEqual(t.menu);
    expect(p.estado.personal.map((e) => e.rol)).toEqual(t.personal);
    const s = new Sala(p, () => {}, { trabajo: t, alPagar: (c, i) => pagos.push([c, i]) });
    s.entrar('a', 'ana', 'Ana');
    expect(s.intencion('a', { t: 'gestion', accion: 'comprar', valor: 'lechuga' })).toMatchObject({ ok: false });
    expect(s.motivoNoComer('carla', ['ensalada'])).toMatch(/trabajar/);
    s.intencion('a', { t: 'abrir' });
    avanzar(s, t.segundosServicio + 80);
    expect(s.fase).toBe('resumen');
    const atendidos = s.statsCierre!.atendidos;
    expect(s.pago).toEqual({ sueldo: t.salarioBase + t.porCliente * atendidos, atendidos });
    expect(pagos).toEqual([['ana', s.pago!.sueldo]]);
    expect(s.cambios()?.sala?.trabajo).toBe(t.id);
  });

  it('el chef inspirado corta más rápido', () => {
    const tiempo = (ritmo: number) => {
      const s = salaServicio();
      s.entrar('a', 'ana', 'Ana', ritmo);
      ir(s, 'a', 'nevera-verduras');
      s.intencion('a', { t: 'tomarDe', id: 'nevera-verduras', indice: 1 });
      ir(s, 'a', 'tabla-1');
      s.intencion('a', { t: 'interactuar', id: 'tabla-1' });
      s.intencion('a', { t: 'usar', id: 'tabla-1' });
      let t = 0;
      while (s.jornada.estacion('tabla-1')!.objeto?.clase === 'ingrediente' && (s.jornada.estacion('tabla-1')!.objeto as { estado: string }).estado !== 'cortado' && t < 10) {
        s.tick(0.05);
        t += 0.05;
      }
      return t;
    };
    expect(tiempo(1.15)).toBeLessThan(tiempo(1));
  });

  it('reabrir tras la quiebra conserva licencias y mejoras, y vuelve al día 1', () => {
    const p = Partida.nueva(structuredClone(balance), layout, 2);
    p.estado.licencias.push('rapida');
    p.estado.mejoras.cuchillos = 1;
    p.estado.decoracion.push('plantas');
    p.estado.dia = 9;
    p.estado.quebrado = true;
    p.estado.caja = -50;
    p.estado.resenas.push({ clienteId: 1, dia: 8, estrellas: 1, motivo: 'x' });
    expect(() => Partida.nueva(structuredClone(balance), layout, 2).reabrir(40, 2.5)).toThrow();
    p.reabrir(CIUDAD.reapertura.aporte, CIUDAD.reapertura.reputacion);
    expect(p.estado).toMatchObject({ quebrado: false, dia: 1, caja: CIUDAD.reapertura.aporte, resenas: [], personal: [], reaperturas: 1 });
    expect(p.estado.licencias).toContain('rapida');
    expect(p.estado.mejoras.cuchillos).toBe(1);
    expect(p.reputacion).toBe(2.5);
    expect(p.inventario.cantidad('lechuga')).toBeGreaterThan(0);
    expect(() => p.empezarDia()).not.toThrow();
  });
});
