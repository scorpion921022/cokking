import { aplicarGestion, esAccionGestion, type ResultadoGestion } from './Gestion';
import { motivoResenaSinPeso } from './Antiabuso';
import type { Partida, ResumenDia } from './Partida';
import type { Actor, Estadisticas, Restaurant } from './Restaurant';
import type { Cliente, EventoJuego, Mesa, Objeto, Resena } from './types';
import { sueldoTurno, type Trabajo } from './Ciudad';
import { NOMBRE_ROL, sueldosDelDia, type Contrato, type PagoSueldo } from './Empleo';

/**
 * Sala de un restaurante en equipo (GDD sección 15): el servidor autoritativo
 * sin red. Recibe las intenciones de cada socio, avanza la jornada y produce
 * instantáneas para los clientes. La usa el servidor Colyseus y se prueba sin red.
 */

export type JugadorSala = {
  /** Sesión de red (cambia al reconectar, se conserva la cuenta). */
  id: string;
  cuenta: string;
  nombre: string;
  color: number;
  actor: Actor;
  x: number;
  z: number;
  rumbo: number;
  andando: boolean;
  /** Estación en la que mantiene Espacio (cortar, fregar, extintor). */
  usando: string | null;
  trabajando: boolean;
  conectado: boolean;
  /** Ritmo de trabajo (1, o más si viene inspirado de comer fuera). */
  ritmo: number;
  /** Ha salido a la calle: sigue siendo socio y la sala sigue viva, pero no está en el local. */
  fuera: boolean;
  /** Fase 5: socio (gestiona) o jugador contratado (cocina y sirve, pero no toca la caja). */
  rol: RolSala;
};

export type RolSala = 'socio' | 'contratado';

/** Reseña que un cliente jugador tiene que dejar al terminar. */
export type ResenaPendiente = {
  estrellas: number;
  motivo: string;
  evidencias: string[];
  minimo: number;
  /** Fase 7 (antiabuso): por qué esta reseña no contará en la reputación. */
  aviso?: string;
};

/** Un jugador que ha venido a comer (fase 4). */
export type Visitante = {
  id: string;
  cuenta: string;
  nombre: string;
  clienteId: number;
  pedido: string[];
  pendiente: ResenaPendiente | null;
  /** Ya salió del local (o se fue enfadado). */
  terminado: boolean;
  pagado: number;
  resenado: boolean;
};

export type OpcionesSala = {
  /** Restaurante de bots: los jugadores son empleados con sueldo y no gestionan. */
  trabajo?: Trabajo;
  /** Movimientos de dinero de las cuentas (cartera): sueldo (+) o lo que paga un cliente jugador (−). */
  alPagar?: (cuenta: string, importe: number, concepto: string) => void;
  /** Un cliente jugador terminó de comer: queda inspirado. */
  alInspirar?: (cuenta: string) => void;
  /** Fase 5: contratos vigentes de jugadores empleados en este restaurante. */
  contratos?: () => Contrato[];
  /** Fase 5: se paga (de la caja) el sueldo de un empleado jugador. */
  alSueldo?: (pago: PagoSueldo) => void;
  /** Fase 7 (antiabuso): motivo si la cuenta es de la casa (socio o contratado) y no puede comer aquí como cliente. */
  esDeLaCasa?: (cuenta: string) => string | null;
  /** Fase 7 (antiabuso): motivo por el que la reseña de esta cuenta no contará (misma red que un socio, silenciada…). */
  motivoSinPeso?: (cuenta: string) => string | null;
};

export type Intencion =
  | { t: 'mover'; x: number; z: number; rumbo: number; andando: boolean }
  | { t: 'interactuar'; id: string }
  | { t: 'tomarDe'; id: string; indice: number }
  | { t: 'usar'; id: string | null }
  | { t: 'abrir' }
  | { t: 'siguienteDia' }
  | { t: 'gestion'; accion: string; valor: string }
  | { t: 'resenar'; estrellas: number }
  | { t: 'calle'; fuera: boolean };

