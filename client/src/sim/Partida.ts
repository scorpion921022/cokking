import { createSeededRandom } from '../utils/random';
import { Inventario } from './Inventario';
import { Restaurant } from './Restaurant';
import type { Balance, Layout, Lote, PlatoMenu, Resena, TipoIngrediente } from './types';
import { TIPOS_INGREDIENTE } from './types';

export const CLAVE_GUARDADO = 'fogones-partida-v1';

export type ResumenDia = {
  dia: number;
  atendidos: number;
  perdidos: number;
  ventas: number;
  propinas: number;
  compras: number;
  alquiler: number;
  electricidad: number;
  /** Unidades que quedaron en cocina al cerrar. */
  desperdicio: number;
  /** Unidades de stock retiradas por caducar. */
  caducados: number;
  /** Valor (€) de desperdicio + caducados. */
  valorPerdido: number;
  beneficio: number;
  cajaFinal: number;
  reputacionAntes: number;
  reputacionDespues: number;
  resenas: Resena[];
  avisos: string[];
  quiebra: boolean;
  motivoQuiebra: string | null;
};

export type EstadoPartida = {
  version: 1;
  semilla: number;
  /** Día que se va a jugar (o que se está jugando). */
  dia: number;
  caja: number;
  resenas: Resena[];
  inventario: Lote[];
  menu: PlatoMenu[];
  /** Compras hechas desde el último cierre. */
  comprasPendientes: number;
  cierresNegativos: number;
  alquilerPrepagadoHasta: number;
  quebrado: boolean;
  motivoQuiebra: string | null;
  historial: ResumenDia[];
};

export type ResultadoCompra = { ok: true; coste: number } | { ok: false; motivo: string };

/**
 * Una partida de un jugador: días encadenados, caja, stock, menú y reputación.
 * Todo el estado vive en `estado`, que es JSON puro y se guarda tal cual.
 */
export class Partida {
  readonly inventario: Inventario;
  jornada: Restaurant | null = null;

  constructor(
    readonly balance: Balance,
    readonly layout: Layout,
    readonly estado: EstadoPartida,
  ) {
    this.inventario = new Inventario(estado.inventario);
  }

  static nueva(balance: Balance, layout: Layout, semilla: number): Partida {
    const p = balance.partida;
    const inventario: Lote[] = [];
    const stock = p.stockInicial as Partial<Record<TipoIngrediente, number>>;
    for (const tipo of TIPOS_INGREDIENTE) {
      const n = stock[tipo] ?? 0;
      if (n > 0) inventario.push({ tipo, cantidad: n, caduca: this.caducidad(balance, tipo, 1) });
    }
    return new Partida(balance, layout, {
      version: 1,
      semilla,
      dia: 1,
      caja: p.cajaInicial,
      resenas: [],
      inventario,
      menu: p.menuInicial.map((recetaId) => ({ recetaId, factor: 1 })),
      comprasPendientes: 0,
      cierresNegativos: 0,
      alquilerPrepagadoHasta: p.diasAlquilerPrepagado,
      quebrado: false,
      motivoQuiebra: null,
      historial: [],
    });
  }

  /** Último día útil de algo comprado el día `dia`. */
  static caducidad(balance: Balance, tipo: TipoIngrediente, dia: number): number {
    return dia + this.infoMercado(balance, tipo).caducidadDias - 1;
  }

  static infoMercado(balance: Balance, tipo: TipoIngrediente): { nombre: string; precioPaquete: number; caducidadDias: number } {
    return (balance.mercado.ingredientes as Record<string, { nombre: string; precioPaquete: number; caducidadDias: number }>)[tipo];
  }

  get dia(): number {
    return this.estado.dia;
  }

  get caja(): number {
    return this.estado.caja;
  }

  /** Reputación 1–5: media de las últimas reseñas con un peso inicial de 3★. */
  get reputacion(): number {
    const p = this.balance.partida;
    const ultimas = this.estado.resenas.slice(-p.resenasParaReputacion);
    const suma = ultimas.reduce((s, r) => s + r.estrellas, 0) + p.reputacionInicial * p.pesoReputacionInicial;
    return Math.round((suma / (ultimas.length + p.pesoReputacionInicial)) * 100) / 100;
  }

  // ---------------------------------------------------------------------------
  // Mercado

