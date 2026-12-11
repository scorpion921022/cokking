import { posicionMesa, type Colocacion } from './Colocacion';
import type { Inventario } from './Inventario';
import { Plantilla } from './Personal';
import { LOGROS } from './Logros';
import { costeBotella, licuadoAguado, motivoNoListo, nombreBotella, nuevaCopa, penalizacionCoctel, recetaDelCoctel } from './Bar';
import {
  ESTADOS_COCINADOS,
  NOMBRE_INGREDIENTE,
  nuevoIngrediente,
  nuevoPlato,
  platoQuemado,
  procesoDeCorte,
  puedeEmplatar,
  recetaDelPlato,
} from './items';
import type {
  Balance,
  Bebida,
  Cliente,
  Coctel,
  Empleado,
  Estacion,
  EventoJuego,
  Ingrediente,
  Layout,
  Mesa,
  Objeto,
  Plato,
  PlatoMenu,
  Proceso,
  Receta,
  Resena,
  TipoCliente,
  TipoEstacion,
  TipoIngrediente,
} from './types';

/** `noche`: turno de bar (fase 6), después del servicio, solo con clientes de bar. */
export type FaseJornada = 'preparacion' | 'servicio' | 'ultimos' | 'noche' | 'cerrado';

/** Efecto de mejoras, mobiliario y decoración (GDD sección 9). */
export type Modificadores = {
  /** Multiplicador de velocidad de corte. */
  corte: number;
  /** Multiplicador de velocidad de cocción (no del punto de quemado). */
  coccion: number;
  /** Multiplicador de velocidad de fregado. */
  fregado: number;
  /** El fregadero friega solo. */
  lavavajillas: boolean;
  /** Paciencia extra del mobiliario (0,05 = +5 %). */
  paciencia: number;
  /** Propina extra del mobiliario. */
  propina: number;
  /** Puntos de ambiente por decoración. */
  ambiente: number;
};

export const SIN_MEJORAS: Modificadores = { corte: 1, coccion: 1, fregado: 1, lavavajillas: false, paciencia: 0, propina: 0, ambiente: 0 };

/** Lo que la partida le presta a la jornada: día, menú, stock, caja, local y personal. */
export type ContextoJornada = {
  dia: number;
  menu: PlatoMenu[];
  inventario: Inventario;
  /** Caja compartida con la partida (se modifica en vivo). */
  cuenta: { caja: number };
  reputacion: number;
  mods?: Modificadores;
  ampliado?: boolean;
  personal?: Empleado[];
  /** Mesas movidas en el modo edición. */
  colocacion?: Colocacion;
  /** Fase 6: barra de bar comprada (sala del bar, taburetes y turno de noche). */
  barra?: boolean;
};

/** Quien tiene las manos: el jugador o un empleado bot. */
export type Actor = { mano: Objeto | null; bot?: boolean; /** Jugador en línea (sesión) que actúa. */ id?: string };

export type Estadisticas = {
  atendidos: number;
  perdidos: number;
  ventas: number;
  propinas: number;
  platosQuemados: number;
  incendios: number;
  /** Lo que costaron las bebidas servidas (se paga al sacarlas). */
  costeBebidas: number;
  /** Fase 6: cócteles servidos hoy. */
  cocteles: number;
  /** Fase 6: clientes del turno de noche que pagaron. */
  clientesBar: number;
  /** Fase 6: ventas + propinas del turno de noche. */
  ventasBar: number;
  /** Fase 7: platos servidos en menos de `segundosRapido` desde que se tomó nota. */
  rapidos: number;
};

const COLORES_CAMISA = [0x3f7fbf, 0xc44d58, 0x5a9e6f, 0xe0a13a, 0x8a5bb5, 0x2f9c9c, 0xd16b9e, 0x6b6b6b];

/**
 * Simulación de una jornada (preparación, servicio y últimos clientes).
 * Determinista dado el mismo RNG y la misma secuencia de llamadas: la capa
 * visual solo lee el estado y envía intenciones (interactuar, usar, tomarDe).
 */
export class Restaurant {
  readonly estaciones: Estacion[];
  readonly clientes: Cliente[] = [];
  readonly recetas: Receta[];
  readonly procesos: Proceso[];
  readonly tiposCliente: TipoCliente[];
  /** Reseñas de hoy. */
  readonly resenas: Resena[] = [];
  readonly stats: Estadisticas = { atendidos: 0, perdidos: 0, ventas: 0, propinas: 0, platosQuemados: 0, incendios: 0, costeBebidas: 0, cocteles: 0, clientesBar: 0, ventasBar: 0, rapidos: 0 };
  readonly mesas: Mesa[] = [];
  readonly plantilla: Plantilla;
  readonly jugador: Actor = { mano: null };
  /** Otros jugadores humanos del local (multijugador): sus manos también cuentan. */
  otrosActores: Actor[] = [];
  /** Posición de los jugadores en el local (la pone la vista): los empleados les ceden el paso. */
  jugadores: { x: number; z: number }[] = [];
  /** Actor de la acción en curso (el jugador salvo cuando actúa un bot). */
  private actor: Actor = this.jugador;

  /** Lo que lleva en las manos quien está actuando (fuera de una acción, el jugador). */
  get enMano(): Objeto | null {
    return this.actor.mano;
  }

  set enMano(o: Objeto | null) {
    this.actor.mano = o;
  }
  fase: FaseJornada = 'preparacion';
  /** Segundos transcurridos en la fase actual. */
  tiempoFase = 0;
  /** Segundos de servicio transcurridos. */
  tiempo = 0;
  /** Fase 6: el turno de noche ya empezó hoy (o terminó). */
  turnoNoche = false;

  private eventos: EventoJuego[] = [];
  private siguienteCliente: number;
  private siguienteId = 1;

  constructor(
    readonly balance: Balance,
    readonly layout: Layout,
    private rng: () => number,
    readonly ctx: ContextoJornada,
  ) {
    this.recetas = balance.recetas as Receta[];
    this.procesos = balance.procesos as Proceso[];
    this.tiposCliente = balance.clientes.tipos;
    this.estaciones = layout.estaciones.map((e) => this.nuevaEstacion(e));
    this.sincronizarLocal();
    this.siguienteCliente = balance.jornada.primerClienteSegundos;
    this.plantilla = new Plantilla(this);
  }

  private nuevaEstacion(e: { id: string; tipo: string; x: number; z: number }): Estacion {
    return {
      id: e.id,
      tipo: e.tipo as TipoEstacion,
      nombre: (e as { nombre?: string }).nombre,
      x: e.x,
      z: e.z,
      ingredientes: ((e as { ingredientes?: string[] }).ingredientes ?? []) as TipoIngrediente[],
      botellas: (e as { botellas?: string[] }).botellas ?? [],
      seleccion: 0,
      objeto: null,
      pila: e.tipo === 'platos' ? this.balance.estaciones.platosLimpiosIniciales : 0,
      progreso: 0,
      segundosQuemado: 0,
      enLlamas: false,
      extincion: 0,
      tieneExtintor: e.tipo === 'extintor',
    };
  }

  get mods(): Modificadores {
    return this.ctx.mods ?? SIN_MEJORAS;
  }