export type FaseSala = 'jugando' | 'resumen' | 'quiebra';

/** Estado que ve un cliente, por secciones: solo se envían las que cambian. */
export type Instantanea = {
  sala?: { fase: FaseSala; resumen: ResumenDia | null; stats: Estadisticas | null; pago: { sueldo: number; atendidos: number } | null; trabajo: string | null; sueldos: PagoSueldo[] | null };
  partida?: Partida['estado'];
  jornada?: { fase: Restaurant['fase']; tiempo: number; tiempoFase: number; stats: Estadisticas; resenas: Resena[]; noche?: boolean };
  estaciones?: Restaurant['estaciones'];
  mesas?: Mesa[];
  clientes?: (Omit<Cliente, 'tipo'> & { tipo: string })[];
  bots?: { empleado: Restaurant['plantilla']['bots'][number]['empleado']; x: number; z: number; rumbo: number; mano: Objeto | null; andando: boolean; trabajando: boolean; texto: string }[];
  jugadores?: { id: string; cuenta: string; nombre: string; color: number; x: number; z: number; rumbo: number; andando: boolean; trabajando: boolean; mano: Objeto | null; conectado: boolean; inspirado: boolean; fuera: boolean; rol: RolSala }[];
  visitantes?: { id: string; nombre: string; clienteId: number; pedido: string[]; pendiente: ResenaPendiente | null; terminado: boolean; pagado: number }[];
};

export type SeccionInstantanea = keyof Instantanea;

/** Distancia máxima para interactuar con una estación o mesa (anti-trampas). */
export const ALCANCE = 1.8;
export const MAX_SOCIOS = 4;
const COLORES = [0xe76f51, 0x2a9d8f, 0x8e5ea2, 0xe9c46a];

export class Sala {
  readonly jugadores = new Map<string, JugadorSala>();
  fase: FaseSala = 'jugando';
  resumen: ResumenDia | null = null;
  /** Estadísticas del día cerrado (para el resumen). */
  statsCierre: Estadisticas | null = null;
  /** Sueldo del último turno (restaurante de bots). */
  pago: { sueldo: number; atendidos: number } | null = null;
  readonly visitantes = new Map<string, Visitante>();
  /** Fase 5: segundos que cada empleado jugador (cuenta en minúsculas) ha estado dentro durante el servicio de hoy. */
  readonly presencia = new Map<string, number>();
  /** Segundos de servicio de hoy. */
  servicioHoy = 0;
  /** Sueldos pagados a empleados jugadores en el último cierre. */
  sueldos: PagoSueldo[] | null = null;
  private ultimas = new Map<SeccionInstantanea, string>();
  private eventos: EventoJuego[] = [];

  constructor(
    readonly partida: Partida,
    private readonly alCerrarDia: (resumen: ResumenDia) => void = () => {},
    readonly opciones: OpcionesSala = {},
  ) {
    if (partida.estado.quebrado) this.fase = 'quiebra';
    else if (!partida.jornada) this.prepararJornada(partida.empezarDia());
    else this.prepararJornada(partida.jornada);
  }

  get jornada(): Restaurant {
    return this.partida.jornada!;
  }

  private prepararJornada(r: Restaurant): void {
    r.otrosActores = [...this.jugadores.values()].map((j) => j.actor);
  }

  // ---------------------------------------------------------------------------
  // Jugadores

