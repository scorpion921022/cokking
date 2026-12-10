import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Persistencia en disco con ficheros JSON (sin servicios externos: funciona en
 * una red local sin internet). Cada escritura es atómica: fichero temporal y rename.
 */

export type Cuenta = {
  nombre: string;
  hash: string;
  sal: string;
  creada: string;
  /** Fase 4: dinero propio del jugador (no del restaurante): sueldos y comidas fuera. */
  cartera?: number;
  /** Hasta cuándo (ms) va inspirado tras comer en otro restaurante. */
  inspiradoHasta?: number;
};

/** Datos públicos y dinero de una cuenta. */
export type Perfil = { nombre: string; cartera: number; inspiradoHasta: number };

export type FichaRestaurante = {
  id: string;
  nombre: string;
  dueno: string;
  /** Cuentas que pueden entrar (incluye al dueño). Máximo 4. */
  socios: string[];
  codigo: string;
  creado: string;
  /** Estado de la partida (EstadoPartida), tal cual lo serializa Partida. */
  partida: string;
  /** Fase 4: parcela de la calle en la ciudad. */
  parcela?: number;
};

export const MAX_SOCIOS = 4;

/** Invitación a ser socio de un restaurante (dentro del juego). */
export type Invitacion = { id: string; de: string; a: string; restauranteId: string; restaurante: string; creada: number };
export const MAX_RESTAURANTES_POR_CUENTA = 3;

function clave(nombre: string): string {
  return nombre.trim().toLowerCase();
}

export class Almacen {
  private readonly cuentas: Record<string, Cuenta>;
  private readonly sesiones: Record<string, { cuenta: string; creada: string }>;
  private readonly restaurantes = new Map<string, FichaRestaurante>();

  constructor(
    readonly dir: string,
    /** Dinero con el que empieza cada cuenta en la cartera. */
    private readonly carteraInicial = 0,
  ) {
    mkdirSync(join(dir, 'restaurantes'), { recursive: true });
    this.cuentas = this.leer('cuentas.json', {});
    this.sesiones = this.leer('sesiones.json', {});
    for (const f of readdirSync(join(dir, 'restaurantes'))) {
      if (!f.endsWith('.json')) continue;
      const r = this.leer<FichaRestaurante | null>(join('restaurantes', f), null);
      if (r) this.restaurantes.set(r.id, r);
    }
    // Restaurantes de antes de la fase 4: se les da parcela en la ciudad.
    for (const r of [...this.restaurantes.values()].sort((a, b) => a.creado.localeCompare(b.creado))) {
      if (r.parcela === undefined) this.guardar({ ...r, parcela: this.parcelaLibre() });
    }
  }

  private leer<T>(fichero: string, porDefecto: T): T {
    const ruta = join(this.dir, fichero);
    if (!existsSync(ruta)) return porDefecto;
    try {
      return JSON.parse(readFileSync(ruta, 'utf8')) as T;
    } catch {
      return porDefecto;
    }
  }

