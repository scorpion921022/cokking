import { ajustarARejilla, motivoColocar, piezas as piezasLocal, type Colocacion, type EstadoLocal } from './Colocacion';
import { createSeededRandom } from '../utils/random';
import { Inventario } from './Inventario';
import { Restaurant, type Modificadores } from './Restaurant';
import type { Balance, Empleado, Layout, Lote, PlatoMenu, Resena, RolEmpleado, TipoIngrediente } from './types';
import { TIPOS_INGREDIENTE } from './types';
import { cuotaLicencias, factorAlquiler, pesoResena } from './Antiabuso';

export const CLAVE_GUARDADO = 'fogones-partida-v1';

export type ResumenDia = {
  dia: number;
  atendidos: number;
  perdidos: number;
  ventas: number;
  propinas: number;
  compras: number;
  salarios: number;
  alquiler: number;
  /** Fase 7: cuota diaria de las licencias compradas. */
  cuotas?: number;
  electricidad: number;
  /** Fase 6: cócteles servidos y clientes del turno de noche. */
  cocteles?: number;
  clientesBar?: number;
  /** Fase 7 (logros): platos quemados servidos y platos servidos en menos de un minuto. */
  quemados?: number;
  rapidos?: number;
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
  version: 2;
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
  /** Fase 2: licencias compradas (ids). */
  licencias: string[];
  /** Nivel comprado de cada mejora (0 = básico). */
  mejoras: Record<string, number>;
  /** Decoración comprada (ids). */
  decoracion: string[];
  /** Local alquilado (id de balance.locales). */
  local: string;
  personal: Empleado[];
  /** Salarios del día pagados al despedir (se suman en el cierre). */
  finiquitos?: number;
  /** Mesas y decoración movidas en el modo edición (id → posición). */
  colocacion?: Colocacion;
  /** Fase 4: reputación de partida tras reabrir (más baja que la inicial). */
  reputacionBase?: number;
  /** Veces que se ha reabierto tras una quiebra. */
  reaperturas?: number;
  /** Fase 6: barra de bar comprada. */
  barra?: boolean;
};