  /** Entra un socio. Si ya estaba (reconexión con otra sesión), recupera su chef. */
  entrar(id: string, cuenta: string, nombre: string, ritmo = 1, rol: RolSala = 'socio'): JugadorSala {
    const previo = [...this.jugadores.values()].find((j) => j.cuenta === cuenta);
    if (previo) {
      this.jugadores.delete(previo.id);
      previo.id = id;
      previo.actor.id = id;
      previo.conectado = true;
      previo.ritmo = Math.max(previo.ritmo, ritmo);
      previo.fuera = false;
      previo.rol = rol;
      this.jugadores.set(id, previo);
      return previo;
    }
    const usados = new Set([...this.jugadores.values()].map((j) => j.color));
    const color = COLORES.find((c) => !usados.has(c)) ?? COLORES[this.jugadores.size % COLORES.length];
    const inicio = this.partida.layout.inicioJugador;
    const n = this.jugadores.size;
    const j: JugadorSala = {
      id,
      cuenta,
      nombre,
      color,
      actor: { mano: null, id },
      x: inicio.x + (n % 2 ? 0.8 : -0.8) * Math.ceil(n / 2),
      z: inicio.z,
      rumbo: 0,
      andando: false,
      usando: null,
      trabajando: false,
      conectado: true,
      ritmo,
      fuera: false,
      rol,
    };
    this.jugadores.set(id, j);
    if (this.partida.jornada) this.prepararJornada(this.jornada);
    return j;
  }

  /** Se ha caído la conexión: el chef se queda quieto esperando la reconexión. */
  desconectar(id: string): void {
    const j = this.jugadores.get(id);
    if (!j) return;
    j.conectado = false;
    j.usando = null;
    j.andando = false;
  }

  /** Se va del todo: lo que llevaba en las manos se pierde. */
  salir(id: string): void {
    this.jugadores.delete(id);
    if (this.partida.jornada) this.prepararJornada(this.jornada);
  }

  // ---------------------------------------------------------------------------
  // Clientes jugadores (fase 4)

  /** Comidas y bebidas que se pueden pedir ahora mismo. */
  carta(): { comidas: string[]; bebidas: string[] } {
    const r = this.partida.jornada;
    return { comidas: r?.comidasMenu.map((x) => x.id) ?? [], bebidas: r?.bebidasMenu.map((x) => x.id) ?? [] };
  }

  /** Precio de un pedido según el menú de hoy. */
  precioPedido(pedido: string[]): number {
    return pedido.reduce((s, id) => s + this.partida.precioMenu(id), 0);
  }

  /** ¿Puede entrar a comer? Devuelve el motivo si no. */
  motivoNoComer(cuenta: string, pedido: string[]): string | null {
    if (this.opciones.trabajo) return 'Aquí solo se viene a trabajar';
    const r = this.partida.jornada;
    const noche = r?.fase === 'noche';
    if (this.fase !== 'jugando' || !r || (r.fase !== 'servicio' && !noche)) return 'El restaurante no está sirviendo ahora';
    if ([...this.jugadores.values()].some((j) => j.cuenta === cuenta)) return 'Eres socio: aquí se viene a cocinar';
    const casa = this.opciones.esDeLaCasa?.(cuenta);
    if (casa) return casa;
    if ([...this.visitantes.values()].some((v) => v.cuenta === cuenta && !v.terminado)) return 'Ya estás comiendo aquí';
    const { comidas, bebidas } = this.carta();
    const cfg = this.partida.balance.clienteJugador;
    const nComidas = pedido.filter((x) => comidas.includes(x)).length;
    const nBebidas = pedido.filter((x) => bebidas.includes(x)).length;
    if (!Array.isArray(pedido) || nComidas + nBebidas !== pedido.length) return 'Eso no está en la carta';
    if (noche) {
      // Fase 6: de noche solo hay bar: una o dos bebidas de bar.
      const bar = r.bebidasBar.map((x) => x.id);
      if (nComidas || !pedido.length || pedido.length > 2 || pedido.some((x) => !bar.includes(x))) return 'De noche solo hay bar: pide una o dos bebidas de bar';
      return null;
    }
    if (nComidas < 1 || nComidas > cfg.comidasMax || nBebidas > cfg.bebidasMax) return 'Pide un plato y, si quieres, una bebida';
    return null;
  }