  /** Añade las mesas de la ampliación si se acaba de comprar (y en el arranque). */
  sincronizarLocal(): void {
    const base = this.layout.mesas as { id: string; x: number; z: number; acceso?: { x: number; z: number }[] }[];
    const todas = this.ctx.ampliado ? [...base, ...(this.layout.ampliacion.mesas as typeof base)] : base;
    for (const m of todas) {
      const p = posicionMesa(m.id, m.x, m.z, this.ctx.colocacion);
      const mesa = this.mesa(m.id);
      if (mesa) {
        // Solo se mueve si no hay nadie sentado (en la preparación).
        if (mesa.clienteId === null) Object.assign(mesa, p);
        continue;
      }
      this.mesas.push({ id: m.id, x: p.x, z: p.z, platos: [], bebidas: [], clienteId: null, acceso: m.acceso ?? [] });
    }
    if (this.ctx.barra) {
      // Fase 6: la sala del bar (estaciones y taburetes).
      for (const e of this.layout.bar.estaciones) if (!this.estacion(e.id)) this.estaciones.push(this.nuevaEstacion(e));
      for (const t of this.layout.bar.taburetes) {
        if (!this.mesa(t.id)) this.mesas.push({ id: t.id, x: t.x, z: t.z, platos: [], bebidas: [], clienteId: null, acceso: [], barra: true });
      }
    }
  }

  get cfgBar(): Balance['bar'] {
    return this.balance.bar;
  }

  /** Bebidas que sirve la máquina (las del menú que no son cócteles). */
  get bebidasMaquina(): Receta[] {
    return this.bebidasMenu.filter((r) => !r.coctel);
  }

  /** Bebidas de bar del menú: las que piden de noche. */
  get bebidasBar(): Receta[] {
    return this.bebidasMenu.filter((r) => r.deBar);
  }

  /** ¿Abre el bar esta noche? Hace falta la barra y alguna bebida de bar en el menú. */
  get abreBar(): boolean {
    return !!this.ctx.barra && this.bebidasBar.length > 0;
  }

  /** Ejecuta una acción en nombre de otro actor (un empleado bot). */
  como<T>(actor: Actor, accion: () => T): T {
    const previo = this.actor;
    this.actor = actor;
    try {
      return accion();
    } finally {
      this.actor = previo;
    }
  }

  /** Bebidas del menú de hoy (las que sirve la máquina, en orden). */
  get bebidasMenu(): Receta[] {
    return this.recetasMenu.filter((r) => r.bebida);
  }

  /** Platos (no bebidas) del menú de hoy. */
  get comidasMenu(): Receta[] {
    return this.recetasMenu.filter((r) => !r.bebida);
  }

  /** Puntos de ambiente (decoración). */
  get ambiente(): number {
    return this.mods.ambiente;
  }

  get duracion(): number {
    return this.balance.jornada.duracionSegundos;
  }

  get terminada(): boolean {
    return this.fase === 'cerrado';
  }

  /** Segundos que quedan de la fase actual (preparación o servicio). */
  get restante(): number {
    const j = this.balance.jornada;
    if (this.fase === 'preparacion') return Math.max(0, j.segundosPreparacion - this.tiempoFase);
    if (this.fase === 'servicio') return Math.max(0, this.duracion - this.tiempo);
    if (this.fase === 'ultimos') return Math.max(0, j.segundosGraciaCierre - this.tiempoFase);
    if (this.fase === 'noche') return Math.max(0, this.cfgBar.duracionNoche - this.tiempoFase);
    return 0;
  }

  /** Recetas del menú de hoy. */
  get recetasMenu(): Receta[] {
    return this.ctx.menu.map((m) => this.receta(m.recetaId));
  }

  precio(recetaId: string): number {
    const receta = this.receta(recetaId);
    const factor = this.ctx.menu.find((m) => m.recetaId === recetaId)?.factor ?? 1;
    return Math.round(receta.precio * factor);
  }

  estacion(id: string): Estacion | undefined {
    return this.estaciones.find((e) => e.id === id);
  }

  mesa(id: string): Mesa | undefined {
    return this.mesas.find((m) => m.id === id);
  }

  cliente(id: number | null): Cliente | undefined {
    return id === null ? undefined : this.clientes.find((c) => c.id === id);
  }

  receta(id: string): Receta {
    const receta = this.recetas.find((r) => r.id === id);
    if (!receta) throw new Error(`Receta desconocida: ${id}`);
    return receta;
  }

  sacarEventos(): EventoJuego[] {
    const salida = this.eventos;
    this.eventos = [];
    return salida;
  }

  /** Abre las puertas: termina la preparación. */
  abrir(): void {
    if (this.fase !== 'preparacion') return;
    this.fase = 'servicio';
    this.tiempoFase = 0;
    this.emitir({ tipo: 'abierto' });
  }

  // ---------------------------------------------------------------------------
  // Intenciones del jugador

  /** Tecla E: coger, soltar, combinar, tomar pedido, servir o cobrar. */
  interactuar(id: string): void {
    if (this.terminada) return;
    const estacion = this.estacion(id);
    if (estacion) {
      if (estacion.tipo === 'dispensador' || estacion.tipo === 'bebidas' || estacion.tipo === 'botellero') this.tomarDe(id, estacion.seleccion);
      else this.interactuarEstacion(estacion);
      return;
    }
    const mesa = this.mesa(id);
    if (mesa) this.interactuarMesa(mesa);
  }

  /** Coge el ingrediente `indice` de un dispensador (teclas 1–4 o botones). */
  tomarDe(id: string, indice: number): void {
    if (this.terminada) return;
    const e = this.estacion(id);
    if (e?.tipo === 'bebidas') {
      this.tomarBebida(e, indice);
      return;
    }
    if (e?.tipo === 'botellero') {
      this.echarBotella(e, indice);
      return;
    }
    if (!e || e.tipo !== 'dispensador') return;
    const tipo = e.ingredientes[indice];
    if (!tipo) return;
    const mano = this.enMano;

    // Devolver a su sitio un ingrediente crudo de este dispensador.
    if (mano?.clase === 'ingrediente' && mano.estado === 'crudo' && e.ingredientes.includes(mano.tipo)) {
      this.ctx.inventario.meter(mano.tipo, 1, mano.caduca ?? this.ctx.dia);
      this.enMano = null;
      this.emitir({ tipo: 'soltar', objeto: mano });
      return;
    }
    if (mano && mano.clase !== 'plato') {
      this.invalido('Tienes las manos ocupadas');
      return;
    }
    if (this.ctx.inventario.cantidad(tipo) <= 0) {
      this.emitir({ tipo: 'sinStock', ingrediente: tipo });
      this.invalido(`No queda ${NOMBRE_INGREDIENTE[tipo].toLowerCase()}: pídelo al mercado (Tab)`);
      return;
    }
    e.seleccion = indice;
    if (mano?.clase === 'plato') {
      // Directo al plato (p. ej. el pan), sin pasar por la mano.
      const ing = nuevoIngrediente(tipo);
      if (this.motivoEmplatar(mano, ing)) {
        this.invalido(this.motivoEmplatar(mano, ing)!);
        return;
      }
      ing.caduca = this.ctx.inventario.sacar(tipo) ?? undefined;
      mano.contenido.push(ing);
      this.emitir({ tipo: 'emplatar', objeto: ing });
      return;
    }
    const caduca = this.ctx.inventario.sacar(tipo);
    this.tomar(nuevoIngrediente(tipo, caduca ?? undefined));
  }

