import { Room, matchMaker, type Client } from 'colyseus';
import type { Almacen } from './Almacen';
import { CIUDAD, limitesCiudad } from './juego';
import { resumenPublico, type Parcela } from './publico';

type Auth = { cuenta: string; nombre: string };
type Paseante = { id: string; cuenta: string; nombre: string; color: number; x: number; z: number; rumbo: number; andando: boolean };
type MensajeChat = { nombre: string; texto: string; t: number };

const COLORES = [0xe76f51, 0x2a9d8f, 0x8e5ea2, 0xe9c46a, 0x457b9d, 0xd1495b, 0x66a182, 0xf4a259];

/**
 * Sala de la ciudad (GDD secciones 12 y 15): una para todo el servidor. Lleva
 * las posiciones de quienes pasean (~10 Hz), el estado de las parcelas y el chat
 * de la plaza. Entrar en un restaurante es salir de esta sala y entrar en la suya.
 */
export class SalaCiudad extends Room {
  static almacen: Almacen;
  private readonly paseantes = new Map<string, Paseante>();
  private readonly chat: MensajeChat[] = [];
  private readonly ultimoChat = new Map<string, number>();
  private parcelas: Parcela[] = [];
  private ultimasPosiciones = '';
  private ultimasParcelas = '';
  private reloj = 0;

  onCreate(): void {
    this.maxClients = 200;
    this.autoDispose = true;
    this.onMessage('mover', (client: Client, m: { x: number; z: number; rumbo: number; andando: boolean }) => {
      const p = this.paseantes.get(client.sessionId);
      if (!p || !m || ![m.x, m.z, m.rumbo].every(Number.isFinite)) return;
      const l = limitesCiudad(Math.max(0, ...this.parcelas.map((x) => x.parcela + 1)));
      p.x = Math.min(l.maxX, Math.max(l.minX, m.x));
      p.z = Math.min(l.maxZ, Math.max(l.minZ, m.z));
      p.rumbo = m.rumbo;
      p.andando = Boolean(m.andando);
    });
    this.onMessage('chat', (client: Client, m: { texto: string }) => {
      const p = this.paseantes.get(client.sessionId);
      const texto = String(m?.texto ?? '').replace(/\s+/g, ' ').trim().slice(0, CIUDAD.chat.maxCaracteres);
      if (!p || !texto) return;
      if (SalaCiudad.almacen.silenciada(p.cuenta)) {
        client.send('chat', { nombre: 'Moderación', texto: 'Tu cuenta está silenciada: no puedes escribir en el chat', t: Date.now() });
        return;
      }
      const ahora = Date.now();
      if (ahora - (this.ultimoChat.get(p.cuenta) ?? 0) < CIUDAD.chat.segundosEntreMensajes * 1000) return;
      this.ultimoChat.set(p.cuenta, ahora);
      const mensaje = { nombre: p.nombre, texto, t: ahora };
      this.chat.push(mensaje);
      if (this.chat.length > CIUDAD.chat.historial) this.chat.shift();
      this.broadcast('chat', mensaje);
    });
    this.setSimulationInterval((ms) => this.paso(ms), 1000 / CIUDAD.hz);
    void this.actualizarParcelas();
  }

  onAuth(_client: Client, opciones: { token: string }): Auth {
    const cuenta = SalaCiudad.almacen.cuentaDe(opciones?.token);
    if (!cuenta) throw new Error('Inicia sesión otra vez');
    return { cuenta, nombre: SalaCiudad.almacen.perfil(cuenta).nombre };
  }

  async onJoin(client: Client, opciones: { x?: number; z?: number }): Promise<void> {
    const { cuenta, nombre } = client.auth as Auth;
    const usados = new Set([...this.paseantes.values()].map((p) => p.color));
    const color = COLORES.find((c) => !usados.has(c)) ?? COLORES[this.paseantes.size % COLORES.length];
    const inicio = CIUDAD.mapa.inicio;
    const x = Number.isFinite(opciones?.x) ? Number(opciones.x) : inicio.x;
    const z = Number.isFinite(opciones?.z) ? Number(opciones.z) : inicio.z;
    this.paseantes.set(client.sessionId, { id: client.sessionId, cuenta, nombre, color, x, z, rumbo: 0, andando: false });
    await this.actualizarParcelas();
    client.send('bienvenida', {
      yo: client.sessionId,
      perfil: SalaCiudad.almacen.perfil(cuenta),
      paseantes: [...this.paseantes.values()],
      parcelas: this.parcelas,
      chat: this.chat,
    });
  }

  async onDrop(client: Client): Promise<void> {
    await this.allowReconnection(client, 20);
  }

  onReconnect(client: Client): void {
    client.send('bienvenida', {
      yo: client.sessionId,
      perfil: SalaCiudad.almacen.perfil((client.auth as Auth).cuenta),
      paseantes: [...this.paseantes.values()],
      parcelas: this.parcelas,
      chat: this.chat,
    });
  }

  onLeave(client: Client): void {
    this.paseantes.delete(client.sessionId);
  }

  private paso(ms: number): void {
    const posiciones = JSON.stringify([...this.paseantes.values()].map((p) => [p.id, p.x.toFixed(2), p.z.toFixed(2), p.rumbo.toFixed(2), p.andando]));
    if (posiciones !== this.ultimasPosiciones) {
      this.ultimasPosiciones = posiciones;
      this.broadcast('j', [...this.paseantes.values()]);
    }
    this.reloj += ms;
    if (this.reloj >= 2000) {
      this.reloj = 0;
      void this.actualizarParcelas(true);
    }
  }

  /** Estado de las parcelas: datos guardados + salas abiertas ahora mismo. */
  private async actualizarParcelas(avisar = false): Promise<void> {
    const salas = await matchMaker.query({ name: 'restaurante' });
    // Antiabuso: los restaurantes abandonados dejan la parcela para quien juega.
    SalaCiudad.almacen.dormirInactivos(Date.now(), salas.map((s) => String(s.metadata?.restauranteId)));
    this.parcelas = SalaCiudad.almacen.enCiudad().map((f) => {
      const viva = salas.find((s) => s.metadata?.restauranteId === f.id);
      const seBusca = SalaCiudad.almacen.ofertasDe(f.id).filter((o) => !o.a).map((o) => o.rol);
      return resumenPublico(f, viva?.metadata?.estado as string | undefined, seBusca);
    });
    const json = JSON.stringify(this.parcelas);
    if (avisar && json !== this.ultimasParcelas) this.broadcast('p', this.parcelas);
    this.ultimasParcelas = json;
  }
}
