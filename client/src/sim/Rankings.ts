/**
 * Fase 7: rankings semanales por ciudad (GDD 14): mejor reputación, más
 * ingresos y más clientes atendidos en la semana (de lunes a domingo).
 */

/** Un cierre de día guardado en la ficha del restaurante. */
export type DiaHistorial = { t: number; ingresos: number; clientes: number };

export type FilaRestaurante = {
  id: string;
  nombre: string;
  reputacion: number;
  quebrado: boolean;
  historial: DiaHistorial[];
};

export type PuestoRanking = { id: string; nombre: string; valor: number };
export type Rankings = {
  desde: number;
  hasta: number;
  reputacion: PuestoRanking[];
  ingresos: PuestoRanking[];
  clientes: PuestoRanking[];
};

export const MAX_HISTORIAL = 60;
export const PUESTOS_RANKING = 10;

/** Lunes a las 00:00 (hora local) de la semana de `ms`. */
export function inicioSemana(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  // Con setDate (no restando milisegundos) los cambios de hora no descuadran el lunes.
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** Añade un cierre al historial (se queda con los últimos). */
export function anotarDia(h: DiaHistorial[] | undefined, dia: DiaHistorial): DiaHistorial[] {
  return [...(h ?? []), dia].slice(-MAX_HISTORIAL);
}

/** Rankings de la semana que contiene `ahora`. Los restaurantes en quiebra no salen. */
export function calcularRankings(filas: FilaRestaurante[], ahora: number): Rankings {
  const desde = inicioSemana(ahora);
  const fin = new Date(desde);
  fin.setDate(fin.getDate() + 7);
  const hasta = fin.getTime();
  const activos = filas.filter((f) => !f.quebrado);
  const semana = activos.map((f) => {
    const dias = f.historial.filter((d) => d.t >= desde && d.t < hasta);
    return {
      f,
      dias: dias.length,
      ingresos: Math.round(dias.reduce((s, d) => s + d.ingresos, 0) * 100) / 100,
      clientes: dias.reduce((s, d) => s + d.clientes, 0),
    };
  });
  const top = (xs: PuestoRanking[]) => xs.filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor || a.nombre.localeCompare(b.nombre)).slice(0, PUESTOS_RANKING);
  return {
    desde,
    hasta,
    // Reputación: solo restaurantes que han abierto esta semana.
    reputacion: top(semana.filter((s) => s.dias > 0).map((s) => ({ id: s.f.id, nombre: s.f.nombre, valor: Math.round(s.f.reputacion * 100) / 100 }))),
    ingresos: top(semana.map((s) => ({ id: s.f.id, nombre: s.f.nombre, valor: s.ingresos }))),
    clientes: top(semana.map((s) => ({ id: s.f.id, nombre: s.f.nombre, valor: s.clientes }))),
  };
}
