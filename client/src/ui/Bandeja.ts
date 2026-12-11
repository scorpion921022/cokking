import type { Aviso } from './Hud';

/** Un aviso guardado en la bandeja (campana). */
export type EntradaBandeja = { texto: string; nivel: Aviso; t: number; leido: boolean };

const CLAVE = 'fogones-bandeja';
const MAX = 40;

/**
 * Fase 7 (GDD 14): bandeja de notificaciones. Guarda los avisos importantes
 * (urgentes, logros y lo que llega del servidor) para leerlos después, y
 * cuenta los no leídos para la campana.
 */
export class Bandeja {
  entradas: EntradaBandeja[] = [];
  private readonly oyentes = new Set<() => void>();

  constructor(private readonly guardar = true) {
    if (!guardar) return;
    try {
      const x = JSON.parse(localStorage.getItem(CLAVE) ?? '[]') as EntradaBandeja[];
      if (Array.isArray(x)) this.entradas = x.slice(0, MAX);
    } catch {
      this.entradas = [];
    }
  }

  get noLeidos(): number {
    return this.entradas.filter((e) => !e.leido).length;
  }

  anotar(texto: string, nivel: Aviso): void {
    this.entradas.unshift({ texto, nivel, t: Date.now(), leido: false });
    this.entradas.length = Math.min(this.entradas.length, MAX);
    this.cambio();
  }

  marcarLeidos(): void {
    if (!this.noLeidos) return;
    for (const e of this.entradas) e.leido = true;
    this.cambio();
  }

  vaciar(): void {
    this.entradas = [];
    this.cambio();
  }

  alCambiar(f: () => void): void {
    this.oyentes.add(f);
  }

  private cambio(): void {
    if (this.guardar) {
      try {
        localStorage.setItem(CLAVE, JSON.stringify(this.entradas));
      } catch {
        // Sin almacenamiento (modo privado): la bandeja vive solo en memoria.
      }
    }
    for (const f of this.oyentes) f();
  }
}