  /** Un jugador entra a comer: se crea su cliente en la puerta. */
  entrarCliente(id: string, cuenta: string, nombre: string, pedido: string[]): Visitante | string {
    const motivo = this.motivoNoComer(cuenta, pedido);
    if (motivo) return motivo;
    const noche = this.jornada.fase === 'noche';
    const tipoBar = this.jornada.tiposCliente.find((t) => t.deNoche)?.id ?? 'normal';
    const c = this.jornada.crearCliente([...pedido], noche ? tipoBar : 'normal', nombre);
    const v: Visitante = { id, cuenta, nombre, clienteId: c.id, pedido: [...pedido], pendiente: null, terminado: false, pagado: 0, resenado: false };
    this.visitantes.set(id, v);
    return v;
  }

  /** El cliente jugador se va (desconexión o salir): si no reseñó, se usa la reseña sugerida. */
  salirCliente(id: string): void {
    const v = this.visitantes.get(id);
    if (!v) return;
    if (v.pendiente) this.resenarVisitante(v, v.pendiente.estrellas);
    else if (!v.terminado && this.partida.jornada) this.jornada.abandonar(v.clienteId);
    this.visitantes.delete(id);
  }

  /** Fase 7: por qué la reseña de este visitante no contará (repetida, novato o misma red que un socio). */
  private avisoResena(v: Visitante): string | null {
    const externo = this.opciones.motivoSinPeso?.(v.cuenta);
    if (externo) return externo;
    const resenas = [...this.partida.estado.resenas, ...(this.partida.jornada?.resenas ?? [])];
    return motivoResenaSinPeso(resenas, v.nombre, this.partida.estado.dia);
  }

  private resenarVisitante(v: Visitante, estrellas: number): boolean {
    const p = v.pendiente;
    if (!p || !this.partida.jornada || !Number.isInteger(estrellas) || estrellas < p.minimo || estrellas > 5) return false;
    const textos = ['', 'Muy mal', 'Flojo', 'Correcto', 'Muy bien', '¡Me encantó!'];
    const motivo = p.evidencias.length && estrellas <= 2 ? p.motivo : estrellas >= 4 && !p.evidencias.length ? textos[estrellas] : p.motivo;
    this.jornada.resenaJugador(v.clienteId, v.nombre, estrellas, motivo, p.evidencias, Boolean(p.aviso));
    v.pendiente = null;
    v.resenado = true;
    return true;
  }

  /** Eventos de los clientes jugadores: pagar, inspirarse y reseña pendiente. */
  private seguirVisitantes(eventos: EventoJuego[]): void {
    if (!this.visitantes.size) return;
    const porCliente = new Map([...this.visitantes.values()].map((v) => [v.clienteId, v]));
    for (const e of eventos) {
      if (!('clienteId' in e)) continue;
      const v = porCliente.get(e.clienteId as number);
      if (!v) continue;
      if (e.tipo === 'cobrado') {
        v.pagado = e.total;
        this.opciones.alPagar?.(v.cuenta, -e.total, `Comida en ${this.partida.estado.dia}`);
        this.opciones.alInspirar?.(v.cuenta);
      } else if (e.tipo === 'resenaPendiente') {
        const aviso = this.avisoResena(v);
        v.pendiente = { estrellas: e.estrellas, motivo: e.motivo, evidencias: e.evidencias, minimo: e.minimo, ...(aviso ? { aviso } : {}) };
      }
    }
    for (const v of this.visitantes.values()) {
      const c = this.jornada.cliente(v.clienteId);
      if (!v.terminado && (!c || c.fase === 'saliendo')) v.terminado = true;
    }
  }

  get conectados(): number {
    return [...this.jugadores.values()].filter((j) => j.conectado).length;
  }

  // ---------------------------------------------------------------------------
  // Intenciones

