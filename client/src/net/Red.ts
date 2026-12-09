import { Client, type Room } from '@colyseus/sdk';
import type { EventoJuego } from '../sim/types';
import type { Instantanea, Intencion } from '../sim/Sala';

/**
 * Conexión con el servidor de Fogones Online (fase 3). El mismo servidor sirve
 * el juego, así que por defecto se habla con el mismo origen. Con el servidor de
 * desarrollo de Vite (puerto 5188) no hay servidor de juego en el mismo origen:
 * hay que indicarlo con `?servidor=http://127.0.0.1:2567`.
 */
export function urlServidor(): string | null {
  const forzado = new URLSearchParams(location.search).get('servidor');
  if (forzado) return forzado.replace(/\/$/, '');
  if (location.port === '5188') return null;
  return location.origin;
}

export type Sesion = { token: string; nombre: string };

export type ResumenRestaurante = {
  id: string;
  nombre: string;
  dueno: string;
  socios: string[];
  codigo: string;
  dia: number;
  caja: number;
  quebrado: boolean;
  conectados: number;
};

const CLAVE_SESION = 'fogones-sesion-v1';

/** API de cuentas y restaurantes (HTTP). */
export class Api {
  private readonly base = urlServidor();

  get url(): string {
    return this.base ?? location.origin;
  }

  get sesion(): Sesion | null {
    try {
      return JSON.parse(localStorage.getItem(CLAVE_SESION) ?? 'null');
    } catch {
      return null;
    }
  }

  set sesion(s: Sesion | null) {
    try {
      if (s) localStorage.setItem(CLAVE_SESION, JSON.stringify(s));
      else localStorage.removeItem(CLAVE_SESION);
    } catch {
      // Sin almacenamiento: la sesión dura lo que la pestaña.
    }
  }

  /** ¿Hay servidor? (si el juego se abrió como sitio estático, no). */
  async disponible(): Promise<boolean> {
    if (this.base === null) return false;
    // Dos intentos: con el juego arrancando, la primera respuesta puede tardar.
    for (const espera of [4000, 8000]) {
      try {
        const r = await fetch(`${this.url}/api/estado`, { signal: AbortSignal.timeout(espera) });
        return r.ok && (await r.json()).ok === true;
      } catch {
        // Sin servidor (sitio estático) o lento: se reintenta una vez.
      }
    }
    return false;
  }

  private async llamar<T>(ruta: string, cuerpo?: unknown): Promise<T> {
    let r: Response;
    try {
      r = await fetch(this.url + ruta, {
        method: cuerpo === undefined ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.sesion ? { Authorization: `Bearer ${this.sesion.token}` } : {}),
        },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      });
    } catch {
      throw new Error('No hay conexión con el servidor');
    }
    const datos = await r.json().catch(() => ({}));
    if (r.status === 401) this.sesion = null;
    if (!r.ok) throw new Error(datos.error ?? 'Error del servidor');
    return datos as T;
  }

  async registrar(nombre: string, contrasena: string): Promise<Sesion> {
    return (this.sesion = await this.llamar<Sesion>('/api/registro', { nombre, contrasena }));
  }

  async entrar(nombre: string, contrasena: string): Promise<Sesion> {
    return (this.sesion = await this.llamar<Sesion>('/api/entrar', { nombre, contrasena }));
  }

  salir(): void {
    this.sesion = null;
  }

  yo(): Promise<{ nombre: string; restaurantes: ResumenRestaurante[] }> {
    return this.llamar('/api/yo');
  }

  crear(nombre: string): Promise<{ id: string; codigo: string }> {
    return this.llamar('/api/restaurantes', { nombre });
  }

  unirse(codigo: string): Promise<{ id: string; nombre: string }> {
    return this.llamar('/api/unirse', { codigo });
  }
}

export type Bienvenida = {
  yo: string;
  restaurante: { id: string; nombre: string; codigo: string; socios: string[]; dueno: string };
  instantanea: Instantanea;
};

export type RespuestaGestion = { accion: string; ok: boolean; mensaje?: string; motivo?: string };

/** Sala en tiempo real de un restaurante (Colyseus). Reconecta sola tras un corte. */
export class Conexion {
  alBienvenida: (b: Bienvenida) => void = () => {};
  alInstantanea: (s: Instantanea) => void = () => {};
  alEventos: (e: EventoJuego[]) => void = () => {};
  alGestion: (r: RespuestaGestion) => void = () => {};
  alCaida: () => void = () => {};
  alVuelta: () => void = () => {};
  alSalir: (motivo: string) => void = () => {};

  private sala: Room | null = null;
  private saliendo = false;

  constructor(private readonly api: Api) {}

  get id(): string {
    return this.sala?.sessionId ?? '';
  }

  /** Entra en la sala del restaurante; resuelve con la primera bienvenida. */
  conectar(restauranteId: string): Promise<Bienvenida> {
    const sesion = this.api.sesion;
    if (!sesion) return Promise.reject(new Error('Inicia sesión primero'));
    const cliente = new Client(this.api.url);
    return new Promise((ok, mal) => {
      let primera = true;
      cliente
        .joinOrCreate('restaurante', { restauranteId, token: sesion.token })
        .then((sala) => {
          this.sala = sala;
          sala.reconnection.maxRetries = 30;
          sala.onMessage('bienvenida', (b: Bienvenida) => {
            if (primera) {
              primera = false;
              ok(b);
            } else this.alBienvenida(b);
          });
          sala.onMessage('s', (s: Instantanea) => this.alInstantanea(s));
          sala.onMessage('e', (e: EventoJuego[]) => this.alEventos(e));
          sala.onMessage('gestion', (r: RespuestaGestion) => this.alGestion(r));
          sala.onDrop(() => this.alCaida());
          sala.onReconnect(() => this.alVuelta());
          sala.onLeave((code) => {
            this.sala = null;
            if (!this.saliendo) this.alSalir(code === 4000 ? 'El servidor ha cerrado la sala' : 'Se perdió la conexión con el servidor');
          });
        })
        .catch((e: Error) => mal(new Error(e.message || 'No se pudo entrar en la sala')));
    });
  }

  enviar(i: Intencion): void {
    this.sala?.send('i', i);
  }

  async salir(): Promise<void> {
    this.saliendo = true;
    await this.sala?.leave().catch(() => {});
    this.sala = null;
  }
}
