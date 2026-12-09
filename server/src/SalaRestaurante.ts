import type { Client } from 'colyseus';
import type { FichaRestaurante } from './Almacen';
import { CIUDAD, cargarPartida, Sala } from './juego';
import { RECONEXION, SalaJuego, type Auth, type InfoLocal } from './SalaJuego';

type Opciones = { restauranteId: string; token: string; rol?: 'cliente'; pedido?: string[] };
type AuthRestaurante = Auth & { cliente: boolean; pedido: string[] };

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
    this.sala = new Sala(cargarPartida(ficha.partida), () => this.guardar(true), {
      alPagar: (cuenta, importe) => this.almacen.moverCartera(cuenta, importe),
      alInspirar: (cuenta) => this.almacen.inspirar(cuenta, CIUDAD.inspiracion.minutos),
    });
    this.maxClients = 4 + MAX_VISITANTES;
    this.publicar();
    this.iniciar();
  }

  protected info(): InfoLocal {
    const f = this.ficha;
    return { id: f.id, nombre: f.nombre, codigo: f.codigo, socios: f.socios, dueno: f.dueno };
  }

  protected rol(client: Client): 'socio' | 'cliente' {
    return (client.auth as AuthRestaurante).cliente ? 'cliente' : 'socio';
  }

  onAuth(_client: Client, opciones: Opciones): AuthRestaurante {
    const cuenta = this.almacen.cuentaDe(opciones?.token);
    if (!cuenta) throw new Error('Inicia sesión otra vez');
    const ficha = this.almacen.restaurante(opciones?.restauranteId);
    if (!ficha) throw new Error('Ese restaurante no existe');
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
      this.sala.entrar(client.sessionId, auth.cuenta, nombre, this.ritmo(auth.cuenta));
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

  /** Estado visible desde la ciudad: preparando, abierto (sirviendo) o cerrando. */
  private publicar(): void {
    const r = this.sala.partida.jornada;
    const estado = this.sala.fase !== 'jugando' ? 'cerrando' : r?.fase === 'servicio' ? 'abierto' : r?.fase === 'preparacion' ? 'preparando' : 'cerrando';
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
