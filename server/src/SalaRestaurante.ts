import { Room, type Client } from 'colyseus';
import type { Almacen, FichaRestaurante } from './Almacen';
import { cargarPartida, Sala, type Intencion } from './juego';

type Auth = { cuenta: string };
type Opciones = { restauranteId: string; token: string };

/** Pasos por segundo de la simulación (GDD: 20 Hz). */
const HZ = 20;
/** Segundos para volver tras un corte sin perder el chef (GDD: 60 s). */
const RECONEXION = 60;
/** Cada cuánto se guarda en disco mientras se prepara el día. */
const GUARDADO_MS = 60_000;

/**
 * Sala Colyseus de un restaurante: una por restaurante abierto. Toda la lógica
 * vive en `Sala` (la misma simulación del cliente); aquí solo hay red y disco.
 */
export class SalaRestaurante extends Room {
  static almacen: Almacen;

  private ficha!: FichaRestaurante;
  private sala!: Sala;
  private ultimoGuardado = Date.now();

  onCreate(opciones: Opciones): void {
    const ficha = SalaRestaurante.almacen.restaurante(opciones.restauranteId);
    if (!ficha) throw new Error('Restaurante desconocido');
    this.ficha = ficha;
    this.sala = new Sala(cargarPartida(ficha.partida), () => this.guardar(true));
    this.maxClients = 4;
    this.autoDispose = true;
    this.setMetadata({ restauranteId: ficha.id, nombre: ficha.nombre });
    this.setSimulationInterval((ms) => this.paso(ms / 1000), 1000 / HZ);

    this.onMessage('i', (client: Client, m: Intencion) => {
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      const r = this.sala.intencion(client.sessionId, m);
      if (m.t === 'gestion') {
        client.send('gestion', { accion: m.accion, ...(r ?? { ok: false, motivo: 'No se pudo' }) });
        if (r?.ok) this.guardar();
      }
      if (m.t === 'siguienteDia' || m.t === 'abrir') this.guardar();
    });
  }

  onAuth(_client: Client, opciones: Opciones): Auth {
    const cuenta = SalaRestaurante.almacen.cuentaDe(opciones?.token);
    if (!cuenta) throw new Error('Inicia sesión otra vez');
    const ficha = SalaRestaurante.almacen.restaurante(opciones?.restauranteId);
    if (!ficha || !SalaRestaurante.almacen.esSocio(ficha, cuenta)) throw new Error('No eres socio de ese restaurante');
    return { cuenta };
  }

  onJoin(client: Client, _opciones: Opciones, auth: Auth): void {
    const cuenta = (client.auth as Auth | undefined)?.cuenta ?? auth.cuenta;
    this.sala.entrar(client.sessionId, cuenta, cuenta);
    client.send('bienvenida', {
      yo: client.sessionId,
      restaurante: { id: this.ficha.id, nombre: this.ficha.nombre, codigo: this.ficha.codigo, socios: this.ficha.socios, dueno: this.ficha.dueno },
      instantanea: this.sala.completa(),
    });
  }

  async onDrop(client: Client): Promise<void> {
    this.sala.desconectar(client.sessionId);
    await this.allowReconnection(client, RECONEXION);
  }

  onReconnect(client: Client): void {
    const j = this.sala.jugadores.get(client.sessionId);
    if (j) j.conectado = true;
    client.send('bienvenida', {
      yo: client.sessionId,
      restaurante: { id: this.ficha.id, nombre: this.ficha.nombre, codigo: this.ficha.codigo, socios: this.ficha.socios, dueno: this.ficha.dueno },
      instantanea: this.sala.completa(),
    });
  }

  onLeave(client: Client): void {
    this.sala.salir(client.sessionId);
    this.guardar();
  }

  onDispose(): void {
    this.guardar();
  }

  private paso(dt: number): void {
    // Un tick largo (servidor ocupado) no debe saltarse medio servicio.
    const eventos = this.sala.tick(Math.min(dt, 0.25));
    const cambios = this.sala.cambios();
    if (cambios) this.broadcast('s', cambios);
    if (eventos.length) this.broadcast('e', eventos);
    if (Date.now() - this.ultimoGuardado > GUARDADO_MS) this.guardar();
  }

  /** Guarda la partida si no se está a mitad de servicio (o siempre, al cerrar el día). */
  private guardar(forzar = false): void {
    if (!forzar && !this.sala.guardable) return;
    this.ultimoGuardado = Date.now();
    const ficha = SalaRestaurante.almacen.restaurante(this.ficha.id) ?? this.ficha;
    ficha.partida = this.sala.partida.serializar();
    SalaRestaurante.almacen.guardar(ficha);
  }
}
