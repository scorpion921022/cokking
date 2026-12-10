import type { FichaRestaurante } from './Almacen';
import { CIUDAD, cargarPartida } from './juego';

/** Lo que cualquiera ve de un restaurante desde la ciudad (cartel de la parcela). */
export type Parcela = {
  id: string;
  nombre: string;
  parcela: number;
  socios: string[];
  dia: number;
  reputacion: number;
  /** abierto (sirviendo), bar (turno de noche), preparando, cerrando (fin del día), cerrado (nadie dentro) o quiebra. */
  estado: 'abierto' | 'bar' | 'preparando' | 'cerrando' | 'cerrado' | 'quiebra';
  decoracion: number;
  ampliado: boolean;
  /** Fase 5: puestos anunciados en el tablón ("Se busca cocinero"). */
  seBusca: string[];
  /** Jugadores contratados. */
  empleados: string[];
};

const cache = new Map<string, { partida: string; datos: Omit<Parcela, 'estado' | 'seBusca' | 'empleados'> & { quebrado: boolean } }>();

function datos(f: FichaRestaurante) {
  const previo = cache.get(f.id);
  if (previo && previo.partida === f.partida) return previo.datos;
  const p = cargarPartida(f.partida);
  const d = {
    id: f.id,
    nombre: f.nombre,
    parcela: f.parcela ?? 0,
    socios: f.socios,
    dia: p.dia,
    reputacion: p.reputacion,
    decoracion: p.estado.decoracion.length,
    ampliado: p.ampliado,
    quebrado: p.estado.quebrado,
  };
  cache.set(f.id, { partida: f.partida, datos: d });
  return d;
}

export function resumenPublico(f: FichaRestaurante, estadoSala?: string, seBusca: string[] = []): Parcela {
  const { quebrado, ...d } = datos(f);
  const estado = quebrado ? 'quiebra' : ((estadoSala as Parcela['estado'] | undefined) ?? 'cerrado');
  return { ...d, socios: [...f.socios], estado, seBusca: [...new Set(seBusca)], empleados: (f.empleados ?? []).map((c) => c.nombre) };
}

/** Ficha pública: cartel, carta con precios y reseñas (GDD sección 6: las reseñas son públicas). */
export function fichaPublica(f: FichaRestaurante, estadoSala?: string, extra: { seBusca?: string[]; empleador?: { valoracion: number | null; valoraciones: number } } = {}) {
  const p = cargarPartida(f.partida);
  const comidas = p.estado.menu
    .map((m) => p.balance.recetas.find((r) => r.id === m.recetaId))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));
  return {
    ...resumenPublico(f, estadoSala, extra.seBusca),
    empleador: extra.empleador ?? { valoracion: null, valoraciones: 0 },
    carta: comidas.map((r) => ({ id: r.id, nombre: r.nombre, precio: p.precioMenu(r.id), bebida: Boolean((r as { bebida?: string }).bebida), deBar: Boolean((r as { deBar?: boolean }).deBar) })),
    resenas: p.estado.resenas.slice(-12).reverse(),
    margenCartera: CIUDAD.visita.margenCartera,
  };
}