  /** Aplica lo que pide un socio. Devuelve el resultado de una acción de gestión (si lo era). */
  intencion(id: string, m: Intencion): ResultadoGestion | null {
    const visitante = this.visitantes.get(id);
    if (visitante) {
      if (m?.t === 'resenar') this.resenarVisitante(visitante, Number(m.estrellas));
      return null;
    }
    const j = this.jugadores.get(id);
    if (!j) return null;
    if (m.t === 'siguienteDia') {
      if (this.fase === 'resumen') {
        this.fase = 'jugando';
        this.resumen = null;
        this.statsCierre = null;
        this.pago = null;
        this.sueldos = null;
        for (const o of this.jugadores.values()) o.actor.mano = null;
        this.prepararJornada(this.partida.empezarDia());
      }
      return null;
    }
    if (m.t === 'calle') {
      // Salir a la calle con algo en las manos no vale: se quedaría colgado.
      if (m.fuera && j.actor.mano) {
        this.avisar(j, 'Deja lo que llevas antes de salir');
        return null;
      }
      j.fuera = Boolean(m.fuera);
      j.usando = null;
      if (!j.fuera) {
        // Vuelve a entrar por la puerta.
        const p = this.partida.layout.puerta;
        j.x = p.x;
        j.z = this.partida.layout.sala.maxZ - 0.6;
        j.rumbo = 0;
      }
      return null;
    }
    // Desde la calle solo se gestiona (el panel sigue a mano) o se pasa de día.
    if (j.fuera && m.t !== 'gestion' && m.t !== 'abrir') return null;
    if (this.fase !== 'jugando') return null;
    const r = this.jornada;
    switch (m.t) {
      case 'mover': {
        if (![m.x, m.z, m.rumbo].every(Number.isFinite)) return null;
        // Dentro del local (con un margen para la puerta).
        const s = this.partida.layout.sala;
        const minX = this.partida.ampliado ? this.partida.layout.ampliacion.minX : s.minX;
        const maxX = this.partida.tieneBarra ? this.partida.layout.bar.maxX : s.maxX;
        j.x = Math.min(maxX, Math.max(minX, m.x));
        j.z = Math.min(s.maxZ + 1, Math.max(s.minZ, m.z));
        j.rumbo = m.rumbo;
        j.andando = Boolean(m.andando);
        return null;
      }
      case 'interactuar':
        if (this.alAlcance(j, m.id)) r.como(j.actor, () => r.interactuar(m.id));
        else this.avisar(j, 'Acércate más');
        return null;
      case 'tomarDe':
        if (this.alAlcance(j, m.id) && Number.isInteger(m.indice)) r.como(j.actor, () => r.tomarDe(m.id, m.indice));
        return null;
      case 'usar':
        j.usando = m.id && this.alAlcance(j, m.id) ? m.id : null;
        return null;
      case 'abrir':
        r.abrir();
        return null;
      case 'gestion':
        if (this.opciones.trabajo) return { ok: false, motivo: 'Eres empleado: la gestión es cosa de la casa' };
        if (j.rol === 'contratado') return { ok: false, motivo: 'Eres empleado: la caja, las compras y los precios son cosa de los socios' };
        if (!esAccionGestion(m.accion)) return { ok: false, motivo: 'Acción desconocida' };
        return aplicarGestion(this.partida, m.accion, String(m.valor ?? ''));
    }
    return null;
  }

  private alAlcance(j: JugadorSala, id: string): boolean {
    const r = this.jornada;
    const o = r.estacion(id) ?? r.mesa(id);
    return !!o && Math.hypot(o.x - j.x, o.z - j.z) <= ALCANCE;
  }

  private avisar(j: JugadorSala, motivo: string): void {
    this.eventos.push({ tipo: 'invalido', motivo, de: j.id });
  }

  // ---------------------------------------------------------------------------
  // Tiempo