type Licencia = Balance['licencias'][number];
type Mejora = { id: string; nombre: string; descripcion: string; niveles: { nombre: string; precio: number; valor: number; automatico?: boolean; propina?: number }[] };
type Local = Balance['locales'][number];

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
    const inventario = this.stockInicial(balance);
    return new Partida(balance, layout, {
      version: 2,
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
      licencias: [...p.licenciasIniciales],
      mejoras: {},
      decoracion: [],
      local: balance.locales[0].id,
      personal: [],
    });
  }

  private static stockInicial(balance: Balance): Lote[] {
    const inventario: Lote[] = [];
    const stock = balance.partida.stockInicial as Partial<Record<TipoIngrediente, number>>;
    for (const tipo of TIPOS_INGREDIENTE) {
      const n = stock[tipo] ?? 0;
      if (n > 0) inventario.push({ tipo, cantidad: n, caduca: this.caducidad(balance, tipo, 1) });
    }
    return inventario;
  }

  /**
   * Reabrir tras la quiebra (GDD sección 13) con el dinero ganado trabajando.
   * Se conservan licencias, mejoras, decoración y la colocación; se pierden la
   * reputación (vuelve a un valor bajo), el personal y el local grande.
   */
  reabrir(aporte: number, reputacion: number): void {
    const e = this.estado;
    if (!e.quebrado) throw new Error('El restaurante no está en quiebra');
    const p = this.balance.partida;
    e.quebrado = false;
    e.motivoQuiebra = null;
    e.caja = aporte;
    e.dia = 1;
    e.resenas = [];
    e.reputacionBase = reputacion;
    e.cierresNegativos = 0;
    e.comprasPendientes = 0;
    e.alquilerPrepagadoHasta = p.diasAlquilerPrepagado;
    e.personal = [];
    e.finiquitos = 0;
    e.local = this.balance.locales[0].id;
    e.barra = false;
    e.historial = [];
    e.reaperturas = (e.reaperturas ?? 0) + 1;
    e.menu = e.menu.filter((m) => this.recetaConLicencia(m.recetaId));
    this.inventario.lotes.splice(0, this.inventario.lotes.length, ...Partida.stockInicial(this.balance));
    this.jornada = null;
  }

  /** Último día útil de algo comprado el día `dia`. */
  static caducidad(balance: Balance, tipo: TipoIngrediente, dia: number): number {
    return dia + this.infoMercado(balance, tipo).caducidadDias - 1;
  }

  static infoMercado(balance: Balance, tipo: TipoIngrediente): { nombre: string; precioPaquete: number; caducidadDias: number } {
    return (balance.mercado.ingredientes as Record<string, { nombre: string; precioPaquete: number; caducidadDias: number }>)[tipo];
  }

  /** Caducidad de lo comprado hoy, con las neveras mejoradas para los frescos. */
  caducidadCompra(tipo: TipoIngrediente): number {
    const dias = Partida.infoMercado(this.balance, tipo).caducidadDias;
    const fresco = dias <= 4;
    return this.dia + dias - 1 + (fresco ? this.valorMejora('nevera', 0) : 0);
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
    const base = this.estado.reputacionBase ?? p.reputacionInicial;
    // Fase 7 (GDD 16): las reseñas de jugadores pesan menos y algunas no cuentan.
    const pesos = ultimas.map(pesoResena);
    const suma = ultimas.reduce((s, r, i) => s + r.estrellas * pesos[i], 0) + base * p.pesoReputacionInicial;
    const total = pesos.reduce((s, w) => s + w, 0) + p.pesoReputacionInicial;
    return Math.round((suma / total) * 100) / 100;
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
    this.inventario.meter(tipo, unidades, this.caducidadCompra(tipo));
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
      // Siempre tiene que quedar al menos un plato de comida.
      const esBebida = (id: string) => !!(this.balance.recetas.find((r) => r.id === id) as { bebida?: string } | undefined)?.bebida;
      if (!esBebida(recetaId) && menu.filter((m) => !esBebida(m.recetaId)).length <= 1) return false;
      menu.splice(i, 1);
    } else {
      if (!this.recetaConLicencia(recetaId)) return false;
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
      for (const c of receta.componentes as { tipo: string }[]) {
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
      mods: this.modificadores,
      ampliado: this.ampliado,
      personal: this.estado.personal,
      colocacion: this.estado.colocacion ?? {},
      barra: !!this.estado.barra,
    });
    return this.jornada;
  }

  /** Aplica a la jornada en curso lo comprado durante la preparación. */
  refrescarJornada(): void {
    const j = this.jornada;
    if (!j) return;
    j.ctx.mods = this.modificadores;
    j.ctx.ampliado = this.ampliado;
    j.ctx.personal = this.estado.personal;
    j.ctx.colocacion = this.estado.colocacion ?? {};
    j.ctx.barra = !!this.estado.barra;
    j.sincronizarLocal();
    j.plantilla.sincronizar();
  }

  /**
   * Fase 5: paga de la caja el sueldo de un empleado jugador. Cuenta como gasto
   * de salarios del día (igual que un finiquito: ya ha salido de la caja).
   */
  pagarSueldoJugador(importe: number): void {
    if (!(importe > 0)) return;
    this.estado.caja = Math.round((this.estado.caja - importe) * 100) / 100;
    this.estado.finiquitos = Math.round(((this.estado.finiquitos ?? 0) + importe) * 100) / 100;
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

    // Fase 7 (GDD 16, inflación): el alquiler sube con las semanas y las licencias pagan cuota.
    const alquiler = dia > e.alquilerPrepagadoHasta ? Math.round(this.local.alquiler * factorAlquiler(dia)) : 0;
    const cuotas = cuotaLicencias(e.licencias, this.balance.partida.licenciasIniciales);
    const fuegos = r.estaciones.filter((s) => s.tipo === 'plancha' || s.tipo === 'freidora' || s.tipo === 'olla').length;
    const luces = this.decoracionComprada().reduce((t, d) => t + d.luz, 0);
    const luzNoche = r.turnoNoche ? this.balance.bar.luzNoche : 0;
    const electricidad = Math.round((g.electricidadBase + g.electricidadPorFuego * fuegos + luces + luzNoche) * 100) / 100;
    const finiquitos = e.finiquitos ?? 0;
    e.finiquitos = 0;
    const salarios = e.personal.reduce((t, x) => t + x.salario, 0) + finiquitos;
    for (const x of e.personal) x.dias += 1;
    e.caja = Math.round((e.caja - alquiler - cuotas - electricidad - (salarios - finiquitos)) * 100) / 100;
    const compras = Math.round((e.comprasPendientes + r.stats.costeBebidas) * 100) / 100;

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
      Math.round((r.stats.ventas + r.stats.propinas - compras - alquiler - cuotas - electricidad - salarios) * 100) / 100;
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
    if (r.turnoNoche) {
      avisos.push(
        r.stats.clientesBar
          ? `Bar de noche: ${r.stats.clientesBar} cliente${r.stats.clientesBar > 1 ? 's' : ''} y ${Math.round(r.stats.ventasBar)} € (luz ${this.balance.bar.luzNoche} €)`
          : `El bar abrió de noche pero no atendió a nadie (luz ${this.balance.bar.luzNoche} €)`,
      );
    } else if (this.estado.barra && !r.bebidasBar.length) {
      avisos.push('El bar no abrió de noche: pon cerveza, vino o cócteles en el menú');
    }
    if (e.caja < 0) avisos.push(`Caja en negativo (${e.cierresNegativos}/${q.cierresNegativosSeguidos} antes de la quiebra)`);
    else if (e.caja < q.avisoCaja) avisos.push('Queda poco dinero en caja');
    if (dia + 1 === e.alquilerPrepagadoHasta + 1) avisos.push(`Desde mañana se paga alquiler: ${this.local.alquiler} € al día`);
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
      compras,
      salarios,
      alquiler,
      cuotas,
      electricidad,
      cocteles: r.stats.cocteles,
      quemados: r.stats.platosQuemados,
      rapidos: r.stats.rapidos,
      clientesBar: r.stats.clientesBar,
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
  // Gestión (fase 2): licencias, mejoras, decoración, local y personal.
  // Todo se compra con la cocina cerrada o en la preparación.

  get gestionAbierta(): boolean {
    return this.menuEditable;
  }

  private pagar(precio: number): ResultadoCompra {
    if (this.estado.quebrado) return { ok: false, motivo: 'El restaurante ha quebrado' };
    if (!this.gestionAbierta) return { ok: false, motivo: 'Solo se puede durante la preparación' };
    if (precio > this.estado.caja) return { ok: false, motivo: 'No hay dinero suficiente en caja' };
    this.estado.caja -= precio;
    return { ok: true, coste: precio };
  }

  get licencias(): Licencia[] {
    return this.balance.licencias;
  }

  tieneLicencia(id: string): boolean {
    return this.estado.licencias.includes(id);
  }

  recetaConLicencia(recetaId: string): boolean {
    return this.balance.licencias.some((l) => this.tieneLicencia(l.id) && (l.recetas as string[]).includes(recetaId));
  }

  /** Motivo por el que no se puede comprar la licencia, o null. */
  motivoLicencia(id: string): string | null {
    const l = this.balance.licencias.find((x) => x.id === id);
    if (!l) return 'Licencia desconocida';
    if (this.tieneLicencia(id)) return 'Ya la tienes';
    const falta = (l.requiere ?? []).find((x) => !this.tieneLicencia(x));
    if (falta) return `Antes necesitas la licencia de ${this.balance.licencias.find((x) => x.id === falta)?.nombre.toLowerCase() ?? falta}`;
    if (l.requiereBarra && !this.estado.barra) return 'Necesitas la barra de bar (pestaña Local)';
    if (this.reputacion < l.reputacion) return `Necesitas ${l.reputacion.toString().replace('.', ',')}★ de reputación`;
    return null;
  }

  comprarLicencia(id: string): ResultadoCompra {
    const motivo = this.motivoLicencia(id);
    if (motivo) return { ok: false, motivo };
    const l = this.balance.licencias.find((x) => x.id === id)!;
    const r = this.pagar(l.precio);
    if (r.ok) this.estado.licencias.push(id);
    return r;
  }

  get mejoras(): Mejora[] {
    return this.balance.mejoras as Mejora[];
  }

  nivelMejora(id: string): number {
    return this.estado.mejoras[id] ?? 0;
  }

  /** Valor del nivel comprado de una mejora, o `base` si no se ha comprado. */
  valorMejora(id: string, base: number): number {
    const n = this.nivelMejora(id);
    if (n === 0) return base;
    return this.mejoras.find((m) => m.id === id)!.niveles[n - 1].valor;
  }

  comprarMejora(id: string): ResultadoCompra {
    const m = this.mejoras.find((x) => x.id === id);
    if (!m) return { ok: false, motivo: 'Mejora desconocida' };
    const n = this.nivelMejora(id);
    if (n >= m.niveles.length) return { ok: false, motivo: 'Ya está al máximo' };
    const r = this.pagar(m.niveles[n].precio);
    if (r.ok) {
      this.estado.mejoras[id] = n + 1;
      this.refrescarJornada();
    }
    return r;
  }

  decoracionComprada(): Balance['decoracion'] {
    return this.balance.decoracion.filter((d) => this.estado.decoracion.includes(d.id));
  }

  get ambiente(): number {
    return this.decoracionComprada().reduce((t, d) => t + d.ambiente, 0);
  }

  comprarDecoracion(id: string): ResultadoCompra {
    const d = this.balance.decoracion.find((x) => x.id === id);
    if (!d) return { ok: false, motivo: 'Decoración desconocida' };
    if (this.estado.decoracion.includes(id)) return { ok: false, motivo: 'Ya la tienes' };
    const r = this.pagar(d.precio);
    if (r.ok) {
      this.estado.decoracion.push(id);
      this.refrescarJornada();
    }
    return r;
  }

  get modificadores(): Modificadores {
    const nivelFregadero = this.nivelMejora('fregadero');
    const fregadero = this.mejoras.find((m) => m.id === 'fregadero');
    const mobiliario = this.nivelMejora('mobiliario');
    const mueble = mobiliario ? this.mejoras.find((m) => m.id === 'mobiliario')!.niveles[mobiliario - 1] : null;
    return {
      corte: this.valorMejora('cuchillos', 1),
      coccion: this.valorMejora('fogones', 1),
      fregado: this.valorMejora('fregadero', 1),
      lavavajillas: !!(nivelFregadero && fregadero?.niveles[nivelFregadero - 1].automatico),
      paciencia: mueble?.valor ?? 0,
      propina: mueble?.propina ?? 0,
      ambiente: this.ambiente,
    };
  }

  get local(): Local {
    return this.balance.locales.find((l) => l.id === this.estado.local) ?? this.balance.locales[0];
  }

  get ampliado(): boolean {
    return this.local.id !== this.balance.locales[0].id;
  }

  /** Siguiente local al que se puede ampliar, si lo hay. */
  get siguienteLocal(): Local | null {
    const i = this.balance.locales.findIndex((l) => l.id === this.local.id);
    return this.balance.locales[i + 1] ?? null;
  }

  ampliar(): ResultadoCompra {
    const sig = this.siguienteLocal;
    if (!sig) return { ok: false, motivo: 'Ya tienes el local más grande' };
    if (this.reputacion < sig.reputacion) return { ok: false, motivo: `Necesitas ${sig.reputacion}★ de reputación` };
    const r = this.pagar(sig.precio);
    if (r.ok) {
      this.estado.local = sig.id;
      this.refrescarJornada();
    }
    return r;
  }

  // ---------------------------------------------------------------------------
  // Fase 6: barra de bar

  get tieneBarra(): boolean {
    return !!this.estado.barra;
  }

  /** Motivo por el que no se puede comprar la barra, o null. */
  motivoBarra(): string | null {
    if (this.estado.barra) return 'Ya tienes la barra';
    const cfg = this.balance.bar;
    const orden = this.balance.locales.map((l) => l.id);
    if (orden.indexOf(this.local.id) < orden.indexOf(cfg.local)) {
      return `Necesitas el ${this.balance.locales.find((l) => l.id === cfg.local)?.nombre.toLowerCase() ?? 'local mediano'}`;
    }
    return null;
  }

  comprarBarra(): ResultadoCompra {
    const motivo = this.motivoBarra();
    if (motivo) return { ok: false, motivo };
    const r = this.pagar(this.balance.bar.precio);
    if (r.ok) {
      this.estado.barra = true;
      this.refrescarJornada();
    }
    return r;
  }

  // ---------------------------------------------------------------------------
  // Modo edición del local

  get estadoLocal(): EstadoLocal {
    return { ampliado: this.ampliado, decoracion: this.estado.decoracion, colocacion: this.estado.colocacion ?? {} };
  }

  /** Mesas y decoración del local, con su posición y si se pueden mover. */
  piezas(): ReturnType<typeof piezasLocal> {
    return piezasLocal(this.layout, this.estadoLocal);
  }

  motivoColocar(id: string, x: number, z: number): string | null {
    if (!this.gestionAbierta) return 'Los muebles se mueven durante la preparación';
    return motivoColocar(this.layout, this.estadoLocal, id, ajustarARejilla(x), ajustarARejilla(z));
  }

  /** Mueve una mesa o pieza de decoración (gratis, solo en la preparación). */
  moverPieza(id: string, x: number, z: number): ResultadoCompra {
    const motivo = this.motivoColocar(id, x, z);
    if (motivo) return { ok: false, motivo };
    this.estado.colocacion = { ...(this.estado.colocacion ?? {}), [id]: { x: ajustarARejilla(x), z: ajustarARejilla(z) } };
    this.refrescarJornada();
    return { ok: true, coste: 0 };
  }

  /** Vuelve a poner todo como venía. */
  restablecerColocacion(): void {
    if (!this.gestionAbierta) return;
    this.estado.colocacion = {};
    this.refrescarJornada();
  }

  /** Candidatos del tablón de empleo de hoy (deterministas por semilla y día). */
  candidatos(): Empleado[] {
    const cfg = this.balance.personal;
    const rng = createSeededRandom(this.estado.semilla * 7 + this.dia * 104729);
    const lista: Empleado[] = [];
    const colores = [0x2b3a4a, 0x7a3b5e, 0x3d6b4f, 0x8a5a2b, 0x4a4f8a, 0x6b2f2f];
    // El bartender solo se presenta si hay barra (y así no cambian los candidatos de siempre).
    const roles = cfg.roles.filter((r) => !r.requiereBarra || this.estado.barra);
    for (let i = 0; i < cfg.maxCandidatos; i += 1) {
      const rol = roles[Math.floor(rng() * roles.length)];
      const velocidad = Math.round((1 + (rng() * 2 - 1) * cfg.variacion) * 100) / 100;
      const destreza = Math.round((1 + (rng() * 2 - 1) * cfg.variacion) * 100) / 100;
      const salario = Math.round(rol.salarioBase * (velocidad + destreza) / 2);
      lista.push({
        id: `d${this.dia}-${i}`,
        nombre: cfg.nombres[Math.floor(rng() * cfg.nombres.length)],
        rol: rol.id as RolEmpleado,
        velocidad,
        destreza,
        salario,
        dias: 0,
        color: colores[Math.floor(rng() * colores.length)],
      });
    }
    return lista.filter((c) => !this.estado.personal.some((e) => e.id === c.id));
  }

  contratar(id: string): ResultadoCompra {
    if (!this.gestionAbierta) return { ok: false, motivo: 'Solo se contrata durante la preparación' };
    if (this.estado.personal.length >= this.local.maxPersonal) {
      return { ok: false, motivo: `En este local caben ${this.local.maxPersonal} empleados: amplía para contratar más` };
    }
    const c = this.candidatos().find((x) => x.id === id);
    if (!c) return { ok: false, motivo: 'Ese candidato ya no está' };
    this.estado.personal.push(c);
    this.refrescarJornada();
    return { ok: true, coste: 0 };
  }

  /** Despedir: se le paga el día en curso. */
  despedir(id: string): ResultadoCompra {
    if (!this.gestionAbierta) return { ok: false, motivo: 'Solo se despide durante la preparación' };
    const i = this.estado.personal.findIndex((e) => e.id === id);
    if (i < 0) return { ok: false, motivo: 'No trabaja aquí' };
    const [e] = this.estado.personal.splice(i, 1);
    this.estado.caja -= e.salario;
    this.estado.finiquitos = (this.estado.finiquitos ?? 0) + e.salario;
    this.refrescarJornada();
    return { ok: true, coste: e.salario };
  }

  /** Partidas de la fase 1: se les da la licencia de lo que ya tenían en el menú. */
  private static migrarV1(balance: Balance, estado: EstadoPartida): void {
    const menu = estado.menu.map((m) => m.recetaId);
    estado.licencias = balance.licencias.filter((l) => l.precio === 0 || (l.recetas as string[]).some((r) => menu.includes(r))).map((l) => l.id);
    estado.mejoras = {};
    estado.decoracion = [];
    estado.local = balance.locales[0].id;
    estado.personal = [];
    for (const h of estado.historial) h.salarios ??= 0;
    estado.version = 2;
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
      if (typeof estado?.dia !== 'number' || !Array.isArray(estado.inventario)) return null;
      if ((estado.version as number) === 1) Partida.migrarV1(balance, estado);
      if (estado.version !== 2) return null;
      return new Partida(balance, layout, estado);
    } catch {
      return null;
    }
  }
}
