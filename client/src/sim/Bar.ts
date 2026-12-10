import type { Balance, Coctel, Receta } from './types';

/**
 * Fase 6 · Bar y coctelería (GDD sección 10). Reglas puras de los cócteles:
 * qué cóctel es una copa, si está terminado y con qué calidad sale.
 */

export type ConfigBar = Balance['bar'];

export function nuevaCopa(): Coctel {
  return { clase: 'coctel', pasos: [], agitado: 0, licuado: 0 };
}

/** Nombre de un ingrediente de bar ("ron", "lima"…). */
export function nombreBotella(cfg: ConfigBar, id: string): string {
  return (cfg.ingredientes as Record<string, { nombre: string }>)[id]?.nombre ?? id;
}

export function costeBotella(cfg: ConfigBar, id: string): number {
  return (cfg.ingredientes as Record<string, { coste: number }>)[id]?.coste ?? 0;
}

/** Cóctel cuyos ingredientes coinciden con los de la copa (en cualquier orden). */
export function recetaDelCoctel(c: Coctel, recetas: Receta[]): Receta | null {
  if (!c.pasos.length) return null;
  return (
    recetas.find(
      (r) => r.coctel && r.coctel.pasos.length === c.pasos.length && r.coctel.pasos.every((p) => c.pasos.includes(p)),
    ) ?? null
  );
}

/** Lo que le falta a la copa para poder servirse, o null si está lista. */
export function motivoNoListo(cfg: ConfigBar, c: Coctel, recetas: Receta[]): string | null {
  const r = recetaDelCoctel(c, recetas);
  if (!r?.coctel) return c.pasos.length ? 'Ese cóctel no está completo' : 'La copa está vacía';
  if (r.coctel.metodo === 'agitar' && c.agitado < cfg.agitadoMinimo) return 'Falta agitarlo en la coctelera';
  if (r.coctel.metodo === 'licuar' && c.licuado < 1) return 'Falta pasarlo por la licuadora';
  return null;
}

/** ¿Se ha pasado de licuadora? (1 = listo; luego empieza a aguarse). */
export function licuadoAguado(cfg: ConfigBar, c: Coctel): boolean {
  return c.licuado > 1 + cfg.segundosAguarse / cfg.segundosLicuar;
}

/** Ingredientes fuera de su sitio respecto a la receta. */
export function erroresOrden(c: Coctel, r: Receta): number {
  const pasos = r.coctel?.pasos ?? [];
  return pasos.reduce((n, p, i) => n + (c.pasos[i] === p ? 0 : 1), 0);
}

/**
 * Lo que resta a la calidad la preparación: orden de los ingredientes y
 * punto del agitado o de la licuadora (el minijuego del GDD).
 */
export function penalizacionCoctel(cfg: ConfigBar, c: Coctel, r: Receta): { puntos: number; motivo: string | null } {
  let puntos = 0;
  let motivo: string | null = null;
  const errores = erroresOrden(c, r);
  if (errores) {
    puntos += Math.min(cfg.penalizacionOrdenMax, errores * cfg.penalizacionOrden);
    motivo = 'Ingredientes en otro orden';
  }
  const metodo = r.coctel?.metodo ?? 'directo';
  const [ideal0, ideal1] = cfg.agitadoIdeal;
  if (metodo === 'agitar') {
    if (c.agitado < ideal0) {
      puntos += Math.round((ideal0 - c.agitado) * cfg.penalizacionPocoAgitado);
      motivo = 'Poco agitado';
    } else if (c.agitado > ideal1) {
      puntos += Math.min(cfg.penalizacionAguadoMax, Math.round((c.agitado - ideal1) * cfg.penalizacionAguado));
      motivo = 'Agitado de más: aguado';
    }
  } else if (metodo === 'licuar') {
    if (licuadoAguado(cfg, c)) {
      const sobra = c.licuado - 1 - cfg.segundosAguarse / cfg.segundosLicuar;
      puntos += Math.min(cfg.penalizacionAguadoMax, Math.round(10 + sobra * cfg.penalizacionAguado));
      motivo = 'Demasiada licuadora: aguado';
    }
  } else if (c.agitado > 0 || c.licuado > 0) {
    puntos += cfg.penalizacionMetodo;
    motivo = 'Se prepara directo en el vaso';
  }
  return { puntos, motivo };
}

/** Texto corto del punto de agitado para la interfaz. */
export function puntoAgitado(cfg: ConfigBar, agitado: number): 'poco' | 'justo' | 'aguado' {
  const [a, b] = cfg.agitadoIdeal;
  return agitado < a ? 'poco' : agitado <= b ? 'justo' : 'aguado';
}