  /** Máquina de bebidas: da el vaso elegido (se paga su coste) o recoge uno que sobra. */
  private tomarBebida(e: Estacion, indice: number): void {
    const mano = this.enMano;
    const bebidas = this.bebidasMaquina;
    if (mano?.clase === 'bebida') {
      const receta = this.recetas.find((r) => r.bebida === mano.tipo);
      const coste = receta?.coste ?? 0;
      this.ctx.cuenta.caja += coste;
      this.stats.costeBebidas -= coste;
      this.enMano = null;
      this.emitir({ tipo: 'soltar', objeto: mano });
      return;
    }
    if (mano) {
      this.invalido('Tienes las manos ocupadas');
      return;
    }
    if (bebidas.length === 0) {
      this.invalido('No hay bebidas en el menú: compra la licencia (Tab)');
      return;
    }
    const receta = bebidas[Math.min(indice, bebidas.length - 1)];
    e.seleccion = bebidas.indexOf(receta);
    const coste = receta.coste ?? 0;
    this.ctx.cuenta.caja -= coste;
    this.stats.costeBebidas += coste;
    this.tomar({ clase: 'bebida', tipo: receta.bebida! });
  }

  // ---------------------------------------------------------------------------
  // Bar (fase 6)

  /** Echa en la copa que se lleva en la mano un ingrediente de bar (se paga al echarlo). */
  private echarBotella(e: Estacion, indice: number): void {
    const id = e.botellas[Math.min(Math.max(0, indice), e.botellas.length - 1)];
    if (!id) return;
    e.seleccion = e.botellas.indexOf(id);
    this.echar(id);
  }

  private echar(id: string): void {
    const mano = this.enMano;
    const cfg = this.cfgBar;
    if (mano?.clase !== 'coctel') {
      this.invalido(mano ? 'Eso no es una copa' : 'Coge primero una copa');
      return;
    }
    if (mano.agitado > 0 || mano.licuado > 0) {
      this.invalido('Ese cóctel ya está terminado');
      return;
    }
    if (mano.pasos.includes(id)) {
      this.invalido(`Ya lleva ${nombreBotella(cfg, id).toLowerCase()}`);
      return;
    }
    if (mano.pasos.length >= cfg.maxPasos) {
      this.invalido('La copa está llena');
      return;
    }
    const coste = costeBotella(cfg, id);
    this.ctx.cuenta.caja -= coste;
    this.stats.costeBebidas += coste;
    mano.pasos.push(id);
    this.emitir({ tipo: 'soltar', objeto: mano });
  }

