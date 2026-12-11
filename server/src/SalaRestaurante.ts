import type { Client } from 'colyseus';
import type { FichaRestaurante } from './Almacen';
import { CIUDAD, cargarPartida, Sala } from './juego';
import { EMPLEO, type Contrato } from '../../client/src/sim/Empleo';
import { sumarDia } from '../../client/src/sim/Logros';
import { anotarDia } from '../../client/src/sim/Rankings';
import type { ResumenDia } from '../../client/src/sim/Partida';
import { RECONEXION, SalaJuego, type Auth, type InfoLocal } from './SalaJuego';

type Opciones = { restauranteId: string; token: string; rol?: 'cliente' | 'contratado'; pedido?: string[] };
type AuthRestaurante = Auth & { cliente: boolean; contratado?: boolean; pedido: string[] };

/** Cada cuánto se guarda en disco mientras se prepara el día. */
const GUARDADO_MS = 60_000;
/** Clientes jugadores a la vez en un restaurante. */
const MAX_VISITANTES = 8;

/**
 * Sala Colyseus de un restaurante de jugadores: una por restaurante abierto.
 * Dentro están sus socios (cocinan) y, en el servicio, jugadores que vienen a
 * comer (fase 4). Sin socios dentro, el restaurante está cerrado.
 */
export class SalaRestaurante extends SalaJuego {
  private ficha!: FichaRestaurante;
  private ultimoGuardado = Date.now();
  private estadoPublico = '';

  onCreate(opciones: Opciones): void {
    const ficha = this.almacen.restaurante(opciones.restauranteId);
    if (!ficha) throw new Error('Restaurante desconocido');
    this.ficha = ficha;
    this.sala = new Sala(cargarPartida(ficha.partida), (resumen) => this.alCerrar(resumen), {
      alPagar: (cuenta, importe) => {
        this.almacen.moverCartera(cuenta, importe);
        // Un cliente jugador pagó su comida: cuenta para «Buen vecino».
        if (importe < 0) this.almacen.visita(cuenta, this.ficha.id);
      },
      alInspirar: (cuenta) => this.almacen.inspirar(cuenta, CIUDAD.inspiracion.minutos),
      // Fase 5: sueldos de los jugadores contratados, de la caja a su cartera.
      contratos: () => this.almacen.restaurante(this.ficha.id)?.empleados ?? [],
      alSueldo: (pago) => {
        this.almacen.moverCartera(pago.cuenta, pago.importe);
        this.almacen.diaTrabajado(pago.cuenta, pago.rol, this.ficha.id);
        this.almacen.avisar(pago.cuenta, `Has cobrado ${pago.importe} € en ${this.ficha.nombre}`);
      },
      // Fase 7 (antiabuso): la gente de la casa no viene como cliente; reseñas desde la red de un socio no cuentan.
      esDeLaCasa: (cuenta) => {
        const f = this.almacen.restaurante(this.ficha.id) ?? this.ficha;
        if (this.almacen.esSocio(f, cuenta)) return 'Eres socio: aquí se viene a cocinar';
        if (this.almacen.contratoEn(f, cuenta)) return 'Trabajas aquí: no puedes venir como cliente';
        return null;
      },
      motivoSinPeso: (cuenta) => this.almacen.motivoResenaSinPeso(this.almacen.restaurante(this.ficha.id) ?? this.ficha, cuenta),
    });
    this.maxClients = 4 + EMPLEO.maxEmpleadosPorRestaurante + MAX_VISITANTES;
    this.publicar();
    this.iniciar();
  }

  protected info(): InfoLocal {
    const f = this.ficha;
    return { id: f.id, nombre: f.nombre, codigo: f.codigo, socios: f.socios, dueno: f.dueno };
  }

  protected rol(client: Client): 'socio' | 'cliente' | 'contratado' {
    const a = client.auth as AuthRestaurante;
    return a.cliente ? 'cliente' : a.contratado ? 'contratado' : 'socio';
  }

  onAuth(_client: Client, opciones: Opciones): AuthRestaurante {
    const cuenta = this.almacen.cuentaDe(opciones?.token);
    if (!cuenta) throw new Error('Inicia sesión otra vez');
    const ficha = this.almacen.restaurante(opciones?.restauranteId);
    if (!ficha) throw new Error('Ese restaurante no existe');
    if (opciones?.rol === 'contratado') {
      if (!this.almacen.contratoEn(ficha, cuenta)) throw new Error('Ya no trabajas en este restaurante');
      return { cuenta, cliente: false, contratado: true, pedido: [] };
    }
    if (opciones?.rol !== 'cliente') {
      if (!this.almacen.esSocio(ficha, cuenta)) throw new Error('No eres socio de ese restaurante');
      return { cuenta, cliente: false, pedido: [] };
    }
    // Viene a comer: tiene que haber servicio, carta y dinero en la cartera.
    const pedido = Array.isArray(opciones.pedido) ? opciones.pedido.map(String).slice(0, 4) : [];
    const motivo = this.sala.motivoNoComer(cuenta, pedido);
    if (motivo) throw new Error(motivo);
    if (this.sala.visitantes.size >= MAX_VISITANTES) throw new Error('No caben más clientes ahora');
    const necesita = Math.ceil(this.sala.precioPedido(pedido) * CIUDAD.visita.margenCartera);
    if (this.almacen.perfil(cuenta).cartera < necesita) throw new Error(`Necesitas al menos ${necesita} € en la cartera`);
    return { cuenta, cliente: true, pedido };
  }

