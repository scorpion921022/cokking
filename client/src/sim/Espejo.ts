import type { Partida } from './Partida';
import type { Restaurant } from './Restaurant';
import type { Bot } from './Personal';
import type { Instantanea } from './Sala';
import type { Cliente } from './types';

/**
 * Cliente en equipo: la partida y la jornada locales son un espejo de las del
 * servidor. Se rellenan con sus instantáneas y nunca avanzan por sí solas, así
 * la vista y la interfaz leen lo mismo que en una partida en solitario.
 */

/** Copia `nuevo` dentro de `viejo` conservando las referencias de arrays y objetos raíz. */
function volcar<T extends object>(viejo: T, nuevo: T): void {
  for (const [k, v] of Object.entries(nuevo)) {
    const actual = (viejo as Record<string, unknown>)[k];
    if (Array.isArray(actual) && Array.isArray(v)) actual.splice(0, actual.length, ...v);
    else (viejo as Record<string, unknown>)[k] = v;
  }
}

/** Aplica el estado de la partida. Devuelve true si cambió de día (hay que montar otra jornada). */
export function aplicarPartida(p: Partida, estado: Partida['estado']): boolean {
  const otroDia = estado.dia !== p.estado.dia;
  volcar(p.estado, estado);
  if (!otroDia) p.refrescarJornada();
  return otroDia;
}

/** Aplica a la jornada espejo lo que trae la instantánea. `yo` es la sesión de este jugador. */
export function aplicarJornada(r: Restaurant, s: Instantanea, yo: string): void {
  if (s.jornada) {
    r.fase = s.jornada.fase;
    r.tiempo = s.jornada.tiempo;
    r.tiempoFase = s.jornada.tiempoFase;
    r.turnoNoche = !!s.jornada.noche;
    if (s.jornada.stats) Object.assign(r.stats, s.jornada.stats);
    r.resenas.splice(0, r.resenas.length, ...s.jornada.resenas);
  }
  if (s.estaciones?.length) {
    for (const nueva of s.estaciones) {
      const e = r.estacion(nueva.id);
      if (e) Object.assign(e, nueva);
    }
  }
  if (s.mesas?.length) {
    for (const nueva of s.mesas) {
      const m = r.mesa(nueva.id);
      if (m) Object.assign(m, nueva);
      else r.mesas.push(nueva);
    }
  }
  if (s.clientes) {
    const tipos = r.balance.clientes.tipos;
    const clientes = s.clientes.map((c) => ({ ...c, tipo: tipos.find((t) => t.id === c.tipo) ?? tipos[0] }) as Cliente);
    r.clientes.splice(0, r.clientes.length, ...clientes);
  }
  if (s.bots) {
    const bots = s.bots.map(
      (b) => ({ ...b, bot: true, ruta: [], plan: [], reservas: [], espera: 0, bloqueo: 0 }) as unknown as Bot,
    );
    r.plantilla.bots.splice(0, r.plantilla.bots.length, ...bots);
  }
  if (s.jugadores) {
    const yoMismo = s.jugadores.find((j) => j.id === yo);
    r.jugador.mano = yoMismo?.mano ?? null;
    r.otrosActores = s.jugadores.filter((j) => j.id !== yo).map((j) => ({ mano: j.mano, id: j.id }));
  }
}