  /** Estaciones propias del bar: copas, hielo, coctelera y licuadora. */
  private interactuarBar(e: Estacion): void {
    const mano = this.enMano;
    switch (e.tipo) {
      case 'copas':
        if (mano === null) this.tomar(nuevaCopa());
        else if (mano.clase === 'coctel' && mano.pasos.length === 0) {
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else this.invalido(mano.clase === 'coctel' ? 'Tira el cóctel a la basura o sírvelo' : 'Tienes las manos ocupadas');
        return;
      case 'hielo':
        this.echar('hielo');
        return;
      case 'coctelera':
      case 'licuadora': {
        if (mano === null) {
          if (!e.objeto) {
            this.invalido(e.tipo === 'coctelera' ? 'Deja aquí una copa con los ingredientes y agita' : 'Deja aquí una copa con los ingredientes');
            return;
          }
          const o = e.objeto;
          e.objeto = null;
          this.tomar(o);
          return;
        }
        if (mano.clase !== 'coctel') {
          this.invalido('Aquí solo van cócteles');
          return;
        }
        if (e.objeto) {
          this.invalido('Está ocupada');
          return;
        }
        if (!mano.pasos.length) {
          this.invalido('Primero echa los ingredientes');
          return;
        }
        e.objeto = mano;
        this.enMano = null;
        this.emitir({ tipo: 'soltar', objeto: mano });
        return;
      }
    }
  }

  /** Mantener Espacio en la coctelera: agitar. Soltar en el momento justo es el minijuego. */
  private agitar(e: Estacion, dt: number): boolean {
    if (e.objeto?.clase !== 'coctel' || this.enMano) return false;
    const cfg = this.cfgBar;
    e.objeto.agitado = Math.min(cfg.agitadoMaximo, e.objeto.agitado + dt / cfg.segundosAgitar);
    this.emitir({ tipo: 'cortando' });
    return true;
  }

  private servirCoctel(cliente: Cliente, mesa: Mesa, copa: Coctel): void {
    const motivo = motivoNoListo(this.cfgBar, copa, this.recetas);
    if (motivo) {
      this.invalido(motivo);
      return;
    }
    const receta = recetaDelCoctel(copa, this.recetas)!;
    if (!this.pendientes(cliente).includes(receta.id)) {
      cliente.equivocado = true;
      this.emitir({ tipo: 'platoEquivocado', clienteId: cliente.id });
      this.invalido(`No han pedido ${receta.nombre.toLowerCase()}`);
      return;
    }
    const base = this.calcularCalidad(receta, null, this.tiempo - cliente.pedidoEn);
    const calidad = Math.max(0, base - penalizacionCoctel(this.cfgBar, copa, receta).puntos);
    cliente.servidos.push({ recetaId: receta.id, calidad, quemado: false });
    mesa.bebidas.push(receta.bebida ?? receta.id);
    this.enMano = null;
    this.stats.cocteles += 1;
    this.emitir({ tipo: 'coctel', recetaId: receta.id, calidad });
    this.emitir({ tipo: 'servido', clienteId: cliente.id, calidad });
    this.empezarAComerSiEstaTodo(cliente);
  }

  /** Tecla Espacio mantenida: cortar, fregar o apagar fuego. Devuelve si hubo progreso. */
  usar(id: string, dt: number): boolean {
    if (this.terminada) return false;
    const e = this.estacion(id);
    if (!e) return false;
    const cfg = this.balance.estaciones;

    if (e.enLlamas) {
      if (this.enMano?.clase !== 'extintor') return false;
      e.extincion += dt / cfg.segundosApagarFuego;
      if (e.extincion >= 1) {
        e.enLlamas = false;
        e.extincion = 0;
        e.objeto = null;
        e.segundosQuemado = 0;
        this.emitir({ tipo: 'apagado', estacionId: e.id });
      }
      return true;
    }

    const corte = e.tipo === 'tabla' ? procesoDeCorte(e.objeto, this.procesos) : null;
    if (corte && e.objeto?.clase === 'ingrediente') {
      const ing = e.objeto;
      ing.corte = Math.min(1, ing.corte + (dt * this.mods.corte) / corte.segundos);
      this.emitir({ tipo: 'cortando' });
      if (ing.corte >= 1) {
        ing.estado = corte.a;
        ing.corte = 0;
        this.emitir({ tipo: 'cortado', estacionId: e.id });
      }
      return true;
    }

    if (e.tipo === 'coctelera') return this.agitar(e, dt);

    if (e.tipo === 'fregadero' && e.pila > 0 && this.enMano === null) {
      this.emitir({ tipo: 'fregando' });
      this.fregar(e, dt * this.mods.fregado);
      return true;
    }
    return false;
  }

  private fregar(e: Estacion, dt: number): void {
    e.progreso += dt / this.balance.estaciones.segundosFregar;
    if (e.progreso >= 1) {
      e.progreso = 0;
      e.pila -= 1;
      const rack = this.estaciones.find((s) => s.tipo === 'platos');
      if (rack) rack.pila += 1;
      this.emitir({ tipo: 'fregado' });
    }
  }

  /** ¿Acepta esta estación de cocción el ingrediente? */
  aceptaCoccion(tipoEstacion: TipoEstacion, ing: Ingrediente): boolean {
    return this.procesos.some(
      (p) => !p.manual && p.estacion === tipoEstacion && p.tipo === ing.tipo && (p.de === ing.estado || p.a === ing.estado),
    );
  }

  private interactuarEstacion(e: Estacion): void {
    const mano = this.enMano;

    if (e.enLlamas) {
      this.invalido('¡Está ardiendo! Usa el extintor');
      return;
    }

    switch (e.tipo) {
      case 'copas':
      case 'hielo':
      case 'coctelera':
      case 'licuadora':
        this.interactuarBar(e);
        return;
      case 'botellero':
        this.echarBotella(e, e.seleccion);
        return;
      case 'platos': {
        if (mano === null) {
          if (e.pila <= 0) {
            this.invalido('No quedan platos limpios: friega');
            return;
          }
          e.pila -= 1;
          this.tomar(nuevoPlato());
        } else if (mano.clase === 'plato' && !mano.sucio && mano.contenido.length === 0) {
          e.pila += 1;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else {
          this.invalido('Aquí solo van platos limpios vacíos');
        }
        return;
      }

      case 'fregadero': {
        if (mano?.clase === 'plato' && mano.sucio) {
          e.pila += 1;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else if (mano === null) {
          this.invalido(e.pila > 0 ? 'Mantén Espacio para fregar' : 'No hay platos sucios');
        } else {
          this.invalido('En el fregadero solo van platos sucios');
        }
        return;
      }

      case 'extintor': {
        if (mano === null && e.tieneExtintor) {
          e.tieneExtintor = false;
          this.tomar({ clase: 'extintor' });
        } else if (mano?.clase === 'extintor') {
          e.tieneExtintor = true;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else {
          this.invalido('Tienes las manos ocupadas');
        }
        return;
      }

      case 'basura': {
        if (mano === null) return;
        if (mano.clase === 'ingrediente') {
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else if (mano.clase === 'plato' && !mano.sucio && mano.contenido.length > 0) {
          mano.contenido = [];
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else if (mano.clase === 'coctel' && mano.pasos.length > 0) {
          // Se vacía la copa y se conserva para empezar otra vez.
          Object.assign(mano, nuevaCopa());
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else {
          this.invalido('Eso no va a la basura');
        }
        return;
      }

      case 'plancha':
      case 'freidora':
      case 'olla': {
        if (mano?.clase === 'ingrediente') {
          if (!this.aceptaCoccion(e.tipo, mano)) {
            this.invalido(this.motivoCoccion(e.tipo, mano));
            return;
          }
          if (e.objeto) {
            this.invalido('Está ocupada');
            return;
          }
          mano.coccion = mano.estado === 'crudo' || mano.estado === 'cortado' ? 0 : mano.coccion;
          e.objeto = mano;
          e.segundosQuemado = 0;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
          return;
        }
        if (mano?.clase === 'plato' && e.objeto?.clase === 'ingrediente') {
          if (this.emplatar(mano, e.objeto)) {
            e.objeto = null;
            e.segundosQuemado = 0;
          }
          return;
        }
        if (mano === null && e.objeto) {
          const o = e.objeto;
          e.objeto = null;
          e.segundosQuemado = 0;
          this.tomar(o);
          return;
        }
        if (mano) this.invalido('Aquí solo se cocina');
        return;
      }

      case 'encimera':
      case 'tabla':
      case 'pase':
      case 'dispensador':
        this.superficie(e);
        return;
      case 'bebidas':
        this.tomarBebida(e, e.seleccion);
        return;
    }
  }

  private motivoCoccion(tipo: TipoEstacion, ing: Ingrediente): string {
    const nombre = { plancha: 'la plancha', freidora: 'la freidora', olla: 'la olla' }[tipo as 'plancha'] ?? 'aquí';
    const proceso = this.procesos.find((p) => !p.manual && p.estacion === tipo && p.tipo === ing.tipo);
    if (proceso && proceso.de === 'cortado' && ing.estado === 'crudo') return 'Córtalo primero en la tabla';
    if (proceso) return 'Ya está hecho';
    const donde = this.procesos.find((p) => !p.manual && p.tipo === ing.tipo);
    if (donde) return `Eso va en ${{ plancha: 'la plancha', freidora: 'la freidora', olla: 'la olla' }[donde.estacion as 'plancha']}`;
    return `Eso no va en ${nombre}`;
  }

  /** Reglas comunes de dejar, coger y combinar sobre una superficie. */
  private superficie(e: Estacion): void {
    const mano = this.enMano;
    const sobre = e.objeto;

    if (mano === null) {
      if (!sobre) return;
      e.objeto = null;
      this.tomar(sobre);
      return;
    }

    if (sobre === null) {
      if (mano.clase === 'extintor') {
        this.invalido('Devuelve el extintor a su armario');
        return;
      }
      if ((mano.clase === 'bebida' || mano.clase === 'coctel') && e.tipo !== 'pase' && e.tipo !== 'encimera') {
        this.invalido('Deja la bebida en el pase o en una encimera');
        return;
      }
      e.objeto = mano;
      this.enMano = null;
      this.emitir({ tipo: 'soltar', objeto: mano });
      return;
    }

    if (mano.clase === 'plato' && sobre.clase === 'ingrediente') {
      if (this.emplatar(mano, sobre)) e.objeto = null;
      return;
    }
    if (mano.clase === 'ingrediente' && sobre.clase === 'plato') {
      if (this.emplatar(sobre, mano)) this.enMano = null;
      return;
    }
    if (mano.clase === 'plato' && sobre.clase === 'plato' && !mano.sucio && !sobre.sucio) {
      // Pasar todo de un plato a otro vacío.
      if (sobre.contenido.length === 0 && mano.contenido.length > 0) {
        sobre.contenido = mano.contenido;
        mano.contenido = [];
        this.emitir({ tipo: 'soltar', objeto: sobre });
        return;
      }
    }
    this.invalido('Ahí ya hay algo');
  }

  private motivoEmplatar(plato: Plato, ing: Ingrediente): string | null {
    return puedeEmplatar(plato, ing, this.recetas, this.balance.estaciones.maxIngredientesPlato);
  }

  private emplatar(plato: Plato, ing: Ingrediente): boolean {
    const motivo = this.motivoEmplatar(plato, ing);
    if (motivo) {
      this.invalido(motivo);
      return false;
    }
    plato.contenido.push(ing);
    this.emitir({ tipo: 'emplatar', objeto: ing });
    return true;
  }

  private interactuarMesa(mesa: Mesa): void {
    const cliente = this.cliente(mesa.clienteId);
    const mano = this.enMano;

    if (!cliente) {
      // Mesa vacía: recoger los platos sucios que dejó el cliente anterior.
      if (mesa.platos.length > 0 && mano === null) {
        this.tomar(mesa.platos.pop()!);
      } else if (mesa.platos.length > 0) {
        this.invalido('Tienes las manos ocupadas');
      }
      return;
    }

    switch (cliente.fase) {
      case 'pidiendo':
        cliente.fase = 'esperandoComida';
        cliente.pacienciaMax = this.balance.clientes.paciencia.comida * cliente.factorPaciencia * cliente.pedido.length ** 0.5;
        cliente.paciencia = cliente.pacienciaMax;
        cliente.pedidoEn = this.tiempo;
        this.emitir({ tipo: 'pedidoTomado', clienteId: cliente.id, recetas: [...cliente.pedido] });
        return;

      case 'esperandoComida': {
        if (mano?.clase === 'bebida') {
          this.servirBebida(cliente, mesa, mano);
          return;
        }
        if (mano?.clase === 'coctel') {
          this.servirCoctel(cliente, mesa, mano);
          return;
        }
        if (mano?.clase !== 'plato') {
          this.invalido('Trae el plato que han pedido');
          return;
        }
        const receta = recetaDelPlato(mano, this.recetas);
        const pendientes = this.pendientes(cliente);
        if (!receta || !pendientes.includes(receta.id)) {
          cliente.equivocado = true;
          this.emitir({ tipo: 'platoEquivocado', clienteId: cliente.id });
          this.invalido(receta ? `No han pedido ${receta.nombre.toLowerCase()}` : 'Ese plato no está completo');
          return;
        }
        const calidad = this.calcularCalidad(receta, mano, this.tiempo - cliente.pedidoEn);
        const quemado = platoQuemado(mano);
        cliente.servidos.push({ recetaId: receta.id, calidad, quemado });
        if (quemado) this.stats.platosQuemados += 1;
        if (this.tiempo - cliente.pedidoEn < LOGROS.segundosRapido) this.stats.rapidos += 1;
        mesa.platos.push(mano);
        this.enMano = null;
        this.emitir({ tipo: 'servido', clienteId: cliente.id, calidad });
        this.empezarAComerSiEstaTodo(cliente);
        return;
      }

      case 'esperandoCuenta':
        this.cobrar(cliente);
        return;

      default:
        if (mano) this.invalido('Están comiendo');
    }
  }

  private servirBebida(cliente: Cliente, mesa: Mesa, vaso: Bebida): void {
    const receta = this.pendientes(cliente)
      .map((r) => this.receta(r))
      .find((r) => r.bebida === vaso.tipo);
    if (!receta) {
      cliente.equivocado = true;
      this.emitir({ tipo: 'platoEquivocado', clienteId: cliente.id });
      this.invalido('No han pedido esa bebida');
      return;
    }
    const calidad = this.calcularCalidad(receta, null, this.tiempo - cliente.pedidoEn);
    cliente.servidos.push({ recetaId: receta.id, calidad, quemado: false });
    mesa.bebidas.push(vaso.tipo);
    this.enMano = null;
    this.emitir({ tipo: 'servido', clienteId: cliente.id, calidad });
    this.empezarAComerSiEstaTodo(cliente);
  }

  private empezarAComerSiEstaTodo(cliente: Cliente): void {
    if (cliente.servidos.length < cliente.pedido.length) return;
    cliente.calidad = Math.round(cliente.servidos.reduce((s, x) => s + x.calidad, 0) / cliente.servidos.length);
    cliente.fase = 'comiendo';
    cliente.servidoEn = this.tiempo;
    cliente.comiendoRestante = this.balance.clientes.segundosComiendo;
  }

  /** Recetas pedidas que aún no se han servido. */
  pendientes(c: Cliente): string[] {
    const quedan = [...c.pedido];
    for (const s of c.servidos) {
      const i = quedan.indexOf(s.recetaId);
      if (i >= 0) quedan.splice(i, 1);
    }
    return quedan;
  }

  private cobrar(c: Cliente): void {
    const cfg = this.balance.clientes;
    const base = c.pedido.reduce((s, r) => s + this.precio(r), 0);
    const cuenta = Math.round(base * c.tipo.pago);
    const rapidez = c.fase === 'esperandoCuenta' ? c.paciencia / c.pacienciaMax : 0.5;
    // Con prisa: propina doble solo si se le atendió bien y rápido (la calidad ya mide la espera).
    const rapido = c.calidad >= 85;
    const extra = c.tipo.id === 'prisa' ? (rapido ? c.tipo.propina : 0.5) : c.tipo.propina;
    const extraLocal = 1 + this.mods.propina + this.ambiente * this.balance.ambiente.propinaPorPunto;
    const propina = Math.round(base * cfg.propinaMaxima * (c.calidad / 100) * (0.5 + rapidez / 2) * extra * extraLocal);
    const total = cuenta + propina;
    this.ctx.cuenta.caja += total;
    this.stats.ventas += cuenta;
    this.stats.propinas += propina;
    this.stats.atendidos += 1;
    if (c.tipo.deNoche) {
      this.stats.clientesBar += 1;
      this.stats.ventasBar += total;
    }
    this.emitir({ tipo: 'cobrado', clienteId: c.id, total, propina });
    const [estrellas, motivo] = this.valorar(c);
    this.resenar(c, estrellas, motivo);
    this.irse(c);
  }

  /** Estrellas y motivo según la calidad percibida (precio y exigencia del tipo). */
  private valorar(c: Cliente): [number, string] {
    const cfg = this.balance.calidad;
    const factor = c.pedido.reduce((s, r) => s + (this.ctx.menu.find((m) => m.recetaId === r)?.factor ?? 1), 0) / c.pedido.length;
    const ajuste = factor >= 1 ? -(factor - 1) * cfg.exigenciaPorPrecioCaro : (1 - factor) * cfg.toleranciaPorPrecioBarato;
    const percibida = c.calidad + ajuste;
    let estrellas = percibida >= 85 ? 5 : percibida >= 70 ? 4 : percibida >= 50 ? 3 : percibida >= 30 ? 2 : 1;
    let motivo: string;
    if (c.servidos.some((s) => s.quemado)) motivo = 'La comida estaba quemada';
    else if (c.calidad >= 85) motivo = factor > 1.15 ? 'Rico, aunque algo caro' : '¡Rápido y delicioso!';
    else if (c.calidad >= 60) motivo = 'Correcto, pero algo lento';
    else motivo = 'Tardaron mucho en servirme';
    if (factor > 1.15 && estrellas < 4 && !c.servidos.some((s) => s.quemado)) motivo = 'Demasiado caro para lo que es';
    if (c.tipo.calidadMinima && c.calidad < c.tipo.calidadMinima) {
      estrellas = Math.min(estrellas, 2);
      motivo = 'No está a la altura de un paladar exigente';
    }
    return [estrellas, motivo];
  }

  // ---------------------------------------------------------------------------
  // Jugadores como clientes (fase 4)

  /** Pruebas de mal servicio que justifican una mala reseña de un jugador (GDD sección 6). */
  evidencias(c: Cliente): string[] {
    const cfg = this.balance.clienteJugador;
    const fuera: string[] = [];
    const s = (n: number) => `${Math.round(n)} s`;
    if (c.sentadoEn !== undefined) {
      const tomado = c.pedidoEn > 0 ? c.pedidoEn : this.tiempo;
      if (tomado - c.sentadoEn > cfg.segundosSinPedido) fuera.push(`Esperó ${s(tomado - c.sentadoEn)} sin que le tomaran nota`);
    }
    if (c.pedidoEn > 0) {
      const hasta = c.servidoEn ?? this.tiempo;
      if (hasta - c.pedidoEn > cfg.segundosPlato) fuera.push(`La comida tardó ${s(hasta - c.pedidoEn)}`);
    }
    const peor = c.servidos.reduce((m, x) => Math.min(m, x.calidad), 100);
    if (c.servidos.length && peor < cfg.calidadMala) fuera.push(`Le sirvieron un plato de calidad ${peor}`);
    if (c.equivocado) fuera.push('Le trajeron algo que no había pedido');
    // Irse enfadado ya es prueba de mal servicio, aunque no llegara al límite de tiempo.
    if (c.enfadado && !fuera.length) {
      const desde = c.fase === 'esperandoComida' ? c.pedidoEn : c.sentadoEn;
      const espera = desde !== undefined ? ` tras ${s(this.tiempo - desde)}` : '';
      const textos: Record<string, string> = {
        cola: 'No había mesa libre',
        pidiendo: `Se fue sin que le tomaran nota${espera}`,
        esperandoComida: `Se fue sin comer${espera}`,
        esperandoCuenta: `Nadie le cobró${espera}`,
      };
      fuera.push(textos[c.fase] ?? 'Se fue sin que le atendieran');
    }
    return fuera;
  }

  /** La reseña que deja un jugador al terminar (ya validada por la sala). */
  resenaJugador(clienteId: number, jugador: string, estrellas: number, motivo: string, evidencias: string[], sinPeso = false): Resena {
    const resena: Resena = { clienteId, dia: this.ctx.dia, estrellas, motivo, jugador, ...(evidencias.length ? { evidencias } : {}), ...(sinPeso ? { sinPeso } : {}) };
    this.resenas.push(resena);
    this.emitir({ tipo: 'resena', resena });
    return resena;
  }

  /** Un cliente jugador se va sin terminar (se desconecta): no paga ni reseña. */
  abandonar(clienteId: number): void {
    const c = this.cliente(clienteId);
    if (c && c.fase !== 'saliendo') this.irse(c);
  }

  // ---------------------------------------------------------------------------
  // Simulación

  update(dt: number): void {
    if (this.terminada) return;
    this.tiempoFase += dt;
    this.actualizarCoccion(dt);
    if (this.mods.lavavajillas) {
      const f = this.estaciones.find((e) => e.tipo === 'fregadero');
      if (f && f.pila > 0) this.fregar(f, dt * this.mods.fregado * 0.5);
    }
    this.actualizarLicuadoras(dt);
    this.plantilla.update(dt);

    switch (this.fase) {
      case 'preparacion':
        if (this.tiempoFase >= this.balance.jornada.segundosPreparacion) this.abrir();
        return;
      case 'servicio':
        this.tiempo += dt;
        this.actualizarLlegadas();
        this.actualizarClientes(dt);
        if (this.tiempo >= this.duracion) this.empezarUltimos();
        return;
      case 'ultimos':
        this.tiempo += dt;
        this.actualizarClientes(dt);
        if (this.clientes.length === 0 || this.tiempoFase >= this.balance.jornada.segundosGraciaCierre) {
          if (!this.turnoNoche && this.abreBar) this.empezarNoche();
          else this.cerrar();
        }
        return;
      case 'noche':
        this.tiempo += dt;
        this.actualizarLlegadasNoche();
        this.actualizarClientes(dt);
        if (this.tiempoFase >= this.cfgBar.duracionNoche) this.empezarUltimos();
        return;
    }
  }

  /** Fase 6: tras el servicio, el bar abre su turno de noche (solo clientes de bar). */
  private empezarNoche(): void {
    // Los que quedaban esperando la comida se van (la cocina ha cerrado).
    for (const c of [...this.clientes]) {
      if (c.fase === 'comiendo' || c.fase === 'esperandoCuenta') this.cobrar(c);
      else if (c.fase === 'esperandoComida') this.enfadar(c);
    }
    this.fase = 'noche';
    this.turnoNoche = true;
    this.tiempoFase = 0;
    this.siguienteCliente = this.tiempo + 2;
    this.emitir({ tipo: 'abreBar' });
  }

  private actualizarLlegadasNoche(): void {
    if (this.tiempo < this.siguienteCliente) return;
    const tipo = this.tiposCliente.find((t) => t.deNoche);
    if (tipo) this.crearCliente(undefined, tipo.id);
    const variacion = 1 + (this.rng() * 2 - 1) * this.balance.jornada.variacionIntervalo;
    this.siguienteCliente = this.tiempo + (this.cfgBar.intervaloNoche * variacion) / this.afluencia;
  }

  /** La licuadora trabaja sola; si se deja demasiado, el cóctel se agua. */
  private actualizarLicuadoras(dt: number): void {
    for (const e of this.estaciones) {
      if (e.tipo !== 'licuadora' || e.objeto?.clase !== 'coctel') continue;
      const c = e.objeto;
      const antes = c.licuado;
      c.licuado += dt / this.cfgBar.segundosLicuar;
      if (antes < 1 && c.licuado >= 1) this.emitir({ tipo: 'cocinado', estacionId: e.id });
      if (!licuadoAguado(this.cfgBar, { ...c, licuado: antes }) && licuadoAguado(this.cfgBar, c)) this.emitir({ tipo: 'quemado', estacionId: e.id });
    }
  }

  private empezarUltimos(): void {
    this.fase = 'ultimos';
    this.tiempoFase = 0;
    this.emitir({ tipo: 'ultimosClientes' });
    // Los que aún no han pedido se van sin enfadarse: el local está cerrando.
    for (const c of this.clientes) {
      if (c.fase === 'cola' || c.fase === 'pidiendo' || c.fase === 'yendoAMesa') this.irse(c);
      // Los que esperan la cuenta pagan al salir.
      else if (c.fase === 'esperandoCuenta') this.cobrar(c);
    }
  }

  private cerrar(): void {
    for (const c of [...this.clientes]) {
      if (c.fase === 'comiendo' || c.fase === 'esperandoCuenta') {
        this.cobrar(c);
      } else if (c.fase === 'esperandoComida') {
        this.enfadar(c);
      }
    }
    this.clientes.length = 0;
    this.fase = 'cerrado';
    this.emitir({ tipo: 'finJornada' });
  }

  private actualizarCoccion(dt: number): void {
    const cfg = this.balance.estaciones;
    for (const e of this.estaciones) {
      if (e.enLlamas || e.objeto?.clase !== 'ingrediente') continue;
      if (e.tipo !== 'plancha' && e.tipo !== 'freidora' && e.tipo !== 'olla') continue;
      const ing = e.objeto;
      const p = this.procesos.find((x) => !x.manual && x.estacion === e.tipo && x.tipo === ing.tipo && (x.de === ing.estado || x.a === ing.estado || (ing.estado === 'quemado' && x.a !== 'quemado')));
      if (!p) continue;
      ing.coccion += ing.estado === p.de ? dt * this.mods.coccion : dt;
      if (ing.estado === p.de && ing.coccion >= p.segundos) {
        ing.estado = p.a;
        this.emitir({ tipo: 'cocinado', estacionId: e.id });
      } else if (ing.estado === p.a && p.quemaTras !== undefined && ing.coccion >= p.segundos + p.quemaTras) {
        ing.estado = 'quemado';
        this.emitir({ tipo: 'quemado', estacionId: e.id });
      } else if (ing.estado === 'quemado') {
        e.segundosQuemado += dt;
        if (e.segundosQuemado >= cfg.segundosHastaFuego) {
          e.enLlamas = true;
          e.extincion = 0;
          this.stats.incendios += 1;
          this.emitir({ tipo: 'fuego', estacionId: e.id });
        }
      }
    }
  }

  /** Multiplicador de afluencia según reputación y día (GDD sección 11). */
  get afluencia(): number {
    const p = this.balance.progresion;
    const m = 1 + p.afluenciaPorEstrella * (this.ctx.reputacion - 3) + p.afluenciaPorDia * (this.ctx.dia - 1);
    return Math.min(p.afluenciaMax, Math.max(p.afluenciaMin, m));
  }

  /** Multiplicador de paciencia por fama (la gente espera menos en un sitio conocido). */
  get factorPacienciaDia(): number {
    const p = this.balance.progresion;
    return Math.max(p.pacienciaMinima, 1 - p.pacienciaBajaPorDia * (this.ctx.dia - 1));
  }

  private actualizarLlegadas(): void {
    if (this.tiempo < this.siguienteCliente) return;
    this.crearCliente();
    const j = this.balance.jornada;
    const avance = Math.min(1, this.tiempo / this.duracion);
    const base = j.intervaloClienteInicial + (j.intervaloClienteFinal - j.intervaloClienteInicial) * avance;
    const variacion = 1 + (this.rng() * 2 - 1) * j.variacionIntervalo;
    this.siguienteCliente = this.tiempo + (base * variacion) / this.afluencia;
  }

  /** Tipos de cliente que pueden aparecer ahora mismo. */
  tiposDisponibles(): TipoCliente[] {
    const avance = this.tiempo / this.duracion;
    const noche = this.fase === 'noche';
    return this.tiposCliente.filter(
      (t) =>
        !!t.deNoche === noche &&
        t.desdeDia <= this.ctx.dia &&
        this.ctx.reputacion >= t.reputacionMinima &&
        this.ambiente >= (t.ambienteMinimo ?? 0) &&
        avance <= t.soloPrimeraParte,
    );
  }

  private elegirTipo(): TipoCliente {
    const tipos = this.tiposDisponibles();
    const total = tipos.reduce((s, t) => s + t.peso, 0);
    let r = this.rng() * total;
    for (const t of tipos) {
      r -= t.peso;
      if (r <= 0) return t;
    }
    return tipos[0] ?? this.tiposCliente[0];
  }

  /** Crea un cliente en la puerta. Expuesto para pruebas deterministas. */
  crearCliente(recetas?: string[], tipoId?: string, jugador?: string): Cliente {
    const tipo = tipoId ? this.tiposCliente.find((t) => t.id === tipoId)! : this.elegirTipo();
    const pedido = recetas ?? (tipo.deNoche ? this.pedidoBar() : this.pedidoAlAzar(tipo.comensales));
    const puerta = this.layout.puerta;
    const cola = this.clientes.filter((c) => c.fase === 'cola').length;
    const comodidad = 1 + this.mods.paciencia + this.ambiente * this.balance.ambiente.pacienciaPorPunto;
    const factor = tipo.paciencia * this.factorPacienciaDia * comodidad;
    const cliente: Cliente = {
      id: this.siguienteId++,
      tipo,
      fase: 'cola',
      mesaId: null,
      x: puerta.x,
      z: puerta.z + cola * 0.7,
      ruta: [],
      factorPaciencia: factor,
      paciencia: this.balance.clientes.paciencia.cola * factor,
      pacienciaMax: this.balance.clientes.paciencia.cola * factor,
      pedido,
      servidos: [],
      colorCamisa: COLORES_CAMISA[Math.floor(this.rng() * COLORES_CAMISA.length)],
      colorPareja: COLORES_CAMISA[Math.floor(this.rng() * COLORES_CAMISA.length)],
      pedidoEn: 0,
      calidad: 0,
      enfadado: false,
      comiendoRestante: 0,
      ...(jugador ? { jugador } : {}),
    };
    this.clientes.push(cliente);
    this.emitir({ tipo: 'clienteLlega', clienteId: cliente.id });
    this.sentarSiHayMesa(cliente);
    return cliente;
  }

  /** Un plato por comensal y, si hay bebidas en el menú, a veces una bebida. */
  private pedidoAlAzar(comensales: number): string[] {
    const comidas = this.comidasMenu.length ? this.comidasMenu : [this.recetas[0]];
    const bebidas = this.bebidasMenu;
    const pedido: string[] = [];
    for (let i = 0; i < comensales; i += 1) {
      pedido.push(comidas[Math.floor(this.rng() * comidas.length)].id);
      if (bebidas.length && this.rng() < this.balance.bebidas.probabilidadPorComensal) {
        pedido.push(bebidas[Math.floor(this.rng() * bebidas.length)].id);
      }
    }
    return pedido;
  }

  /** Cliente de bar: una bebida de bar y, a veces, otra. */
  private pedidoBar(): string[] {
    const bar = this.bebidasBar.length ? this.bebidasBar : this.bebidasMenu;
    if (!bar.length) return [this.comidasMenu[0]?.id ?? this.recetas[0].id];
    const elegir = () => bar[Math.floor(this.rng() * bar.length)].id;
    const pedido = [elegir()];
    if (this.rng() < this.cfgBar.segundaBebida) pedido.push(elegir());
    return pedido;
  }

  private sentarSiHayMesa(cliente: Cliente): boolean {
    const libre = (m: Mesa) => m.clienteId === null && m.platos.length === 0 && m.bebidas.length === 0;
    // Los clientes de bar prefieren la barra; el resto nunca se sienta en ella.
    const mesa = cliente.tipo.deNoche
      ? (this.mesas.find((m) => m.barra && libre(m)) ?? this.mesas.find((m) => !m.barra && libre(m)))
      : this.mesas.find((m) => !m.barra && libre(m));
    if (!mesa) return false;
    mesa.clienteId = cliente.id;
    cliente.mesaId = mesa.id;
    cliente.fase = 'yendoAMesa';
    const pasillo = this.layout.pasilloClientesZ;
    const puerta = this.layout.puerta;
    cliente.ruta = [
      { x: puerta.x, z: pasillo },
      ...(mesa.acceso.length ? mesa.acceso : [{ x: mesa.x, z: pasillo }]),
      { x: mesa.x, z: mesa.z + 0.75 },
    ];
    return true;
  }

  private actualizarClientes(dt: number): void {
    const cfg = this.balance.clientes;

    for (const c of this.clientes) {
      switch (c.fase) {
        case 'cola':
          if (!this.sentarSiHayMesa(c)) this.gastarPaciencia(c, dt);
          break;
        case 'yendoAMesa':
          if (this.andar(c, dt)) {
            c.fase = 'pidiendo';
            c.sentadoEn = this.tiempo;
            c.pacienciaMax = cfg.paciencia.pedir * c.factorPaciencia;
            c.paciencia = c.pacienciaMax;
          }
          break;
        case 'pidiendo':
        case 'esperandoComida':
        case 'esperandoCuenta':
          this.gastarPaciencia(c, dt);
          break;
        case 'comiendo':
          c.comiendoRestante -= dt;
          if (c.comiendoRestante <= 0) {
            c.fase = 'esperandoCuenta';
            c.pacienciaMax = cfg.paciencia.cuenta * c.factorPaciencia;
            c.paciencia = c.pacienciaMax;
            const mesa = this.mesa(c.mesaId!);
            if (mesa) {
              mesa.platos = mesa.platos.map(() => nuevoPlato(true));
              mesa.bebidas = [];
            }
            if (this.fase === 'ultimos') this.cobrar(c);
          }
          break;
        case 'saliendo':
          if (this.andar(c, dt)) c.fase = 'fuera';
          break;
        default:
          break;
      }
    }

    let posicion = 0;
    for (const c of this.clientes) {
      if (c.fase === 'cola') {
        c.x = this.layout.puerta.x;
        c.z = this.layout.puerta.z + posicion * 0.7;
        posicion += 1;
      }
    }
    for (let i = this.clientes.length - 1; i >= 0; i -= 1) {
      if (this.clientes[i].fase === 'fuera') this.clientes.splice(i, 1);
    }
  }

  private gastarPaciencia(c: Cliente, dt: number): void {
    c.paciencia -= dt;
    if (c.paciencia > 0) return;
    c.paciencia = 0;
    this.enfadar(c);
  }

  private enfadar(c: Cliente): void {
    c.enfadado = true;
    this.stats.perdidos += 1;
    this.emitir({ tipo: 'enfadado', clienteId: c.id });
    const motivos: Record<string, string> = {
      cola: 'No había mesa libre',
      pidiendo: 'Nadie nos tomó el pedido',
      esperandoComida: 'La comida nunca llegó',
      esperandoCuenta: 'Tardaron mucho en cobrarme',
    };
    this.resenar(c, 1, motivos[c.fase] ?? 'Mala experiencia');
    this.irse(c);
  }

  private irse(c: Cliente): void {
    const mesa = this.mesa(c.mesaId ?? '');
    const puerta = this.layout.puerta;
    const pasillo = this.layout.pasilloClientesZ;
    c.fase = 'saliendo';
    c.ruta = mesa
      ? [
          ...(mesa.acceso.length ? [...mesa.acceso].reverse() : [{ x: mesa.x, z: pasillo }]),
          { x: puerta.x, z: pasillo },
          { x: puerta.x, z: puerta.z + 0.8 },
        ]
      : [{ x: puerta.x, z: puerta.z + 2 }];
    if (mesa) {
      mesa.clienteId = null;
      // Los vasos se los llevan al irse; los platos quedan sucios en la mesa.
      mesa.bebidas = [];
    }
  }

  private andar(c: Cliente, dt: number): boolean {
    let paso = this.balance.clientes.velocidadAndar * dt;
    while (c.ruta.length > 0 && paso > 0) {
      const destino = c.ruta[0];
      const dx = destino.x - c.x;
      const dz = destino.z - c.z;
      const distancia = Math.hypot(dx, dz);
      if (distancia <= paso) {
        c.x = destino.x;
        c.z = destino.z;
        paso -= distancia;
        c.ruta.shift();
      } else {
        c.x += (dx / distancia) * paso;
        c.z += (dz / distancia) * paso;
        paso = 0;
      }
    }
    return c.ruta.length === 0;
  }

  // ---------------------------------------------------------------------------
  // Calidad (GDD sección 5)

  calcularCalidad(receta: Receta, plato: Plato | null, espera: number): number {
    const cfg = this.balance.calidad;
    let calidad = 100;
    if (plato && platoQuemado(plato)) calidad -= cfg.penalizacionQuemado;
    const objetivo = Math.max(1, receta.componentes.length, receta.coctel?.pasos.length ?? 0) * cfg.segundosObjetivoPorPaso;
    calidad -= Math.min(cfg.penalizacionTardeMaxima, Math.max(0, espera - objetivo) * cfg.penalizacionPorSegundoTarde);
    return Math.max(0, Math.round(calidad));
  }

  private resenar(c: Cliente, estrellas: number, motivo: string): void {
    if (c.jugador) {
      // Un jugador elige sus estrellas; sin pruebas de mal servicio, de 3 a 5.
      const evidencias = this.evidencias(c);
      const minimo = evidencias.length ? 1 : this.balance.clienteJugador.estrellasMinimasSinMotivo;
      this.emitir({ tipo: 'resenaPendiente', clienteId: c.id, jugador: c.jugador, estrellas: Math.max(minimo, estrellas), motivo, evidencias, minimo });
      return;
    }
    const resena = { clienteId: c.id, dia: this.ctx.dia, estrellas, motivo };
    this.resenas.push(resena);
    this.emitir({ tipo: 'resena', resena });
  }

  /** Comida que queda en cocina y mesas al cerrar (se desperdicia). */
  sobrantes(): Ingrediente[] {
    const lista: Ingrediente[] = [];
    const meter = (o: Objeto | null) => {
      if (!o) return;
      if (o.clase === 'ingrediente') lista.push(o);
      else if (o.clase === 'plato') lista.push(...o.contenido);
    };
    meter(this.jugador.mano);
    for (const a of this.otrosActores) meter(a.mano);
    for (const b of this.plantilla.bots) meter(b.mano);
    for (const e of this.estaciones) meter(e.objeto);
    return lista;
  }

  // ---------------------------------------------------------------------------

  private tomar(objeto: Objeto): void {
    this.enMano = objeto;
    this.emitir({ tipo: 'coger', objeto });
  }

  private invalido(motivo: string): void {
    this.emitir({ tipo: 'invalido', motivo });
  }

  /** Los gestos de los bots (coger, soltar, avisos) no se anuncian al jugador. */
  private static readonly EVENTOS_DEL_ACTOR = new Set(['coger', 'soltar', 'emplatar', 'cortando', 'fregando', 'invalido', 'sinStock', 'platoEquivocado']);

  emitir(evento: EventoJuego): void {
    if (this.actor.bot && Restaurant.EVENTOS_DEL_ACTOR.has(evento.tipo)) return;
    this.eventos.push(this.actor.id ? { ...evento, de: this.actor.id } : evento);
  }
}

export { ESTADOS_COCINADOS };