  onJoin(client: Client): void {
    const auth = client.auth as AuthRestaurante;
    const nombre = this.almacen.perfil(auth.cuenta).nombre;
    if (auth.cliente) {
      const v = this.sala.entrarCliente(client.sessionId, auth.cuenta, nombre, auth.pedido);
      if (typeof v === 'string') throw new Error(v);
    } else {
      this.sala.entrar(client.sessionId, auth.cuenta, nombre, this.ritmo(auth.cuenta), auth.contratado ? 'contratado' : 'socio');
      // Antiabuso: un socio dentro mantiene viva la parcela (y la recupera si la había perdido).
      const ficha = this.almacen.restaurante(this.ficha.id);
      if (ficha && !auth.contratado) this.almacen.actividad(ficha);
    }
    this.bienvenida(client);
  }

  async onDrop(client: Client): Promise<void> {
    this.sala.desconectar(client.sessionId);
    await this.allowReconnection(client, (client.auth as AuthRestaurante).cliente ? 20 : RECONEXION);
  }

  onLeave(client: Client): void {
    if ((client.auth as AuthRestaurante).cliente) {
      this.sala.salirCliente(client.sessionId);
      return;
    }
    this.sala.salir(client.sessionId);
    this.guardar();
    // Sin socios el restaurante cierra: los clientes jugadores se van.
    if (this.sala.jugadores.size === 0) {
      for (const c of this.clients) if ((c.auth as AuthRestaurante | undefined)?.cliente) c.leave(4001, 'El restaurante ha cerrado');
    }
  }

  /** Fase 5: despedir a un jugador contratado desde la API. Devuelve lo que se le paga del día. */
  despedir(contrato: Contrato, motivo: string): number {
    const pagado = this.sala.despedirJugador(contrato);
    this.echar(contrato.cuenta, motivo);
    this.guardar();
    return pagado;
  }

  /** Cuentas con chef dentro de la sala ahora. */
  cuentasDentro(): string[] {
    return [...this.sala.jugadores.values()].filter((j) => j.conectado).map((j) => j.cuenta);
  }

  /** Saca a una cuenta de la sala (ya no trabaja aquí). */
  echar(cuenta: string, motivo: string): void {
    this.sala.sacarJugador(cuenta);
    for (const c of this.clients) {
      const a = c.auth as AuthRestaurante | undefined;
      if (a?.contratado && a.cuenta.toLowerCase() === cuenta.toLowerCase()) c.leave(4002, motivo);
    }
  }

  /** Al cerrar el día: si el restaurante quiebra, todos los empleados quedan despedidos (GDD 13). */
  private alCerrar(resumen: ResumenDia): void {
    const ficha = this.almacen.restaurante(this.ficha.id);
    if (ficha) {
      ficha.historial = anotarDia(ficha.historial, { t: Date.now(), ingresos: resumen.ventas + resumen.propinas, clientes: resumen.atendidos });
      ficha.ultimaActividad = Date.now();
    }
    this.guardar(true);
    this.contarLogros(resumen);
    if (!resumen.quiebra) return;
    for (const c of [...(ficha?.empleados ?? [])]) {
      this.almacen.terminarContrato(this.ficha.id, c.cuenta, 'quiebra');
      this.echar(c.cuenta, `${this.ficha.nombre} ha quebrado: te has quedado sin trabajo`);
    }
    this.almacen.retirarOfertasDe(this.ficha.id);
  }

  /** Fase 7: el día cuenta para los logros de quien estuvo cocinando (socios y contratados). */
  private contarLogros(resumen: ResumenDia): void {
    const p = this.sala.partida;
    const ficha = this.almacen.restaurante(this.ficha.id);
    const hechos = {
      resumen,
      localGrande: p.siguienteLocal === null,
      plantilla: p.estado.personal.length + (ficha?.empleados?.length ?? 0),
    };
    const cuentas = new Set([...this.sala.jugadores.values()].map((j) => j.cuenta.toLowerCase()));
    for (const cuenta of cuentas) this.almacen.contar(cuenta, (c) => sumarDia(c, hechos));
  }

  onDispose(): void {
    this.guardar();
  }

  protected alGestion(ok: boolean): void {
    if (ok) this.guardar();
  }

  protected alPaso(): void {
    this.publicar();
    if (Date.now() - this.ultimoGuardado > GUARDADO_MS) this.guardar();
  }

  /** Estado visible desde la ciudad: preparando, abierto (sirviendo), bar (turno de noche) o cerrando. */
  private publicar(): void {
    const r = this.sala.partida.jornada;
    const estado = this.sala.fase !== 'jugando' ? 'cerrando' : r?.fase === 'servicio' ? 'abierto' : r?.fase === 'noche' ? 'bar' : r?.fase === 'preparacion' ? 'preparando' : 'cerrando';
    if (estado === this.estadoPublico) return;
    this.estadoPublico = estado;
    this.setMetadata({ restauranteId: this.ficha.id, nombre: this.ficha.nombre, estado });
  }

  /** Guarda la partida si no se está a mitad de servicio (o siempre, al cerrar el día). */
  private guardar(forzar = false): void {
    if (!forzar && !this.sala.guardable) return;
    this.ultimoGuardado = Date.now();
    const ficha = this.almacen.restaurante(this.ficha.id) ?? this.ficha;
    ficha.partida = this.sala.partida.serializar();
    this.almacen.guardar(ficha);
  }
}
