import antiabusoJson from '../config/antiabuso.json';
import type { Resena } from './types';

/**
 * Fase 7 · Equilibrio y antiabuso (GDD 16). Reglas puras que usan la partida,
 * la sala y el servidor.
 */
export const ANTIABUSO = antiabusoJson;

/** Cuánto pesa una reseña en la reputación (1 la de un cliente bot). */
export function pesoResena(r: Resena): number {
  if (r.sinPeso) return 0;
  if (!r.jugador) return 1;
  // Protección del novato: los primeros días las reseñas de jugadores no afectan.
  if (r.dia <= ANTIABUSO.resenas.diasNovato) return 0;
  return ANTIABUSO.resenas.pesoJugador;
}

/** Por qué una reseña de este jugador no contaría hoy (o null si cuenta). */
export function motivoResenaSinPeso(resenas: Resena[], jugador: string, dia: number): string | null {
  const clave = jugador.toLowerCase();
  const reciente = resenas.some((r) => r.jugador?.toLowerCase() === clave && !r.sinPeso && dia - r.dia < ANTIABUSO.resenas.diasEntreResenas);
  if (reciente) return `Ya reseñaste aquí hace menos de ${ANTIABUSO.resenas.diasEntreResenas} días: esta reseña no cuenta`;
  if (dia <= ANTIABUSO.resenas.diasNovato) return 'Restaurante recién abierto: las reseñas de jugadores aún no cuentan';
  return null;
}

/** Alquiler del día: sube un poco cada semana de juego, con tope. */
export function factorAlquiler(dia: number): number {
  const e = ANTIABUSO.economia;
  return Math.min(e.alquilerMaximo, 1 + e.subidaAlquilerSemanal * Math.floor((Math.max(1, dia) - 1) / 7));
}

/** Cuota diaria por las licencias compradas (las iniciales no pagan). */
export function cuotaLicencias(licencias: string[], iniciales: string[]): number {
  return licencias.filter((l) => !iniciales.includes(l)).length * ANTIABUSO.economia.cuotaLicencia;
}
