// Reglas compartidas con el cliente: el servidor usa exactamente la misma simulación.
import balanceJson from '../../client/src/config/balance.json';
import layoutJson from '../../client/src/config/layout.json';
import { Partida } from '../../client/src/sim/Partida';
import type { Balance, Layout } from '../../client/src/sim/types';

export const balance = balanceJson as Balance;
export const layout = layoutJson as Layout;

export function partidaNueva(): Partida {
  return Partida.nueva(structuredClone(balance), layout, Math.floor(Math.random() * 1e9));
}

export function cargarPartida(json: string): Partida {
  const p = Partida.cargar(structuredClone(balance), layout, json);
  if (!p) throw new Error('Partida guardada ilegible');
  return p;
}

export { Partida };
export { CIUDAD, limitesCiudad, partidaTrabajo, type Trabajo } from '../../client/src/sim/Ciudad';
export { Sala, type Intencion } from '../../client/src/sim/Sala';
