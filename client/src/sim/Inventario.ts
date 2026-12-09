import type { Lote, TipoIngrediente } from './types';

/**
 * Stock del restaurante en lotes con fecha de caducidad. Siempre se consume el
 * lote que caduca antes (FIFO por caducidad). Trabaja sobre el array del estado
 * de la partida para que se guarde tal cual.
 */
export class Inventario {
  constructor(readonly lotes: Lote[]) {}

  cantidad(tipo: TipoIngrediente): number {
    let n = 0;
    for (const l of this.lotes) if (l.tipo === tipo) n += l.cantidad;
    return n;
  }

  /** Saca una unidad. Devuelve su día de caducidad, o null si no hay. */
  sacar(tipo: TipoIngrediente): number | null {
    let mejor: Lote | null = null;
    for (const l of this.lotes) {
      if (l.tipo === tipo && l.cantidad > 0 && (!mejor || l.caduca < mejor.caduca)) mejor = l;
    }
    if (!mejor) return null;
    mejor.cantidad -= 1;
    const caduca = mejor.caduca;
    if (mejor.cantidad === 0) this.lotes.splice(this.lotes.indexOf(mejor), 1);
    return caduca;
  }

  meter(tipo: TipoIngrediente, cantidad: number, caduca: number): void {
    if (cantidad <= 0) return;
    const lote = this.lotes.find((l) => l.tipo === tipo && l.caduca === caduca);
    if (lote) lote.cantidad += cantidad;
    else this.lotes.push({ tipo, cantidad, caduca });
  }

  /** Retira los lotes cuyo último día útil es anterior a `dia`. */
  retirarCaducados(dia: number): Lote[] {
    const caducados = this.lotes.filter((l) => l.caduca < dia);
    for (const l of caducados) this.lotes.splice(this.lotes.indexOf(l), 1);
    return caducados;
  }

  /** Unidades que caducan al terminar `dia` (para avisar). */
  caducanHoy(dia: number): { tipo: TipoIngrediente; cantidad: number }[] {
    const mapa = new Map<TipoIngrediente, number>();
    for (const l of this.lotes) if (l.caduca === dia) mapa.set(l.tipo, (mapa.get(l.tipo) ?? 0) + l.cantidad);
    return [...mapa].map(([tipo, cantidad]) => ({ tipo, cantidad }));
  }
}
