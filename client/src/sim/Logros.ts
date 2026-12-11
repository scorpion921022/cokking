import logrosJson from '../config/logros.json';
import type { ResumenDia } from './Partida';

/**
 * Fase 7: logros (GDD 14). Reglas puras: cada cuenta lleva unos contadores y
 * un logro se consigue cuando su contador llega al mínimo. El servidor guarda
 * contadores y logros por cuenta y paga la recompensa a la cartera.
 */

export type Contador =
  | 'atendidos'
  | 'diasSinQuemar'
  | 'mejorRapidosDia'
  | 'contratados'
  | 'rachaCinco'
  | 'mejorRachaCinco'
  | 'cocteles'
  | 'reaperturas'
  | 'localGrande'
  | 'restaurantesVisitados'
  | 'valoracionesExcelentes';

export type Contadores = Partial<Record<Contador, number>>;

export type DefLogro = {
  id: string;
  nombre: string;
  icono: string;
  descripcion: string;
  contador: Contador;
  minimo: number;
  /** Euros que van a la cartera al conseguirlo. */
  recompensa: number;
};

export const LOGROS = logrosJson as { logros: DefLogro[]; minimoClientesSinQuemar: number; segundosRapido: number };

/** Logros conseguidos: id → fecha (ms). */
export type Conseguidos = Record<string, number>;

/** Lo que pasó en un día para quien estuvo dentro. */
export type HechosDia = {
  resumen: Pick<ResumenDia, 'atendidos' | 'resenas' | 'cocteles' | 'quemados' | 'rapidos'>;
  /** El local es el más grande que existe. */
  localGrande: boolean;
  /** Personal (bots o jugadores) en plantilla al cerrar. */
  plantilla: number;
};

const valor = (c: Contadores, k: Contador) => c[k] ?? 0;

/** Suma un día a los contadores (devuelve unos nuevos). */
export function sumarDia(c: Contadores, h: HechosDia): Contadores {
  const r = h.resumen;
  const n: Contadores = { ...c };
  n.atendidos = valor(c, 'atendidos') + r.atendidos;
  if (r.atendidos >= LOGROS.minimoClientesSinQuemar && (r.quemados ?? 0) === 0) n.diasSinQuemar = valor(c, 'diasSinQuemar') + 1;
  n.mejorRapidosDia = Math.max(valor(c, 'mejorRapidosDia'), r.rapidos ?? 0);
  n.cocteles = valor(c, 'cocteles') + (r.cocteles ?? 0);
  let racha = valor(c, 'rachaCinco');
  let mejor = valor(c, 'mejorRachaCinco');
  for (const x of r.resenas) {
    racha = x.estrellas >= 5 ? racha + 1 : 0;
    mejor = Math.max(mejor, racha);
  }
  n.rachaCinco = racha;
  n.mejorRachaCinco = mejor;
  if (h.localGrande) n.localGrande = 1;
  if (h.plantilla > 0) n.contratados = Math.max(valor(c, 'contratados'), 1);
  return n;
}

/** Logros que se consiguen ahora con estos contadores y aún no se tenían. */
export function nuevosLogros(c: Contadores, ya: Conseguidos): DefLogro[] {
  return LOGROS.logros.filter((l) => !ya[l.id] && valor(c, l.contador) >= l.minimo);
}

/** Vista de todos los logros para la interfaz: progreso hacia cada uno. */
export function listaLogros(c: Contadores, ya: Conseguidos): (DefLogro & { conseguido: number | null; progreso: number })[] {
  return LOGROS.logros.map((l) => ({ ...l, conseguido: ya[l.id] ?? null, progreso: Math.min(l.minimo, valor(c, l.contador)) }));
}
