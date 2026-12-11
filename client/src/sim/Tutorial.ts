import type { EventoJuego } from './types';

/**
 * Fase 7: tutorial del primer día (GDD 17, «tutoriales»). Pasos sueltos que se
 * cumplen con los eventos del juego (en cualquier orden); la interfaz enseña
 * el primero que falte. Reglas puras para poder probarlas.
 */
export type PasoTutorial = { id: string; titulo: string; texto: string; tactil?: string };

export const PASOS_TUTORIAL: PasoTutorial[] = [
  { id: 'mover', titulo: 'Muévete por la cocina', texto: 'Anda con <kbd>WASD</kbd> o las flechas; <kbd>Shift</kbd> para correr.', tactil: 'Arrastra el joystick de la izquierda para andar.' },
  { id: 'coger', titulo: 'Coge un ingrediente', texto: 'Ponte delante de una nevera y pulsa <kbd>E</kbd>. Con <kbd>1</kbd>–<kbd>4</kbd> eliges cuál.', tactil: 'Ponte delante de una nevera y toca <b>Coger</b>; arriba eliges cuál.' },
  { id: 'cortar', titulo: 'Córtalo en la tabla', texto: 'Déjalo en una tabla con <kbd>E</kbd> y mantén <kbd>Espacio</kbd> hasta que esté cortado.', tactil: 'Déjalo en una tabla con <b>Coger</b> y mantén pulsado <b>Usar</b>.' },
  { id: 'emplatar', titulo: 'Emplata', texto: 'Coge un plato limpio y échale los ingredientes. Una ensalada es lechuga y tomate cortados.' },
  { id: 'abrir', titulo: 'Abre el restaurante', texto: 'Cuando quieras, pulsa <b>Abrir</b>: empiezan a llegar clientes.' },
  { id: 'nota', titulo: 'Toma nota', texto: 'Ve a la mesa de un cliente sentado y pulsa <kbd>E</kbd>: su pedido sale arriba como ticket.' },
  { id: 'servir', titulo: 'Sirve el plato', texto: 'Lleva el plato a su mesa antes de que se le acabe la paciencia (la barra del ticket).' },
  { id: 'cobrar', titulo: 'Cobra', texto: 'Cuando termine de comer, pulsa <kbd>E</kbd> en su mesa para cobrar. ¡La propina depende de lo rápido que fuiste!' },
  { id: 'gestion', titulo: 'Gestiona tu local', texto: 'Con <kbd>Tab</kbd> abres la gestión: mercado, menú y precios, personal y licencias.', tactil: 'Toca <b>Gestión</b> para el mercado, el menú, el personal y las licencias.' },
];

/** Qué paso cumple cada evento del juego. */
const POR_EVENTO: Partial<Record<EventoJuego['tipo'], string>> = {
  coger: 'coger',
  cortado: 'cortar',
  emplatar: 'emplatar',
  abierto: 'abrir',
  pedidoTomado: 'nota',
  servido: 'servir',
  cobrado: 'cobrar',
};

export type EstadoTutorial = { hechos: string[]; terminado: boolean };

export function tutorialNuevo(): EstadoTutorial {
  return { hechos: [], terminado: false };
}

/** Marca un paso (por id o por evento). Devuelve true si cambió algo. */
export function cumplir(t: EstadoTutorial, paso: string | EventoJuego): boolean {
  const id = typeof paso === 'string' ? paso : POR_EVENTO[paso.tipo];
  if (t.terminado || !id || t.hechos.includes(id) || !PASOS_TUTORIAL.some((p) => p.id === id)) return false;
  t.hechos.push(id);
  if (PASOS_TUTORIAL.every((p) => t.hechos.includes(p.id))) t.terminado = true;
  return true;
}

/** El primer paso que falta (o null si ya está todo). */
export function pasoActual(t: EstadoTutorial): PasoTutorial | null {
  if (t.terminado) return null;
  return PASOS_TUTORIAL.find((p) => !t.hechos.includes(p.id)) ?? null;
}
