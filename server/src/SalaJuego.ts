import { Room, type Client } from 'colyseus';
import type { Almacen } from './Almacen';
import { CIUDAD, type Intencion, type Sala } from './juego';

/** Pasos por segundo de la simulación (GDD: 20 Hz). */
export const HZ = 20;
/** Segundos para volver tras un corte sin perder el chef (GDD: 60 s). */
export const RECONEXION = 60;

export type Auth = { cuenta: string };

/** Datos del local que recibe quien entra en una sala de cocina. */
export type InfoLocal = { id: string; nombre: string; codigo: string; socios: string[]; dueno: string };

/**
 * Lo común a las salas donde se cocina (restaurante de jugadores y turnos en
 * restaurantes de bots): bucle a 20 Hz, instantáneas, intenciones y reconexión.
 * Toda la lógica vive en `Sala` (la misma simulación del cliente).
 */
export abstract class SalaJuego extends Room {
  static almacen: Almacen;
  protected sala!: Sala;

  protected abstract info(): InfoLocal;
  protected abstract rol(client: Client): 'socio' | 'cliente' | 'empleado' | 'contratado';
  protected alGestion(_ok: boolean): void {}
  protected alPaso(): void {}

  protected get almacen(): Almacen {
    return SalaJuego.almacen;
  }

  /** Ritmo de trabajo de una cuenta (inspirada tras comer fuera). */
  protected ritmo(cuenta: string): number {
    return this.almacen.inspirado(cuenta) ? CIUDAD.inspiracion.ritmo : 1;
  }

  protected iniciar(): void {
    this.autoDispose = true;
    this.setSimulationInterval((ms) => this.paso(ms / 1000), 1000 / HZ);
    this.onMessage('i', (client: Client, m: Intencion) => {
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      const r = this.sala.intencion(client.sessionId, m);
      if (m.t === 'gestion') {
        client.send('gestion', { accion: m.accion, ...(r ?? { ok: false, motivo: 'No se pudo' }) });
        this.alGestion(Boolean(r?.ok));
      }
      if (m.t === 'siguienteDia' || m.t === 'abrir') this.alGestion(true);
    });
  }

  protected bienvenida(client: Client): void {
    const auth = client.auth as Auth;
    client.send('bienvenida', {
      yo: client.sessionId,
      rol: this.rol(client),
      perfil: this.almacen.perfil(auth.cuenta),
      restaurante: this.info(),
      instantanea: this.sala.completa(),
    });
  }

  onReconnect(client: Client): void {
    const j = this.sala.jugadores.get(client.sessionId);
    if (j) j.conectado = true;
    this.bienvenida(client);
  }

  private paso(dt: number): void {
    // Un tick largo (servidor ocupado) no debe saltarse medio servicio.
    const eventos = this.sala.tick(Math.min(dt, 0.25));
    const cambios = this.sala.cambios();
    if (cambios) this.broadcast('s', cambios);
    if (eventos.length) this.broadcast('e', eventos);
    this.alPaso();
  }
}