  /** Precio de un paquete hoy (variación diaria determinista). */
  precioPaquete(tipo: TipoIngrediente, urgente = false): number {
    const m = this.balance.mercado;
    const base = Partida.infoMercado(this.balance, tipo).precioPaquete;
    const rng = createSeededRandom(this.estado.semilla * 131 + this.dia * 977 + TIPOS_INGREDIENTE.indexOf(tipo) * 31);
    const variacion = 1 + (rng() * 2 - 1) * m.variacionPrecio;
    const precio = Math.max(1, Math.round(base * variacion));
    return urgente ? Math.max(precio + 1, Math.round(precio * (1 + m.recargoUrgente))) : precio;
  }

  /** ¿La compra es urgente? (durante el servicio lleva recargo). */
  get compraUrgente(): boolean {
    return this.jornada !== null && this.jornada.fase !== 'preparacion' && !this.jornada.terminada;
  }

  comprar(tipo: TipoIngrediente, paquetes = 1): ResultadoCompra {
    if (this.estado.quebrado) return { ok: false, motivo: 'El restaurante ha quebrado' };
    if (paquetes <= 0) return { ok: false, motivo: 'Cantidad no válida' };
    const coste = this.precioPaquete(tipo, this.compraUrgente) * paquetes;
    if (coste > this.estado.caja) return { ok: false, motivo: 'No hay dinero suficiente en caja' };
    this.estado.caja -= coste;
    this.estado.comprasPendientes += coste;
    const unidades = this.balance.mercado.unidadesPorPaquete * paquetes;
    this.inventario.meter(tipo, unidades, Partida.caducidad(this.balance, tipo, this.dia));
    return { ok: true, coste };
  }

  // ---------------------------------------------------------------------------
  // Menú

  /** El menú solo se cambia con la cocina cerrada o en preparación. */
  get menuEditable(): boolean {
    return this.jornada === null || this.jornada.fase === 'preparacion';
  }

  alternarReceta(recetaId: string): boolean {
    if (!this.menuEditable) return false;
    const menu = this.estado.menu;
    const i = menu.findIndex((m) => m.recetaId === recetaId);
    if (i >= 0) {
      if (menu.length <= 1) return false;
      menu.splice(i, 1);
    } else {
      if (!this.balance.recetas.some((r) => r.id === recetaId)) return false;
      menu.push({ recetaId, factor: 1 });
    }
    return true;
  }

  /** Sube o baja el precio de un plato un paso (±10 %), dentro de los límites. */
  cambiarPrecio(recetaId: string, pasos: number): boolean {
    if (!this.menuEditable) return false;
    const plato = this.estado.menu.find((m) => m.recetaId === recetaId);
    if (!plato) return false;
    const p = this.balance.precios;
    const factor = Math.round((plato.factor + pasos * p.paso) * 100) / 100;
    if (factor < p.factorMin - 1e-9 || factor > p.factorMax + 1e-9) return false;
    plato.factor = factor;
    return true;
  }

  precioMenu(recetaId: string): number {
    const receta = this.balance.recetas.find((r) => r.id === recetaId)!;
    const factor = this.estado.menu.find((m) => m.recetaId === recetaId)?.factor ?? 1;
    return Math.round(receta.precio * factor);
  }

  /** Ingredientes del menú sin stock suficiente para al menos un plato. */
  faltantes(): TipoIngrediente[] {
    const faltan = new Set<TipoIngrediente>();
    for (const m of this.estado.menu) {
      const receta = this.balance.recetas.find((r) => r.id === m.recetaId)!;
      for (const c of receta.componentes) {
        if (this.inventario.cantidad(c.tipo as TipoIngrediente) === 0) faltan.add(c.tipo as TipoIngrediente);
      }
    }
    return [...faltan];
  }

  // ---------------------------------------------------------------------------
  // Días

  empezarDia(): Restaurant {
    if (this.estado.quebrado) throw new Error('La partida ha terminado');
    const rng = createSeededRandom(this.estado.semilla + this.dia * 7919);
    this.jornada = new Restaurant(this.balance, this.layout, rng, {
      dia: this.dia,
      menu: this.estado.menu,
      inventario: this.inventario,
      cuenta: this.estado,
      reputacion: this.reputacion,
    });
    return this.jornada;
  }

