import { describe, expect, it } from 'vitest';
import { cumplir, pasoActual, PASOS_TUTORIAL, tutorialNuevo } from './Tutorial';

describe('Fase 7 – tutorial del primer día', () => {
  it('enseña el primer paso que falta y se cumple con los eventos del juego', () => {
    const t = tutorialNuevo();
    expect(pasoActual(t)!.id).toBe('mover');
    expect(cumplir(t, 'mover')).toBe(true);
    expect(cumplir(t, 'mover')).toBe(false);
    expect(pasoActual(t)!.id).toBe('coger');
    // Un paso posterior se puede cumplir antes: luego se salta.
    expect(cumplir(t, { tipo: 'abierto' })).toBe(true);
    expect(cumplir(t, { tipo: 'coger', objeto: null } as never)).toBe(true);
    expect(pasoActual(t)!.id).toBe('cortar');
    // Eventos que no son de ningún paso no cuentan.
    expect(cumplir(t, { tipo: 'fuego' } as never)).toBe(false);
  });

  it('termina cuando se han hecho todos', () => {
    const t = tutorialNuevo();
    for (const p of PASOS_TUTORIAL) cumplir(t, p.id);
    expect(t.terminado).toBe(true);
    expect(pasoActual(t)).toBeNull();
    expect(cumplir(t, 'gestion')).toBe(false);
  });
});
