import type { Client } from 'colyseus';
import { CIUDAD, balance, layout, partidaTrabajo, Sala, type Trabajo } from './juego';
import { RECONEXION, SalaJuego, type Auth, type InfoLocal } from './SalaJuego';

type Opciones = { trabajoId: string; cuenta: string; token: string };

/**
 * Turno de trabajo en un restaurante de bots de la ciudad (GDD secciones 12 y 13):
 * una sala por jugador, con la despensa llena y su personal bot. Al cerrar, el
 * sueldo va a la cartera. No se guarda: cada vez que entras empieza un turno.
 */
export class SalaTrabajo extends SalaJuego {
  private trabajo!: Trabajo;

  onCreate(opciones: Opciones): void {
    const t = CIUDAD.trabajos.find((x) => x.id === opciones.trabajoId);
    if (!t) throw new Error('Ese sitio no contrata');
    this.trabajo = t;
    this.sala = new Sala(partidaTrabajo(balance, layout, t, Math.floor(Math.random() * 1e6)), () => {}, {
      trabajo: t,
      alPagar: (cuenta, importe) => {
        this.almacen.moverCartera(cuenta, importe);
        // Fase 5: el turno cuenta como experiencia de cocinero en el perfil de empleo.
        if (importe > 0) this.almacen.diaTrabajado(cuenta, 'cocinero');
      },
    });
    this.maxClients = 1;
    this.iniciar();
  }

  protected info(): InfoLocal {
    return { id: this.trabajo.id, nombre: this.trabajo.nombre, codigo: '', socios: [], dueno: '' };
  }

  protected rol(): 'empleado' {
    return 'empleado';
  }

  onAuth(_client: Client, opciones: Opciones): Auth {
    const cuenta = this.almacen.cuentaDe(opciones?.token);
    if (!cuenta) throw new Error('Inicia sesión otra vez');
    // La sala es de una sola cuenta (filtrada por `cuenta`): nadie entra en el turno de otro.
    if (cuenta.toLowerCase() !== String(opciones?.cuenta ?? '').toLowerCase()) throw new Error('Ese turno es de otra persona');
    return { cuenta };
  }

  onJoin(client: Client): void {
    const cuenta = (client.auth as Auth).cuenta;
    this.sala.entrar(client.sessionId, cuenta, this.almacen.perfil(cuenta).nombre, this.ritmo(cuenta));
    this.bienvenida(client);
  }

  async onDrop(client: Client): Promise<void> {
    this.sala.desconectar(client.sessionId);
    await this.allowReconnection(client, RECONEXION);
  }

  onLeave(client: Client): void {
    this.sala.salir(client.sessionId);
  }
}
