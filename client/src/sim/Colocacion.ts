import type { Layout } from './types';

/**
 * Modo edición del local (GDD sección 9): mover mesas y decoración en la
 * preparación. Reglas puras, sin Three.js: dónde puede ir cada pieza.
 */

export type TipoPieza = 'mesa' | 'planta' | 'altavoz';

export type Pieza = { id: string; tipo: TipoPieza; x: number; z: number };

export type Colocacion = Record<string, { x: number; z: number }>;

export type EstadoLocal = { ampliado: boolean; decoracion: string[]; colocacion: Colocacion };

/** Paso de la rejilla al soltar una pieza. */
export const REJILLA = 0.25;

type PiezaDeco = { x: number; z: number; tipo: string; giro?: number };
type MesaLayout = { id: string; x: number; z: number; acceso?: unknown[] };

export function ajustarARejilla(v: number): number {
  return Math.round(v / REJILLA) * REJILLA;
}

/** Mesas del local actual con su posición (las de acceso especial no se mueven). */
function mesasLayout(layout: Layout, ampliado: boolean): (MesaLayout & { movible: boolean; sala: 'principal' | 'nueva' })[] {
  const base = (layout.mesas as MesaLayout[]).map((m) => ({ ...m, movible: true, sala: 'principal' as const }));
  if (!ampliado) return base;
  const nuevas = (layout.ampliacion.mesas as MesaLayout[]).map((m) => ({ ...m, movible: !m.acceso?.length, sala: 'nueva' as const }));
  return [...base, ...nuevas];
}

/** Posición de una mesa teniendo en cuenta lo que el jugador haya movido. */
export function posicionMesa(id: string, x: number, z: number, colocacion: Colocacion | undefined): { x: number; z: number } {
  return colocacion?.[id] ?? { x, z };
}

/** Todas las piezas que se ven en el local (movibles o no), con su posición actual. */
export function piezas(layout: Layout, local: EstadoLocal): (Pieza & { movible: boolean })[] {
  const lista: (Pieza & { movible: boolean })[] = [];
  for (const m of mesasLayout(layout, local.ampliado)) {
    const p = posicionMesa(m.id, m.x, m.z, local.colocacion);
    lista.push({ id: m.id, tipo: 'mesa', x: p.x, z: p.z, movible: m.movible });
  }
  for (const d of layout.decoracion as { id: string; piezas: PiezaDeco[] }[]) {
    if (!local.decoracion.includes(d.id)) continue;
    d.piezas.forEach((p, i) => {
      if (p.tipo !== 'planta' && p.tipo !== 'altavoz') return;
      const id = `${d.id}-${i}`;
      const pos = local.colocacion[id] ?? { x: p.x, z: p.z };
      lista.push({ id, tipo: p.tipo, x: pos.x, z: pos.z, movible: true });
    });
  }
  return lista;
}

/** Motivo por el que una pieza no puede ir ahí, o null si se puede. */
export function motivoColocar(layout: Layout, local: EstadoLocal, id: string, x: number, z: number): string | null {
  const todas = piezas(layout, local);
  const pieza = todas.find((p) => p.id === id);
  if (!pieza) return 'Esa pieza no está en el local';
  if (!pieza.movible) return 'Esa mesa no se puede mover';
  const sala = layout.sala;
  const minX = local.ampliado ? layout.ampliacion.minX : sala.minX;
  const otras = todas.filter((p) => p.id !== id);

  if (pieza.tipo === 'mesa') {
    const nueva = mesasLayout(layout, local.ampliado).find((m) => m.id === id)!.sala === 'nueva';
    const [x0, x1] = nueva ? [layout.ampliacion.minX + 1, sala.minX - 0.5] : [sala.minX + 1, sala.puertaMinX - 1.2];
    // Por delante pasa el camarero; por detrás, los clientes hacia su silla.
    if (x < x0 || x > x1 || z < 1.9 || z > 2.9) return 'Las mesas van en la fila del comedor';
    for (const o of otras) {
      if (o.tipo === 'mesa' && Math.abs(o.x - x) < 2.4 && Math.abs(o.z - z) < 1.9) return 'Demasiado cerca de otra mesa';
      if (o.tipo !== 'mesa' && Math.abs(o.x - x) < 0.95 && Math.abs(o.z - z) < 1.25) return 'Hay decoración en medio';
    }
    return null;
  }

  if (x < minX + 0.35 || x > sala.maxX - 0.35 || z < 1.1 || z > sala.maxZ - 0.35) return 'Va en el comedor';
  if (!local.ampliado && x < sala.minX + 0.35) return 'Va en el comedor';
  if (local.ampliado && Math.abs(x - sala.minX) < 0.35 && z < layout.ampliacion.aberturaMinZ) return 'Ahí está la pared';
  if (x > sala.puertaMinX - 0.4 && x < sala.puertaMaxX + 0.4 && z > 3.2) return 'Taparía la puerta';
  for (const o of otras) {
    if (o.tipo === 'mesa' && Math.abs(o.x - x) < 0.95 && Math.abs(o.z - z) < 1.25) return 'Choca con una mesa';
    if (o.tipo !== 'mesa' && Math.hypot(o.x - x, o.z - z) < 0.6) return 'Choca con otra pieza';
  }
  return null;
}