  /** Un paso del servidor. Devuelve los eventos de la jornada (con su autor). */
  tick(dt: number): EventoJuego[] {
    if (this.fase === 'jugando') {
      const r = this.jornada;
      r.jugadores = [...this.jugadores.values()].filter((j) => j.conectado && !j.fuera).map((j) => ({ x: j.x, z: j.z }));
      for (const j of this.jugadores.values()) {
        j.trabajando = false;
        if (j.usando && j.conectado && !j.fuera) j.trabajando = r.como(j.actor, () => r.usar(j.usando!, dt * j.ritmo));
      }
      this.contarPresencia(r, dt);
      r.update(dt);
      const nuevos = r.sacarEventos();
      this.seguirVisitantes(nuevos);
      this.eventos.push(...nuevos);
      if (r.terminada) this.cerrarDia();
    }
    const salida = this.eventos;
    this.eventos = [];
    return salida;
  }

  /** Fase 5: tiempo de servicio y quién de los contratados está dentro. */
  private contarPresencia(r: Restaurant, dt: number): void {
    if (r.fase !== 'servicio' && r.fase !== 'ultimos' && r.fase !== 'noche') return;
    this.servicioHoy += dt;
    for (const j of this.jugadores.values()) {
      if (j.rol !== 'contratado' || !j.conectado || j.fuera) continue;
      const k = j.cuenta.toLowerCase();
      this.presencia.set(k, (this.presencia.get(k) ?? 0) + dt);
    }
  }

  /**
   * Despedir a un empleado jugador a mitad de día: se le paga el día en curso
   * si ya ha trabajado algo hoy (GDD sección 8). Devuelve lo pagado.
   */
  despedirJugador(contrato: Contrato): number {
    const k = contrato.cuenta.toLowerCase();
    const trabajo = this.presencia.get(k) ?? 0;
    this.presencia.delete(k);
    this.sacarJugador(contrato.cuenta);
    if (trabajo <= 0 || this.partida.estado.quebrado) return 0;
    this.partida.pagarSueldoJugador(contrato.salario);
    const pago: PagoSueldo = { cuenta: contrato.cuenta, nombre: contrato.nombre, rol: contrato.rol, importe: contrato.salario, presente: true, presencia: 1 };
    this.opciones.alSueldo?.(pago);
    return contrato.salario;
  }

  /** Quita de la sala a una cuenta (despedido o renuncia): lo que llevaba se pierde. */
  sacarJugador(cuenta: string): string | null {
    const j = [...this.jugadores.values()].find((x) => x.cuenta.toLowerCase() === cuenta.toLowerCase());
    if (!j) return null;
    this.salir(j.id);
    return j.id;
  }

  /** Paga a los empleados jugadores que vinieron (antes del cierre: cuenta en los gastos del día). */
  private pagarSueldos(): void {
    const contratos = this.opciones.contratos?.() ?? [];
    if (!contratos.length) {
      this.sueldos = null;
    } else {
      this.sueldos = sueldosDelDia(contratos, this.presencia, this.servicioHoy);
      for (const p of this.sueldos) {
        if (!p.presente) continue;
        this.partida.pagarSueldoJugador(p.importe);
        this.opciones.alSueldo?.(p);
      }
    }
    this.presencia.clear();
    this.servicioHoy = 0;
  }

  private cerrarDia(): void {
    // Las reseñas que los clientes jugadores no llegaron a dejar cuentan con lo sugerido.
    for (const v of this.visitantes.values()) if (v.pendiente) this.resenarVisitante(v, v.pendiente.estrellas);
    this.eventos.push(...this.jornada.sacarEventos());
    this.statsCierre = { ...this.jornada.stats };
    const t = this.opciones.trabajo;
    if (t) {
      const sueldo = sueldoTurno(t, this.statsCierre.atendidos);
      this.pago = { sueldo, atendidos: this.statsCierre.atendidos };
      for (const j of this.jugadores.values()) this.opciones.alPagar?.(j.cuenta, sueldo, `Turno en ${t.nombre}`);
    }
    if (!t) this.pagarSueldos();
    // Lo que llevan los socios en las manos cuenta como sobrante (lo recoge sobrantes()).
    this.resumen = this.partida.cerrarDia();
    for (const p of this.sueldos ?? []) {
      this.resumen.avisos.push(
        p.presente
          ? `${p.nombre} cobró ${p.importe} € (${NOMBRE_ROL[p.rol].toLowerCase()})`
          : `${p.nombre} no vino a trabajar (${Math.round(p.presencia * 100)} % del servicio): hoy no cobra`,
      );
    }
    for (const j of this.jugadores.values()) {
      j.actor.mano = null;
      j.usando = null;
    }
    this.fase = this.resumen.quiebra ? 'quiebra' : 'resumen';
    this.alCerrarDia(this.resumen);
  }

