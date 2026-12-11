import { Client, type Room } from '@colyseus/sdk';
import type { EventoJuego } from '../sim/types';
import type { Instantanea, Intencion } from '../sim/Sala';
import type { Resena } from '../sim/types';

/**
 * Conexión con el servidor de Fogones Online (fase 3). El mismo servidor sirve
 * el juego, así que por defecto se habla con el mismo origen. Con el servidor de
 * desarrollo de Vite (puerto 5188) no hay servidor de juego en el mismo origen:
 * hay que indicarlo con `?servidor=http://127.0.0.1:2567`.
 */
export function urlServidor(): string | null {
  const forzado = new URLSearchParams(location.search).get('servidor');
  if (forzado) return forzado.replace(/\/$/, '');
  // `?pruebas` es el banco de pruebas sin servidor (modo local, solo para las pruebas automáticas).
  if (new URLSearchParams(location.search).has('pruebas')) return null;
  // En desarrollo con Vite, el servidor de juego va aparte en el puerto 2567.
  if (location.port === '5188') return `${location.protocol}//${location.hostname}:2567`;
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

  /** La dirección contesta pero no es el servidor del juego (sitio estático). */
  sinServidor = false;

  /** ¿Hay servidor? (si el juego se abrió como sitio estático, no). */
  async disponible(): Promise<boolean> {
    if (this.base === null) return false;
    // Dos intentos: con el juego arrancando, la primera respuesta puede tardar.
    for (const espera of [5000, 10000]) {
      try {
        const r = await fetch(`${this.url}/api/estado`, { signal: AbortSignal.timeout(espera) });
        if (r.status >= 500) continue; // Arrancando o despertando (Render): se reintenta.
        let datos: { ok?: boolean; juego?: string } | null = null;
        try {
          datos = await r.json();
        } catch (e) {
          // Se cortó leyendo la respuesta (lenta): se reintenta. Si no es JSON, no es el servidor.
          if ((e as Error).name === 'TimeoutError' || (e as Error).name === 'AbortError') continue;
        }
        const hay = r.ok && datos?.ok === true && datos?.juego === 'Fogones Online';
        // Contesta, pero no es el servidor de Fogones (p. ej. un sitio estático): no sirve reintentar.
        this.sinServidor = !hay;
        return hay;
      } catch {
        // Sin respuesta (sin red o lento): se reintenta.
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

  yo(): Promise<Perfil & { inspirado: boolean; admin?: boolean; silenciada?: boolean; restaurantes: ResumenRestaurante[]; trabajo: (Contrato & { restauranteId: string; restaurante: string }) | null }> {
    return this.llamar('/api/yo');
  }

  ficha(id: string): Promise<Ficha> {
    return this.llamar(`/api/restaurantes/${encodeURIComponent(id)}/ficha`);
  }

  reabrir(id: string): Promise<{ ok: true; cartera: number }> {
    return this.llamar(`/api/restaurantes/${encodeURIComponent(id)}/reabrir`, {});
  }

  crear(nombre: string): Promise<{ id: string; codigo: string }> {
    return this.llamar('/api/restaurantes', { nombre });
  }

  unirse(codigo: string): Promise<{ id: string; nombre: string }> {
    return this.llamar('/api/unirse', { codigo });
  }

  /** Lo pendiente: invitaciones, ofertas de trabajo, valoraciones y noticias (y "sigo conectado"). */
  avisos(): Promise<Avisos> {
    return this.llamar('/api/avisos');
  }

  // Fase 7: logros y rankings

  /** Antiabuso: denunciar un mensaje del chat, una reseña o una cuenta. */
  reportar(datos: { tipo: 'chat' | 'resena' | 'cuenta'; contra: string; contenido?: string; comentario?: string; restauranteId?: string }): Promise<{ ok: true; id: string }> {
    return this.llamar('/api/reportar', datos);
  }

  /** Moderación (solo cuentas de FOGONES_ADMIN). */
  moderacion(): Promise<{ reportes: Reporte[] }> {
    return this.llamar('/api/moderacion');
  }

  moderar(id: string, accion: 'descartar' | 'silenciar'): Promise<Reporte> {
    return this.llamar(`/api/moderacion/${encodeURIComponent(id)}`, { accion });
  }

  logros(): Promise<{ logros: Logro[] }> {
    return this.llamar('/api/logros');
  }

  rankings(): Promise<Rankings> {
    return this.llamar('/api/rankings');
  }

  // Fase 5: empleo entre jugadores

  empleo(): Promise<MiEmpleo> {
    return this.llamar('/api/empleo');
  }

  buscarTrabajo(si: boolean): Promise<{ ok: true }> {
    return this.llamar('/api/empleo/buscar', { si });
  }

  renunciar(): Promise<{ ok: true }> {
    return this.llamar('/api/empleo/renunciar', {});
  }

  empleoRestaurante(id: string): Promise<EmpleoRestaurante> {
    return this.llamar(`/api/restaurantes/${encodeURIComponent(id)}/empleo`);
  }

  ofrecer(id: string, rol: string, salario: number, a?: string): Promise<{ ok: true; oferta: Oferta }> {
    return this.llamar(`/api/restaurantes/${encodeURIComponent(id)}/ofertas`, { rol, salario, a });
  }

  despedir(id: string, cuenta: string): Promise<{ ok: true; pagado: number }> {
    return this.llamar(`/api/restaurantes/${encodeURIComponent(id)}/despedir`, { cuenta });
  }

  retirarOferta(id: string): Promise<{ ok: true }> {
    return this.llamar(`/api/ofertas/${encodeURIComponent(id)}/retirar`, {});
  }

  responderOferta(id: string, aceptar: boolean): Promise<{ id?: string; nombre?: string; parcela?: number | null }> {
    return this.llamar(`/api/ofertas/${encodeURIComponent(id)}`, { aceptar });
  }

  valorar(id: string, estrellas: number): Promise<{ ok: true }> {
    return this.llamar(`/api/valoraciones/${encodeURIComponent(id)}`, { estrellas });
  }

  conectados(): Promise<{ conectados: string[] }> {
    return this.llamar('/api/conectados');
  }

  invitar(restauranteId: string, a: string): Promise<{ ok: true; a: string }> {
    return this.llamar('/api/invitar', { restauranteId, a });
  }

  responder(id: string, aceptar: boolean): Promise<{ id?: string; nombre?: string }> {
    return this.llamar(`/api/invitaciones/${encodeURIComponent(id)}`, { aceptar });
  }
}

export type Invitacion = { id: string; de: string; a: string; restauranteId: string; restaurante: string; creada: number };

// Fase 5: empleo entre jugadores
export type RolEmpleo = 'cocinero' | 'camarero' | 'ayudante' | 'friegaplatos' | 'bartender';
export type Oferta = { id: string; de: string; a: string | null; restauranteId: string; restaurante: string; rol: RolEmpleo; salario: number; creada: number };
export type Valoracion = { id: string; de: string; tipo: 'empleado' | 'empleador'; objetivo: string; nombre: string; creada: number };
export type Noticia = { id: string; a: string; texto: string; creada: number; nivel?: 'urgente' | 'info' | 'logro' };
// Fase 7: logros y rankings
export type Logro = { id: string; nombre: string; icono: string; descripcion: string; minimo: number; recompensa: number; conseguido: number | null; progreso: number };
export type PuestoRanking = { id: string; nombre: string; valor: number };
export type Rankings = { desde: number; hasta: number; reputacion: PuestoRanking[]; ingresos: PuestoRanking[]; clientes: PuestoRanking[] };
export type Avisos = { invitaciones: Invitacion[]; ofertas: Oferta[]; valoraciones: Valoracion[]; noticias: Noticia[] };
export type PerfilEmpleo = { nombre: string; conectado: boolean; valoracion: number | null; valoraciones: number; experiencia: Partial<Record<RolEmpleo, number>>; trabajaEn: string | null };
export type Contrato = { cuenta: string; nombre: string; rol: RolEmpleo; salario: number; desde: string; dias: number };
export type Puesto = { id: RolEmpleo; nombre: string; minimo: number };
export type MiEmpleo = {
  perfil: PerfilEmpleo & { buscaTrabajo: boolean };
  trabajo: (Contrato & { restauranteId: string; restaurante: string; parcela: number | null }) | null;
  ofertas: Oferta[];
  tablon: (Oferta & { valoracion: number | null; valoraciones: number; parcela: number | null })[];
  roles: Puesto[];
  presenciaMinima: number;
};
export type EmpleoRestaurante = {
  empleados: (Contrato & { dentro: boolean; perfil: PerfilEmpleo })[];
  candidatos: PerfilEmpleo[];
  ofertas: Oferta[];
  empleador: { valoracion: number | null; valoraciones: number };
  roles: Puesto[];
  max: number;
  presenciaMinima: number;
};

export type Perfil = { nombre: string; cartera: number; inspiradoHasta: number };

/** Cartel de una parcela de la ciudad. */
export type Parcela = {
  id: string;
  nombre: string;
  parcela: number;
  socios: string[];
  dia: number;
  reputacion: number;
  estado: 'abierto' | 'bar' | 'preparando' | 'cerrando' | 'cerrado' | 'quiebra';
  decoracion: number;
  ampliado: boolean;
  /** Fase 5: puestos anunciados en el tablón. */
  seBusca?: RolEmpleo[];
  empleados?: string[];
};

/** Denuncia para la moderación (fase 7). */
export type Reporte = {
  id: string;
  de: string;
  tipo: 'chat' | 'resena' | 'cuenta';
  contra: string;
  contenido: string;
  comentario: string;
  restauranteId?: string;
  creado: number;
  estado: 'pendiente' | 'descartado' | 'silenciado';
};

export type Ficha = Parcela & {
  carta: { id: string; nombre: string; precio: number; bebida: boolean; deBar?: boolean }[];
  resenas: Resena[];
  margenCartera: number;
  empleador?: { valoracion: number | null; valoraciones: number };
};

/** A qué sala de cocina se entra: tu restaurante, el de otro a comer o un turno de trabajo. */
export type Destino =
  | { tipo: 'socio'; restauranteId: string }
  | { tipo: 'cliente'; restauranteId: string; pedido: string[] }
  | { tipo: 'empleado'; trabajoId: string }
  /** Fase 5: a trabajar en el restaurante de otro jugador que te ha contratado. */
  | { tipo: 'contratado'; restauranteId: string };

export type Bienvenida = {
  yo: string;
  rol: 'socio' | 'cliente' | 'empleado' | 'contratado';
  perfil: Perfil;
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

  /** Entra en la sala de cocina; resuelve con la primera bienvenida. */
  conectar(destino: Destino | string): Promise<Bienvenida> {
    const sesion = this.api.sesion;
    if (!sesion) return Promise.reject(new Error('Inicia sesión primero'));
    const d: Destino = typeof destino === 'string' ? { tipo: 'socio', restauranteId: destino } : destino;
    const cliente = new Client(this.api.url);
    const unirse =
      d.tipo === 'socio'
        ? cliente.joinOrCreate('restaurante', { restauranteId: d.restauranteId, token: sesion.token })
        : d.tipo === 'contratado'
          ? cliente.joinOrCreate('restaurante', { restauranteId: d.restauranteId, token: sesion.token, rol: 'contratado' })
          : d.tipo === 'cliente'
          ? cliente.join('restaurante', { restauranteId: d.restauranteId, token: sesion.token, rol: 'cliente', pedido: d.pedido })
          : cliente.joinOrCreate('trabajo', { trabajoId: d.trabajoId, cuenta: sesion.nombre, token: sesion.token });
    return new Promise((ok, mal) => {
      let primera = true;
      unirse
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
            if (!this.saliendo) {
              this.alSalir(
                code === 4001
                  ? 'El restaurante ha cerrado: sus dueños se han ido'
                  : code === 4002
                    ? 'Ya no trabajas en este restaurante'
                    : code === 4000
                      ? 'El servidor ha cerrado la sala'
                      : 'Se perdió la conexión con el servidor',
              );
            }
          });
        })
        .catch((e: Error) => mal(new Error(traducir(e.message) || 'No se pudo entrar en la sala')));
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

/** Los errores del emparejador de Colyseus vienen en inglés. */
function traducir(m: string): string {
  if (/no rooms found/i.test(m)) return 'El restaurante está cerrado ahora';
  if (/locked|full/i.test(m)) return 'No caben más clientes ahora';
  return m;
}

export type Paseante = { id: string; cuenta: string; nombre: string; color: number; x: number; z: number; rumbo: number; andando: boolean };
export type MensajeChat = { nombre: string; texto: string; t: number };
export type BienvenidaCiudad = { yo: string; perfil: Perfil; paseantes: Paseante[]; parcelas: Parcela[]; chat: MensajeChat[] };

/** Sala de la ciudad: quién pasea, el estado de las parcelas y el chat de la plaza. */
export class ConexionCiudad {
  alBienvenida: (b: BienvenidaCiudad) => void = () => {};
  alPaseantes: (p: Paseante[]) => void = () => {};
  alParcelas: (p: Parcela[]) => void = () => {};
  alChat: (m: MensajeChat) => void = () => {};
  alCaida: () => void = () => {};
  alVuelta: () => void = () => {};
  alSalir: (motivo: string) => void = () => {};

  private sala: Room | null = null;
  private saliendo = false;

  constructor(private readonly api: Api) {}

  conectar(x?: number, z?: number): Promise<BienvenidaCiudad> {
    const sesion = this.api.sesion;
    if (!sesion) return Promise.reject(new Error('Inicia sesión primero'));
    return new Promise((ok, mal) => {
      let primera = true;
      new Client(this.api.url)
        .joinOrCreate('ciudad', { token: sesion.token, x, z })
        .then((sala) => {
          this.sala = sala;
          sala.reconnection.maxRetries = 30;
          sala.onMessage('bienvenida', (b: BienvenidaCiudad) => {
            if (primera) {
              primera = false;
              ok(b);
            } else this.alBienvenida(b);
          });
          sala.onMessage('j', (p: Paseante[]) => this.alPaseantes(p));
          sala.onMessage('p', (p: Parcela[]) => this.alParcelas(p));
          sala.onMessage('chat', (m: MensajeChat) => this.alChat(m));
          sala.onDrop(() => this.alCaida());
          sala.onReconnect(() => this.alVuelta());
          sala.onLeave(() => {
            this.sala = null;
            if (!this.saliendo) this.alSalir('Se perdió la conexión con la ciudad');
          });
        })
        .catch((e: Error) => mal(new Error(traducir(e.message) || 'No se pudo salir a la ciudad')));
    });
  }

  mover(x: number, z: number, rumbo: number, andando: boolean): void {
    this.sala?.send('mover', { x, z, rumbo, andando });
  }

  chat(texto: string): void {
    this.sala?.send('chat', { texto });
  }

  async salir(): Promise<void> {
    this.saliendo = true;
    await this.sala?.leave().catch(() => {});
    this.sala = null;
  }
}