  /** Cierra la jornada terminada: gastos, caducidad, reputación y quiebra. */
  cerrarDia(): ResumenDia {
    const r = this.jornada;
    if (!r || !r.terminada) throw new Error('La jornada no ha terminado');
    const e = this.estado;
    const g = this.balance.gastos;
    const q = this.balance.quiebra;
    const dia = e.dia;
    const reputacionAntes = this.reputacion;

    const alquiler = dia > e.alquilerPrepagadoHasta ? g.alquilerDiario : 0;
    const fuegos = r.estaciones.filter((s) => s.tipo === 'plancha' || s.tipo === 'freidora' || s.tipo === 'olla').length;
    const electricidad = Math.round((g.electricidadBase + g.electricidadPorFuego * fuegos) * 100) / 100;
    e.caja = Math.round((e.caja - alquiler - electricidad) * 100) / 100;

    const valorUnidad = (tipo: TipoIngrediente) =>
      Partida.infoMercado(this.balance, tipo).precioPaquete / this.balance.mercado.unidadesPorPaquete;
    const sobrantes = r.sobrantes();
    const caducados = this.inventario.retirarCaducados(dia + 1);
    const valorPerdido =
      Math.round(
        (sobrantes.reduce((s, i) => s + valorUnidad(i.tipo), 0) +
          caducados.reduce((s, l) => s + valorUnidad(l.tipo) * l.cantidad, 0)) *
          100,
      ) / 100;

    e.resenas.push(...r.resenas);
    const beneficio =
      Math.round((r.stats.ventas + r.stats.propinas - e.comprasPendientes - alquiler - electricidad) * 100) / 100;
    e.cierresNegativos = e.caja < 0 ? e.cierresNegativos + 1 : 0;

    const reputacionDespues = this.reputacion;
    let motivoQuiebra: string | null = null;
    if (e.cierresNegativos >= q.cierresNegativosSeguidos) {
      motivoQuiebra = `La caja cerró en negativo ${q.cierresNegativosSeguidos} días seguidos`;
    } else if (e.resenas.length >= q.resenasMinimas && reputacionDespues < q.reputacionMinima) {
      motivoQuiebra = 'La reputación se hundió hasta 1 estrella';
    }

    const avisos: string[] = [];
    const caducadosUnidades = caducados.reduce((s, l) => s + l.cantidad, 0);
    if (caducadosUnidades > 0) avisos.push(`Se han tirado ${caducadosUnidades} ingredientes caducados`);
    if (sobrantes.length > 0) avisos.push(`Quedaron ${sobrantes.length} ingredientes sin usar en la cocina`);
    if (e.caja < 0) avisos.push(`Caja en negativo (${e.cierresNegativos}/${q.cierresNegativosSeguidos} antes de la quiebra)`);
    else if (e.caja < q.avisoCaja) avisos.push('Queda poco dinero en caja');
    if (dia + 1 === e.alquilerPrepagadoHasta + 1) avisos.push(`Desde mañana se paga alquiler: ${g.alquilerDiario} € al día`);
    const caducanManana = this.inventario.caducanHoy(dia + 1);
    if (caducanManana.length) {
      avisos.push(`Caduca mañana: ${caducanManana.map((c) => `${c.cantidad} ${Partida.infoMercado(this.balance, c.tipo).nombre.toLowerCase()}`).join(', ')}`);
    }

    const resumen: ResumenDia = {
      dia,
      atendidos: r.stats.atendidos,
      perdidos: r.stats.perdidos,
      ventas: r.stats.ventas,
      propinas: r.stats.propinas,
      compras: e.comprasPendientes,
      alquiler,
      electricidad,
      desperdicio: sobrantes.length,
      caducados: caducadosUnidades,
      valorPerdido,
      beneficio,
      cajaFinal: e.caja,
      reputacionAntes,
      reputacionDespues,
      resenas: [...r.resenas],
      avisos,
      quiebra: motivoQuiebra !== null,
      motivoQuiebra,
    };

    e.historial.push(resumen);
    if (e.historial.length > 30) e.historial.shift();
    e.comprasPendientes = 0;
    e.dia += 1;
    if (motivoQuiebra) {
      e.quebrado = true;
      e.motivoQuiebra = motivoQuiebra;
    }
    this.jornada = null;
    return resumen;
  }

  // ---------------------------------------------------------------------------
  // Guardado

  serializar(): string {
    return JSON.stringify(this.estado);
  }

  static cargar(balance: Balance, layout: Layout, json: string | null): Partida | null {
    if (!json) return null;
    try {
      const estado = JSON.parse(json) as EstadoPartida;
      if (estado?.version !== 1 || typeof estado.dia !== 'number' || !Array.isArray(estado.inventario)) return null;
      return new Partida(balance, layout, estado);
    } catch {
      return null;
    }
  }
}
