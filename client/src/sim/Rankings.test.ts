import { describe, expect, it } from 'vitest';
import { anotarDia, calcularRankings, inicioSemana, MAX_HISTORIAL, type FilaRestaurante } from './Rankings';

const DIA = 86_400_000;
// Miércoles 9 de diciembre de 2026, 12:00 (hora local).
const ahora = new Date(2026, 11, 9, 12).getTime();
const lunes = new Date(2026, 11, 7).getTime();

describe('Fase 7 – rankings semanales', () => {
  it('la semana empieza el lunes a las 00:00', () => {
    expect(inicioSemana(ahora)).toBe(lunes);
    expect(inicioSemana(new Date(2026, 11, 13, 23).getTime())).toBe(lunes);
    expect(inicioSemana(new Date(2026, 11, 14, 0, 1).getTime())).toBe(lunes + 7 * DIA);
  });

  it('suma solo los cierres de esta semana, ordena y deja fuera a los quebrados', () => {
    const f = (id: string, reputacion: number, dias: [number, number, number][], quebrado = false): FilaRestaurante => ({
      id,
      nombre: id,
      reputacion,
      quebrado,
      historial: dias.map(([t, ingresos, clientes]) => ({ t, ingresos, clientes })),
    });
    const r = calcularRankings(
      [
        f('A', 4.2, [[lunes - DIA, 999, 99], [lunes + 1000, 120, 10], [lunes + DIA, 80.5, 7]]),
        f('B', 4.8, [[lunes + DIA, 300, 12]]),
        f('C', 5, [[lunes - 2 * DIA, 500, 50]]),
        f('D', 4.9, [[lunes + DIA, 900, 90]], true),
      ],
      ahora,
    );
    expect(r.ingresos).toEqual([{ id: 'B', nombre: 'B', valor: 300 }, { id: 'A', nombre: 'A', valor: 200.5 }]);
    expect(r.clientes.map((x) => x.id)).toEqual(['A', 'B']);
    // C no ha abierto esta semana: no sale en reputación aunque tenga 5★.
    expect(r.reputacion.map((x) => x.id)).toEqual(['B', 'A']);
    expect(r.hasta - r.desde).toBe(7 * DIA);
  });

  it('el historial se queda con los últimos días', () => {
    let h = anotarDia(undefined, { t: 1, ingresos: 1, clientes: 1 });
    for (let i = 0; i < MAX_HISTORIAL + 5; i += 1) h = anotarDia(h, { t: i + 2, ingresos: 1, clientes: 1 });
    expect(h).toHaveLength(MAX_HISTORIAL);
    expect(h.at(-1)!.t).toBe(MAX_HISTORIAL + 6);
  });
});