  /** ¿Se puede guardar ahora? A mitad de servicio no (se repetiría el día con lo ganado). */
  get guardable(): boolean {
    const j = this.partida.jornada;
    return this.fase !== 'jugando' || !j || j.fase === 'preparacion';
  }

  // ---------------------------------------------------------------------------
  // Instantáneas

  private secciones(): Required<Instantanea> {
    const p = this.partida;
    const enJuego = this.fase === 'jugando' && p.jornada;
    const r = p.jornada;
    const estado = {
      ...p.estado,
      historial: [],
      resenas: p.estado.resenas.slice(-p.balance.partida.resenasParaReputacion),
    };
    return {
      sala: { fase: this.fase, resumen: this.resumen, stats: this.statsCierre, pago: this.pago, trabajo: this.opciones.trabajo?.id ?? null, sueldos: this.sueldos },
      partida: estado,
      jornada: r
        ? { fase: r.fase, tiempo: r.tiempo, tiempoFase: r.tiempoFase, stats: r.stats, resenas: r.resenas, noche: r.turnoNoche }
        : { fase: 'cerrado', tiempo: 0, tiempoFase: 0, stats: null as never, resenas: [] },
      estaciones: enJuego ? r!.estaciones : [],
      mesas: enJuego ? r!.mesas : [],
      clientes: enJuego ? r!.clientes.map((c) => ({ ...c, tipo: c.tipo.id })) : [],
      bots: enJuego
        ? r!.plantilla.bots.map((b) => ({ empleado: b.empleado, x: b.x, z: b.z, rumbo: b.rumbo, mano: b.mano, andando: b.andando, trabajando: b.trabajando, texto: b.texto }))
        : [],
      jugadores: [...this.jugadores.values()].map((j) => ({
        id: j.id,
        cuenta: j.cuenta,
        nombre: j.nombre,
        color: j.color,
        x: j.x,
        z: j.z,
        rumbo: j.rumbo,
        andando: j.andando,
        trabajando: j.trabajando,
        mano: j.actor.mano,
        conectado: j.conectado,
        inspirado: j.ritmo > 1,
        fuera: j.fuera,
        rol: j.rol,
      })),
      visitantes: [...this.visitantes.values()].map((v) => ({
        id: v.id,
        nombre: v.nombre,
        clienteId: v.clienteId,
        pedido: v.pedido,
        pendiente: v.pendiente,
        terminado: v.terminado,
        pagado: v.pagado,
      })),
    };
  }

  /** Instantánea completa (para quien acaba de entrar). No cambia lo ya enviado a los demás. */
  completa(): Instantanea {
    return JSON.parse(JSON.stringify(this.secciones()));
  }

  /** Solo las secciones que han cambiado desde la última llamada (o null si nada). */
  cambios(): Instantanea | null {
    const salida: Record<string, unknown> = {};
    let hay = false;
    for (const [k, v] of Object.entries(this.secciones())) {
      const json = JSON.stringify(v);
      if (this.ultimas.get(k as SeccionInstantanea) === json) continue;
      this.ultimas.set(k as SeccionInstantanea, json);
      salida[k] = JSON.parse(json);
      hay = true;
    }
    return hay ? (salida as Instantanea) : null;
  }
}
