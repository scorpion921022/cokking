import { describe, expect, it } from 'vitest';
import balanceJson from '../config/balance.json';
import layoutJson from '../config/layout.json';
import { ANTIABUSO, cuotaLicencias, factorAlquiler, motivoResenaSinPeso, pesoResena } from './Antiabuso';
import { Partida } from './Partida';
import { Sala } from './Sala';
import type { Balance, Layout, Resena } from './types';

const balance = balanceJson as Balance;
const layout = layoutJson as Layout;

function avanzar(s: Sala, segundos: number) {
  for (let t = 0; t < segundos; t += 0.05) s.tick(0.05);
}

function salaServicio(opciones: ConstructorParameters<typeof Sala>[2] = {}): Sala {
  const b: Balance = structuredClone(balance);
  b.jornada.primerClienteSegundos = 9999;
  return new Sala(Partida.nueva(b, layout, 5), () => {}, opciones);
}

describe('Fase 7 – antiabuso', () => {
  it('las reseñas de jugadores pesan menos y no cuentan los primeros días', () => {
    const bot: Resena = { clienteId: 1, dia: 10, estrellas: 1, motivo: '' };
    expect(pesoResena(bot)).toBe(1);
    expect(pesoResena({ ...bot, jugador: 'Pepe' })).toBe(ANTIABUSO.resenas.pesoJugador);
    expect(pesoResena({ ...bot, jugador: 'Pepe', dia: 2 })).toBe(0);
    expect(pesoResena({ ...bot, jugador: 'Pepe', sinPeso: true })).toBe(0);
    // Una reseña repetida de la misma persona no cuenta.
    expect(motivoResenaSinPeso([{ ...bot, jugador: 'Pepe', dia: 8 }], 'pepe', 10)).toMatch(/Ya reseñaste/);
    expect(motivoResenaSinPeso([{ ...bot, jugador: 'Pepe', dia: 3 }], 'Pepe', 10)).toBeNull();
    expect(motivoResenaSinPeso([], 'Pepe', 2)).toMatch(/recién abierto/);
  });

  it('un jugador enemigo no hunde la reputación con 1 estrella', () => {
    const p = Partida.nueva(balance, layout, 5);
    for (let i = 0; i < 10; i += 1) p.estado.resenas.push({ clienteId: i, dia: 9, estrellas: 4, motivo: '' });
    const antes = p.reputacion;
    p.estado.resenas.push({ clienteId: 99, dia: 9, estrellas: 1, motivo: '', jugador: 'Rival', sinPeso: true });
    expect(p.reputacion).toBe(antes);
    p.estado.resenas.push({ clienteId: 98, dia: 9, estrellas: 1, motivo: '', jugador: 'Otro' });
    expect(p.reputacion).toBeLessThan(antes);
    expect(p.reputacion).toBeGreaterThan((antes * 10 + 1) / 11);
  });

  it('alquiler que sube con las semanas y cuota de licencias', () => {
    expect(factorAlquiler(1)).toBe(1);
    expect(factorAlquiler(8)).toBeCloseTo(1 + ANTIABUSO.economia.subidaAlquilerSemanal);
    expect(factorAlquiler(9999)).toBe(ANTIABUSO.economia.alquilerMaximo);
    expect(cuotaLicencias(['a', 'b', 'c'], ['a'])).toBe(2 * ANTIABUSO.economia.cuotaLicencia);
  });

  it('la gente de la casa no come como cliente y la misma red no reseña con peso', () => {
    const s = salaServicio({
      esDeLaCasa: (c) => (c === 'empleado' ? 'Trabajas aquí: no puedes venir como cliente' : null),
      motivoSinPeso: (c) => (c === 'primo' ? 'Te conectas desde la misma red que un socio: tu reseña no cuenta' : null),
    });
    s.entrar('a', 'ana', 'Ana');
    s.intencion('a', { t: 'abrir' });
    expect(s.entrarCliente('e', 'empleado', 'Eva', ['ensalada'])).toMatch(/Trabajas aquí/);
    const v = s.entrarCliente('p', 'primo', 'Primo', ['ensalada']);
    if (typeof v === 'string') throw new Error(v);
    avanzar(s, 200);
    expect(v.pendiente?.aviso).toMatch(/misma red/);
    s.intencion('p', { t: 'resenar', estrellas: 1 });
    expect(s.jornada.resenas.at(-1)).toMatchObject({ jugador: 'Primo', sinPeso: true });
  });

  it('reseñar dos veces seguidas el mismo restaurante: la segunda no cuenta', () => {
    const s = salaServicio();
    s.partida.estado.resenas.push({ clienteId: 1, dia: 4, estrellas: 1, motivo: '', jugador: 'Carla' });
    s.entrar('a', 'ana', 'Ana');
    s.intencion('a', { t: 'abrir' });
    const v = s.entrarCliente('v', 'carla', 'Carla', ['ensalada']);
    if (typeof v === 'string') throw new Error(v);
    avanzar(s, 200);
    expect(v.pendiente?.aviso).toMatch(/Ya reseñaste/);
  });
});
