import { describe, expect, it } from 'vitest';
import { LOGROS, listaLogros, nuevosLogros, sumarDia, type HechosDia } from './Logros';

const dia = (r: Partial<HechosDia['resumen']>, extra: Partial<HechosDia> = {}): HechosDia => ({
  resumen: { atendidos: 0, resenas: [], cocteles: 0, quemados: 0, rapidos: 0, ...r },
  localGrande: false,
  plantilla: 0,
  ...extra,
});
const resena = (estrellas: number) => ({ estrellas, motivo: '', dia: 1 }) as never;

describe('Fase 7 – logros', () => {
  it('primer servicio, sin quemar nada y relámpago salen del resumen del día', () => {
    let c = sumarDia({}, dia({ atendidos: 2, quemados: 0, rapidos: 4 }));
    expect(nuevosLogros(c, {}).map((l) => l.id)).toEqual(['primerServicio']);
    // Con menos de 3 clientes no cuenta como día sin quemar.
    expect(c.diasSinQuemar).toBeUndefined();
    c = sumarDia(c, dia({ atendidos: 5, quemados: 1, rapidos: 10 }));
    expect(nuevosLogros(c, { primerServicio: 1 }).map((l) => l.id)).toEqual(['relampago']);
    c = sumarDia(c, dia({ atendidos: 5, quemados: 0, rapidos: 3 }));
    expect(c.mejorRapidosDia).toBe(10);
    expect(nuevosLogros(c, { primerServicio: 1, relampago: 1 }).map((l) => l.id)).toEqual(['sinQuemar']);
  });

  it('cinco estrellas: la racha de 5★ sigue entre días y se corta con una peor', () => {
    let c = sumarDia({}, dia({ resenas: [5, 5, 5, 5, 5, 5].map(resena) }));
    c = sumarDia(c, dia({ resenas: [5, 5, 4, 5].map(resena) }));
    expect(c.rachaCinco).toBe(1);
    expect(c.mejorRachaCinco).toBe(8);
    expect(nuevosLogros(c, {}).some((l) => l.id === 'cincoEstrellas')).toBe(false);
    c = sumarDia(c, dia({ resenas: Array(9).fill(5).map(resena) }));
    expect(nuevosLogros(c, {}).some((l) => l.id === 'cincoEstrellas')).toBe(true);
  });

  it('coctelero, jefe e imperio se acumulan; la lista muestra el progreso', () => {
    let c = {};
    for (let i = 0; i < 9; i += 1) c = sumarDia(c, dia({ cocteles: 11 }, { plantilla: 1 }));
    const lista = listaLogros(c, {});
    expect(lista.find((l) => l.id === 'coctelero')).toMatchObject({ progreso: 99, minimo: 100, conseguido: null });
    c = sumarDia(c, dia({ cocteles: 1 }, { localGrande: true }));
    const ids = nuevosLogros(c, {}).map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining(['coctelero', 'jefe', 'imperio']));
    // Un logro ya conseguido no se vuelve a dar.
    expect(nuevosLogros(c, Object.fromEntries(ids.map((i) => [i, 1]))).length).toBe(0);
  });

  it('todos los logros del GDD están configurados con recompensa', () => {
    expect(LOGROS.logros.map((l) => l.nombre)).toEqual([
      'Primer servicio', 'Sin quemar nada', 'Relámpago', 'Jefe', 'Cinco estrellas', 'Coctelero', 'Ave fénix', 'Imperio', 'Buen vecino', 'Empleado del mes',
    ]);
    for (const l of LOGROS.logros) expect(l.recompensa).toBeGreaterThan(0);
  });
});