  private escribir(fichero: string, datos: unknown): void {
    const ruta = join(this.dir, fichero);
    const tmp = `${ruta}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(datos));
    renameSync(tmp, ruta);
  }

  // ---------------------------------------------------------------------------
  // Cuentas (nombre + contraseña; la contraseña se guarda con scrypt)

  registrar(nombre: string, contrasena: string): { token: string; nombre: string } {
    nombre = String(nombre ?? '').trim().replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N} _-]{3,16}$/u.test(nombre)) throw new ErrorJuego('El nombre debe tener de 3 a 16 letras o números');
    if (String(contrasena ?? '').length < 4) throw new ErrorJuego('La contraseña debe tener al menos 4 caracteres');
    if (this.cuentas[clave(nombre)]) throw new ErrorJuego('Ese nombre ya está cogido');
    const sal = randomBytes(16).toString('hex');
    this.cuentas[clave(nombre)] = {
      nombre,
      sal,
      hash: scryptSync(contrasena, sal, 32).toString('hex'),
      creada: new Date().toISOString(),
      cartera: this.carteraInicial,
    };
    this.escribir('cuentas.json', this.cuentas);
    return { token: this.nuevaSesion(nombre), nombre };
  }

  entrar(nombre: string, contrasena: string): { token: string; nombre: string } {
    const c = this.cuentas[clave(String(nombre ?? ''))];
    const hash = c ? scryptSync(String(contrasena ?? ''), c.sal, 32) : null;
    if (!c || !hash || !timingSafeEqual(hash, Buffer.from(c.hash, 'hex'))) throw new ErrorJuego('Nombre o contraseña incorrectos');
    return { token: this.nuevaSesion(c.nombre), nombre: c.nombre };
  }

  private nuevaSesion(nombre: string): string {
    const token = randomBytes(24).toString('hex');
    this.sesiones[token] = { cuenta: nombre, creada: new Date().toISOString() };
    this.escribir('sesiones.json', this.sesiones);
    return token;
  }

  /** Nombre de la cuenta de un token, o null. */
  cuentaDe(token: string | undefined): string | null {
    return (token && this.sesiones[token]?.cuenta) || null;
  }

  perfil(cuenta: string): Perfil {
    const c = this.cuentas[clave(cuenta)];
    if (!c) throw new ErrorJuego('Cuenta desconocida');
    return { nombre: c.nombre, cartera: c.cartera ?? this.carteraInicial, inspiradoHasta: c.inspiradoHasta ?? 0 };
  }

  /** Suma (o resta) dinero a la cartera de una cuenta. Nunca baja de 0. */
  moverCartera(cuenta: string, importe: number): number {
    const c = this.cuentas[clave(cuenta)];
    if (!c || !Number.isFinite(importe)) return 0;
    c.cartera = Math.max(0, Math.round(((c.cartera ?? this.carteraInicial) + importe) * 100) / 100);
    this.escribir('cuentas.json', this.cuentas);
    return c.cartera;
  }

  inspirar(cuenta: string, minutos: number): void {
    const c = this.cuentas[clave(cuenta)];
    if (!c) return;
    c.inspiradoHasta = Date.now() + minutos * 60_000;
    this.escribir('cuentas.json', this.cuentas);
  }

  inspirado(cuenta: string): boolean {
    return (this.cuentas[clave(cuenta)]?.inspiradoHasta ?? 0) > Date.now();
  }

  // ---------------------------------------------------------------------------
  // Restaurantes

  todos(): FichaRestaurante[] {
    return [...this.restaurantes.values()];
  }

  private parcelaLibre(): number {
    const usadas = new Set([...this.restaurantes.values()].map((r) => r.parcela));
    let i = 0;
    while (usadas.has(i)) i += 1;
    return i;
  }

  restaurante(id: string): FichaRestaurante | undefined {
    return this.restaurantes.get(id);
  }

  deCuenta(cuenta: string): FichaRestaurante[] {
    return [...this.restaurantes.values()].filter((r) => r.socios.some((s) => clave(s) === clave(cuenta)));
  }

  esSocio(r: FichaRestaurante, cuenta: string): boolean {
    return r.socios.some((s) => clave(s) === clave(cuenta));
  }

  crear(cuenta: string, nombre: string, partida: string): FichaRestaurante {
    nombre = String(nombre ?? '').trim().replace(/\s+/g, ' ');
    if (nombre.length < 2 || nombre.length > 28) throw new ErrorJuego('El nombre del restaurante debe tener de 2 a 28 caracteres');
    if (this.deCuenta(cuenta).filter((r) => clave(r.dueno) === clave(cuenta)).length >= MAX_RESTAURANTES_POR_CUENTA) {
      throw new ErrorJuego(`Como mucho ${MAX_RESTAURANTES_POR_CUENTA} restaurantes propios por cuenta`);
    }
    const r: FichaRestaurante = {
      id: randomUUID().slice(0, 8),
      nombre,
      dueno: cuenta,
      socios: [cuenta],
      codigo: this.codigoNuevo(),
      creado: new Date().toISOString(),
      partida,
      parcela: this.parcelaLibre(),
    };
    this.guardar(r);
    return r;
  }

  /** Entra como socio con el código de invitación. */
  // ---------------------------------------------------------------------------
  // Presencia e invitaciones (en memoria: si el servidor se reinicia, se pierden)

  private readonly vistos = new Map<string, number>();
  private readonly invitaciones = new Map<string, Invitacion>();

  /** Marca que una cuenta está jugando ahora (el cliente pregunta cada pocos segundos). */
  visto(cuenta: string): void {
    this.vistos.set(clave(cuenta), Date.now());
  }

  /** Cuentas conectadas en los últimos `segundos`, con su nombre tal cual. */
  conectados(segundos = 20): string[] {
    const limite = Date.now() - segundos * 1000;
    return [...this.vistos.entries()].filter(([, t]) => t >= limite).map(([k]) => this.cuentas[k]?.nombre ?? k);
  }

  /** Un socio invita a otra cuenta a su restaurante. */
  invitar(de: string, restauranteId: string, a: string): Invitacion {
    const r = this.restaurantes.get(restauranteId);
    if (!r || !this.esSocio(r, de)) throw new ErrorJuego('No eres socio de ese restaurante');
    const destino = this.cuentas[clave(String(a ?? ''))];
    if (!destino) throw new ErrorJuego('Esa cuenta no existe');
    if (this.esSocio(r, destino.nombre)) throw new ErrorJuego(`${destino.nombre} ya es socio`);
    if (r.socios.length >= MAX_SOCIOS) throw new ErrorJuego(`Ese equipo ya tiene ${MAX_SOCIOS} socios`);
    const previa = [...this.invitaciones.values()].find((i) => i.restauranteId === r.id && clave(i.a) === clave(destino.nombre));
    if (previa) return previa;
    const inv: Invitacion = { id: randomUUID().slice(0, 8), de, a: destino.nombre, restauranteId: r.id, restaurante: r.nombre, creada: Date.now() };
    this.invitaciones.set(inv.id, inv);
    return inv;
  }

  /** Invitaciones pendientes de una cuenta (caducan a los 10 minutos). */
  invitacionesDe(cuenta: string): Invitacion[] {
    const limite = Date.now() - 10 * 60_000;
    for (const [id, i] of this.invitaciones) if (i.creada < limite) this.invitaciones.delete(id);
    return [...this.invitaciones.values()].filter((i) => clave(i.a) === clave(cuenta));
  }

  /** Aceptar (se entra como socio) o rechazar una invitación. */
  responder(cuenta: string, id: string, aceptar: boolean): FichaRestaurante | null {
    const inv = this.invitaciones.get(id);
    if (!inv || clave(inv.a) !== clave(cuenta)) throw new ErrorJuego('Esa invitación ya no existe');
    this.invitaciones.delete(id);
    if (!aceptar) return null;
    const r = this.restaurantes.get(inv.restauranteId);
    if (!r) throw new ErrorJuego('Ese restaurante ya no existe');
    return this.unirse(cuenta, r.codigo);
  }

  unirse(cuenta: string, codigo: string): FichaRestaurante {
    const r = [...this.restaurantes.values()].find((x) => x.codigo === String(codigo ?? '').trim().toUpperCase());
    if (!r) throw new ErrorJuego('No hay ningún restaurante con ese código');
    if (this.esSocio(r, cuenta)) return r;
    if (r.socios.length >= MAX_SOCIOS) throw new ErrorJuego(`Ese equipo ya tiene ${MAX_SOCIOS} socios`);
    r.socios.push(cuenta);
    this.guardar(r);
    return r;
  }

  guardar(r: FichaRestaurante): void {
    this.restaurantes.set(r.id, r);
    this.escribir(join('restaurantes', `${r.id}.json`), r);
  }

  private codigoNuevo(): string {
    // Sin letras que se confunden (0/O, 1/I/L).
    const letras = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    for (;;) {
      const c = Array.from(randomBytes(6), (b) => letras[b % letras.length]).join('');
      if (![...this.restaurantes.values()].some((r) => r.codigo === c)) return c;
    }
  }
}

/** Error con un mensaje para mostrar al jugador. */
export class ErrorJuego extends Error {}
