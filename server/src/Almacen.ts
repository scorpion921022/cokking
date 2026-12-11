import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DiaHistorial } from '../../client/src/sim/Rankings';
import { listaLogros, nuevosLogros, type Conseguidos, type Contadores, type DefLogro } from '../../client/src/sim/Logros';
import { ANTIABUSO } from '../../client/src/sim/Antiabuso';
import { EMPLEO, NOMBRE_ROL, estrellasValidas, media, motivoOferta, type Contrato, type RolJugador } from '../../client/src/sim/Empleo';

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
  /** Fase 5: aparece en el tablón de empleo como "busco trabajo". */
  buscaTrabajo?: boolean;
  /** Días cobrados por puesto (trabajando para jugadores o en restaurantes de la ciudad). */
  experiencia?: Partial<Record<RolJugador, number>>;
  /** Valoraciones recibidas como empleado (1–5). */
  valoracionesEmpleado?: number[];
  /** Fase 7: contadores de los logros y logros conseguidos (id → fecha). */
  contadores?: Contadores;
  logros?: Conseguidos;
  /** Restaurantes de otros jugadores donde ha comido (para «Buen vecino»). */
  visitados?: string[];
  /** Fase 7 (antiabuso): últimas redes (IP) desde las que se conectó. No se muestran a nadie. */
  conexiones?: string[];
  /** Moderación: hasta cuándo (ms) no puede escribir en el chat ni reseñar con peso. */
  silenciadaHasta?: number;
};

/** Denuncia de un jugador (chat, reseña o cuenta) para la moderación. */
export type Reporte = {
  id: string;
  de: string;
  tipo: 'chat' | 'resena' | 'cuenta';
  /** Cuenta denunciada. */
  contra: string;
  /** Lo denunciado (texto del mensaje o de la reseña) y el comentario de quien denuncia. */
  contenido: string;
  comentario: string;
  restauranteId?: string;
  creado: number;
  estado: 'pendiente' | 'descartado' | 'silenciado';
};

/** Máximo de redes recordadas por cuenta. */
const MAX_CONEXIONES = 5;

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
  /** Fase 5: jugadores contratados. */
  empleados?: Contrato[];
  /** Valoraciones recibidas como empleador (1–5). */
  valoracionesEmpleador?: number[];
  /** Fase 7: cierres de día recientes para los rankings semanales. */
  historial?: DiaHistorial[];
  /** Fase 7 (antiabuso): última vez (ms) que un socio entró o se cerró un día. */
  ultimaActividad?: number;
  /** Sin actividad en mucho tiempo: ha dejado su parcela libre (vuelve al entrar un socio). */
  dormido?: boolean;
};

export const MAX_SOCIOS = 4;

/** Invitación a ser socio de un restaurante (dentro del juego). */
export type Invitacion = { id: string; de: string; a: string; restauranteId: string; restaurante: string; creada: number };
/** Oferta de trabajo: a un jugador concreto (`a`) o pública en el tablón (`a` null). */
export type Oferta = { id: string; de: string; a: string | null; restauranteId: string; restaurante: string; rol: RolJugador; salario: number; creada: number };
/** Valoración pendiente al terminar una relación de trabajo (GDD sección 8). */
export type Valoracion = { id: string; de: string; tipo: 'empleado' | 'empleador'; objetivo: string; nombre: string; creada: number };
/** Aviso de una sola vez (te han despedido, has cobrado…). */
export type NivelAviso = 'urgente' | 'info' | 'logro';
export type Noticia = { id: string; a: string; texto: string; creada: number; nivel?: NivelAviso };
type Buzon = { invitaciones: Invitacion[]; ofertas: Oferta[]; valoraciones: Valoracion[]; noticias: Noticia[] };

/** Perfil de empleo que ve quien contrata. */
export type PerfilEmpleo = { nombre: string; conectado: boolean; valoracion: number | null; valoraciones: number; experiencia: Partial<Record<RolJugador, number>>; trabajaEn: string | null };
export const MAX_RESTAURANTES_POR_CUENTA = 3;

function clave(nombre: string): string {
  return nombre.trim().toLowerCase();
}

export class Almacen {
  private readonly cuentas: Record<string, Cuenta>;
  private readonly sesiones: Record<string, { cuenta: string; creada: string }>;
  private readonly restaurantes = new Map<string, FichaRestaurante>();
  /** Invitaciones, ofertas, valoraciones y noticias: en disco, sobreviven a un reinicio. */
  private readonly buzon: Buzon;
  private readonly reportes: Reporte[];
  /** Registros de hoy por red (en memoria). */
  private readonly registrosHoy = new Map<string, { dia: string; n: number }>();

  constructor(
    readonly dir: string,
    /** Dinero con el que empieza cada cuenta en la cartera. */
    private readonly carteraInicial = 0,
  ) {
    mkdirSync(join(dir, 'restaurantes'), { recursive: true });
    this.cuentas = this.leer('cuentas.json', {});
    this.sesiones = this.leer('sesiones.json', {});
    this.buzon = { invitaciones: [], ofertas: [], valoraciones: [], noticias: [], ...this.leer<Partial<Buzon>>('buzon.json', {}) };
    this.reportes = this.leer<Reporte[]>('reportes.json', []);
    for (const f of readdirSync(join(dir, 'restaurantes'))) {
      if (!f.endsWith('.json')) continue;
      const r = this.leer<FichaRestaurante | null>(join('restaurantes', f), null);
      if (r) this.restaurantes.set(r.id, r);
    }
    // Restaurantes de antes de la fase 4: se les da parcela en la ciudad.
    for (const r of [...this.restaurantes.values()].sort((a, b) => a.creado.localeCompare(b.creado))) {
      if (r.parcela === undefined && !r.dormido) this.guardar({ ...r, parcela: this.parcelaLibre() });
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

  registrar(nombre: string, contrasena: string, red: string | null = null): { token: string; nombre: string } {
    nombre = String(nombre ?? '').trim().replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N} _-]{3,16}$/u.test(nombre)) throw new ErrorJuego('El nombre debe tener de 3 a 16 letras o números');
    if (String(contrasena ?? '').length < 4) throw new ErrorJuego('La contraseña debe tener al menos 4 caracteres');
    if (this.cuentas[clave(nombre)]) throw new ErrorJuego('Ese nombre ya está cogido');
    // Antiabuso: pocas cuentas nuevas por red y día (multicuentas para reseñas o contratos falsos).
    const hoy = new Date().toISOString().slice(0, 10);
    const previo = red ? this.registrosHoy.get(red) : undefined;
    const n = previo?.dia === hoy ? previo.n : 0;
    if (red && n >= ANTIABUSO.cuentas.registrosPorConexionYDia) throw new ErrorJuego('Demasiadas cuentas nuevas desde esta red hoy: inténtalo mañana');
    if (red) this.registrosHoy.set(red, { dia: hoy, n: n + 1 });
    const sal = randomBytes(16).toString('hex');
    this.cuentas[clave(nombre)] = {
      nombre,
      sal,
      hash: scryptSync(contrasena, sal, 32).toString('hex'),
      creada: new Date().toISOString(),
      cartera: this.carteraInicial,
      ...(red ? { conexiones: [red] } : {}),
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

  // ---------------------------------------------------------------------------
  // Antiabuso (fase 7): redes, silencios y denuncias

  /** Anota la red (IP) desde la que juega una cuenta. `null` = sin dato (p. ej. el propio equipo). */
  anotarConexion(cuenta: string, red: string | null): void {
    const c = this.cuentas[clave(cuenta)];
    if (!c || !red || c.conexiones?.[0] === red) return;
    c.conexiones = [red, ...(c.conexiones ?? []).filter((x) => x !== red)].slice(0, MAX_CONEXIONES);
    this.escribir('cuentas.json', this.cuentas);
  }

  /** ¿Dos cuentas distintas se han conectado desde la misma red? */
  mismaConexion(a: string, b: string): boolean {
    if (!ANTIABUSO.cuentas.mismaConexion || clave(a) === clave(b)) return false;
    const ra = this.cuentas[clave(a)]?.conexiones ?? [];
    const rb = new Set(this.cuentas[clave(b)]?.conexiones ?? []);
    return ra.some((x) => rb.has(x));
  }

  /** Motivo por el que la reseña de `cuenta` en el restaurante `r` no cuenta (o null). */
  motivoResenaSinPeso(r: FichaRestaurante, cuenta: string): string | null {
    if (this.silenciada(cuenta)) return 'Tu cuenta está silenciada por la moderación: tu reseña no cuenta';
    if (r.socios.some((s) => this.mismaConexion(cuenta, s))) return 'Te conectas desde la misma red que un socio: tu reseña no cuenta';
    return null;
  }

  silenciada(cuenta: string): boolean {
    return (this.cuentas[clave(cuenta)]?.silenciadaHasta ?? 0) > Date.now();
  }

  /** Denunciar un mensaje del chat, una reseña o una cuenta. */
  reportar(de: string, datos: { tipo?: unknown; contra?: unknown; contenido?: unknown; comentario?: unknown; restauranteId?: unknown }): Reporte {
    const tipo = datos.tipo === 'chat' || datos.tipo === 'resena' ? datos.tipo : 'cuenta';
    const contra = this.cuentas[clave(String(datos.contra ?? ''))];
    if (!contra) throw new ErrorJuego('Ese jugador no existe');
    if (clave(contra.nombre) === clave(de)) throw new ErrorJuego('No puedes denunciarte a ti mismo');
    const max = ANTIABUSO.reportes.maxTexto;
    const limpio = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const desde = Date.now() - 86_400_000;
    if (this.reportes.filter((x) => clave(x.de) === clave(de) && x.creado > desde).length >= ANTIABUSO.reportes.porCuentaYDia) {
      throw new ErrorJuego('Ya has enviado muchas denuncias hoy');
    }
    const contenido = limpio(datos.contenido);
    if (this.reportes.some((x) => clave(x.de) === clave(de) && clave(x.contra) === clave(contra.nombre) && x.contenido === contenido && x.estado === 'pendiente')) {
      throw new ErrorJuego('Ya lo has denunciado');
    }
    const r: Reporte = {
      id: randomUUID().slice(0, 8),
      de: this.nombreDe(de),
      tipo,
      contra: contra.nombre,
      contenido,
      comentario: limpio(datos.comentario),
      ...(typeof datos.restauranteId === 'string' && this.restaurantes.has(datos.restauranteId) ? { restauranteId: datos.restauranteId } : {}),
      creado: Date.now(),
      estado: 'pendiente',
    };
    this.reportes.push(r);
    this.escribir('reportes.json', this.reportes);
    return r;
  }

  /** Denuncias para la moderación: primero las pendientes. */
  listaReportes(): Reporte[] {
    return [...this.reportes].sort((a, b) => Number(a.estado !== 'pendiente') - Number(b.estado !== 'pendiente') || b.creado - a.creado).slice(0, 100);
  }

  /** La moderación resuelve una denuncia: descartarla o silenciar a la cuenta denunciada. */
  moderar(id: string, accion: unknown, horas = 24): Reporte {
    const r = this.reportes.find((x) => x.id === id);
    if (!r) throw new ErrorJuego('Esa denuncia no existe');
    if (accion === 'silenciar') {
      const c = this.cuentas[clave(r.contra)];
      if (c) {
        c.silenciadaHasta = Date.now() + horas * 3_600_000;
        this.escribir('cuentas.json', this.cuentas);
        this.avisar(c.nombre, `La moderación ha silenciado tu cuenta ${horas} h: no puedes escribir en el chat y tus reseñas no cuentan`, 'urgente');
      }
      // Resuelve también las demás denuncias pendientes contra la misma cuenta.
      for (const x of this.reportes) if (x.estado === 'pendiente' && clave(x.contra) === clave(r.contra)) x.estado = 'silenciado';
    } else if (accion === 'descartar') {
      r.estado = 'descartado';
    } else throw new ErrorJuego('Acción desconocida');
    this.escribir('reportes.json', this.reportes);
    return r;
  }

  inspirado(cuenta: string): boolean {
    return (this.cuentas[clave(cuenta)]?.inspiradoHasta ?? 0) > Date.now();
  }

  // ---------------------------------------------------------------------------
  // Restaurantes

  todos(): FichaRestaurante[] {
    return [...this.restaurantes.values()];
  }

  /** Los restaurantes con parcela en la ciudad (los dormidos no salen). */
  enCiudad(): FichaRestaurante[] {
    return this.todos().filter((r) => !r.dormido && r.parcela !== undefined);
  }

  /** Marca actividad (entra un socio o se cierra un día); un restaurante dormido vuelve a la ciudad. */
  actividad(r: FichaRestaurante, ahora = Date.now()): void {
    r.ultimaActividad = ahora;
    if (r.dormido) {
      r.dormido = false;
      r.parcela = this.parcelaLibre();
      for (const s of r.socios) this.avisar(s, `${r.nombre} vuelve a la ciudad: tiene una parcela nueva`, 'info');
    }
    this.guardar(r);
  }

  /** Antiabuso: los restaurantes sin actividad en `diasParcela` días dejan su parcela libre. */
  dormirInactivos(ahora = Date.now(), abiertos: string[] = []): FichaRestaurante[] {
    const limite = ahora - ANTIABUSO.inactividad.diasParcela * 86_400_000;
    const dormidos: FichaRestaurante[] = [];
    for (const r of this.restaurantes.values()) {
      if (r.dormido || abiertos.includes(r.id)) continue;
      const ultima = r.ultimaActividad ?? Date.parse(r.creado);
      if (ultima >= limite) continue;
      r.dormido = true;
      delete r.parcela;
      this.retirarOfertasDe(r.id);
      this.guardar(r);
      dormidos.push(r);
      for (const s of r.socios) this.avisar(s, `${r.nombre} llevaba ${ANTIABUSO.inactividad.diasParcela} días sin abrir y ha dejado su parcela; al volver a entrar tendrá una nueva`, 'urgente');
    }
    return dormidos;
  }

  private parcelaLibre(): number {
    const usadas = new Set([...this.restaurantes.values()].filter((r) => !r.dormido).map((r) => r.parcela));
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

  // ---------------------------------------------------------------------------
  // Presencia (en memoria: quién está jugando ahora) y buzón (en disco)

  private readonly vistos = new Map<string, number>();

  /** Marca que una cuenta está jugando ahora (el cliente pregunta cada pocos segundos). */
  visto(cuenta: string): void {
    this.vistos.set(clave(cuenta), Date.now());
  }

  /** Cuentas conectadas en los últimos `segundos`, con su nombre tal cual. */
  conectados(segundos = 20): string[] {
    const limite = Date.now() - segundos * 1000;
    return [...this.vistos.entries()].filter(([, t]) => t >= limite).map(([k]) => this.cuentas[k]?.nombre ?? k);
  }

  private conectado(cuenta: string, segundos = 20): boolean {
    return (this.vistos.get(clave(cuenta)) ?? 0) >= Date.now() - segundos * 1000;
  }

  private guardarBuzon(): void {
    this.escribir('buzon.json', this.buzon);
  }

  /** Quita lo caducado del buzón. */
  private limpiarBuzon(): void {
    const ahora = Date.now();
    const b = this.buzon;
    const antes = b.invitaciones.length + b.ofertas.length + b.valoraciones.length + b.noticias.length;
    b.invitaciones = b.invitaciones.filter((i) => i.creada > ahora - EMPLEO.horasInvitacion * 3_600_000);
    b.ofertas = b.ofertas.filter((o) => o.creada > ahora - EMPLEO.horasOferta * 3_600_000 && this.restaurantes.has(o.restauranteId));
    b.valoraciones = b.valoraciones.filter((v) => v.creada > ahora - EMPLEO.diasValoracion * 86_400_000);
    b.noticias = b.noticias.filter((n) => n.creada > ahora - EMPLEO.diasValoracion * 86_400_000);
    if (b.invitaciones.length + b.ofertas.length + b.valoraciones.length + b.noticias.length !== antes) this.guardarBuzon();
  }

  /** Deja un aviso de una sola vez a una cuenta. */
  avisar(a: string, texto: string, nivel: NivelAviso = 'info'): void {
    this.buzon.noticias.push({ id: randomUUID().slice(0, 8), a, texto, creada: Date.now(), nivel });
    this.guardarBuzon();
  }

  // ---------------------------------------------------------------------------
  // Fase 7: logros (GDD 14)

  /** Cambia los contadores de una cuenta y paga los logros que se consigan con ello. */
  contar(cuenta: string, cambio: (c: Contadores) => Contadores): DefLogro[] {
    const c = this.cuentas[clave(cuenta)];
    if (!c) return [];
    c.contadores = cambio({ ...c.contadores });
    const nuevos = nuevosLogros(c.contadores, c.logros ?? {});
    const ahora = Date.now();
    c.logros = { ...c.logros };
    for (const l of nuevos) {
      c.logros[l.id] = ahora;
      c.cartera = (c.cartera ?? this.carteraInicial) + l.recompensa;
    }
    this.escribir('cuentas.json', this.cuentas);
    for (const l of nuevos) this.avisar(c.nombre, `${l.icono} Logro: ${l.nombre} (+${l.recompensa} € a tu cartera)`, 'logro');
    return nuevos;
  }

  /** Logros de una cuenta con su progreso. */
  logrosDe(cuenta: string): ReturnType<typeof listaLogros> {
    const c = this.cuentas[clave(cuenta)];
    return listaLogros(c?.contadores ?? {}, c?.logros ?? {});
  }

  /** Ha comido en un restaurante de otro jugador. */
  visita(cuenta: string, restauranteId: string): void {
    const c = this.cuentas[clave(cuenta)];
    if (!c) return;
    c.visitados = [...new Set([...(c.visitados ?? []), restauranteId])].slice(-200);
    const n = c.visitados.length;
    this.contar(cuenta, (x) => ({ ...x, restaurantesVisitados: n }));
  }

  /** Todo lo pendiente de una cuenta. Las noticias se entregan una sola vez. */
  avisosDe(cuenta: string): { invitaciones: Invitacion[]; ofertas: Oferta[]; valoraciones: Valoracion[]; noticias: Noticia[] } {
    this.limpiarBuzon();
    const mia = (x: string | null) => x !== null && clave(x) === clave(cuenta);
    const noticias = this.buzon.noticias.filter((n) => mia(n.a));
    if (noticias.length) {
      this.buzon.noticias = this.buzon.noticias.filter((n) => !mia(n.a));
      this.guardarBuzon();
    }
    return {
      invitaciones: this.buzon.invitaciones.filter((i) => mia(i.a)),
      ofertas: this.buzon.ofertas.filter((o) => mia(o.a)),
      valoraciones: this.buzon.valoraciones.filter((v) => mia(v.de)),
      noticias,
    };
  }

  /** Un socio invita a otra cuenta a su restaurante. */
  invitar(de: string, restauranteId: string, a: string): Invitacion {
    const r = this.restaurantes.get(restauranteId);
    if (!r || !this.esSocio(r, de)) throw new ErrorJuego('No eres socio de ese restaurante');
    const destino = this.cuentas[clave(String(a ?? ''))];
    if (!destino) throw new ErrorJuego('Esa cuenta no existe');
    if (this.esSocio(r, destino.nombre)) throw new ErrorJuego(`${destino.nombre} ya es socio`);
    if (r.socios.length >= MAX_SOCIOS) throw new ErrorJuego(`Ese equipo ya tiene ${MAX_SOCIOS} socios`);
    this.limpiarBuzon();
    const previa = this.buzon.invitaciones.find((i) => i.restauranteId === r.id && clave(i.a) === clave(destino.nombre));
    if (previa) return previa;
    const inv: Invitacion = { id: randomUUID().slice(0, 8), de, a: destino.nombre, restauranteId: r.id, restaurante: r.nombre, creada: Date.now() };
    this.buzon.invitaciones.push(inv);
    this.guardarBuzon();
    return inv;
  }

  /** Invitaciones pendientes de una cuenta. */
  invitacionesDe(cuenta: string): Invitacion[] {
    return this.avisosDe(cuenta).invitaciones;
  }

  /** Aceptar (se entra como socio) o rechazar una invitación. */
  responder(cuenta: string, id: string, aceptar: boolean): FichaRestaurante | null {
    const inv = this.buzon.invitaciones.find((i) => i.id === id);
    if (!inv || clave(inv.a) !== clave(cuenta)) throw new ErrorJuego('Esa invitación ya no existe');
    this.buzon.invitaciones = this.buzon.invitaciones.filter((i) => i.id !== id);
    this.guardarBuzon();
    if (!aceptar) return null;
    const r = this.restaurantes.get(inv.restauranteId);
    if (!r) throw new ErrorJuego('Ese restaurante ya no existe');
    return this.unirse(cuenta, r.codigo);
  }

  // ---------------------------------------------------------------------------
  // Fase 5: empleo entre jugadores (GDD secciones 8 y 13)

  private nombreDe(cuenta: string): string {
    return this.cuentas[clave(cuenta)]?.nombre ?? cuenta;
  }

  /** Dónde trabaja una cuenta (un trabajo a la vez). */
  trabajoDe(cuenta: string): { restaurante: FichaRestaurante; contrato: Contrato } | null {
    for (const r of this.restaurantes.values()) {
      const contrato = r.empleados?.find((c) => clave(c.cuenta) === clave(cuenta));
      if (contrato) return { restaurante: r, contrato };
    }
    return null;
  }

  contratoEn(r: FichaRestaurante, cuenta: string): Contrato | null {
    return r.empleados?.find((c) => clave(c.cuenta) === clave(cuenta)) ?? null;
  }

  /** Activar o quitar "busco trabajo". */
  buscarTrabajo(cuenta: string, si: boolean): void {
    const c = this.cuentas[clave(cuenta)];
    if (!c) throw new ErrorJuego('Cuenta desconocida');
    c.buscaTrabajo = Boolean(si);
    this.escribir('cuentas.json', this.cuentas);
  }

  perfilEmpleo(cuenta: string): PerfilEmpleo & { buscaTrabajo: boolean } {
    const c = this.cuentas[clave(cuenta)];
    if (!c) throw new ErrorJuego('Cuenta desconocida');
    return {
      nombre: c.nombre,
      conectado: this.conectado(c.nombre),
      valoracion: media(c.valoracionesEmpleado),
      valoraciones: c.valoracionesEmpleado?.length ?? 0,
      experiencia: c.experiencia ?? {},
      trabajaEn: this.trabajoDe(c.nombre)?.restaurante.nombre ?? null,
      buscaTrabajo: Boolean(c.buscaTrabajo),
    };
  }

  /** Jugadores en modo "busco trabajo" (primero los conectados), sin los socios de `excepto`. */
  buscadores(excepto?: FichaRestaurante): PerfilEmpleo[] {
    return Object.values(this.cuentas)
      .filter((c) => c.buscaTrabajo && !(excepto && (this.esSocio(excepto, c.nombre) || this.contratoEn(excepto, c.nombre))))
      .map((c) => this.perfilEmpleo(c.nombre))
      .sort((a, b) => Number(b.conectado) - Number(a.conectado) || (b.valoracion ?? 0) - (a.valoracion ?? 0) || a.nombre.localeCompare(b.nombre))
      .slice(0, 30);
  }

  /** Reputación como empleador de un restaurante. */
  empleador(r: FichaRestaurante): { valoracion: number | null; valoraciones: number } {
    return { valoracion: media(r.valoracionesEmpleador), valoraciones: r.valoracionesEmpleador?.length ?? 0 };
  }

  /** Un socio ofrece trabajo: a un jugador (`a`) o en el tablón (`a` vacío). */
  ofrecer(de: string, restauranteId: string, rol: unknown, salario: unknown, a?: string | null): Oferta {
    const r = this.restaurantes.get(restauranteId);
    if (!r || !this.esSocio(r, de)) throw new ErrorJuego('No eres socio de ese restaurante');
    if (JSON.parse(r.partida).quebrado) throw new ErrorJuego('Un restaurante en quiebra no puede contratar');
    const motivo = motivoOferta(rol, salario);
    if (motivo) throw new ErrorJuego(motivo);
    if ((r.empleados?.length ?? 0) >= EMPLEO.maxEmpleadosPorRestaurante) {
      throw new ErrorJuego(`Como mucho ${EMPLEO.maxEmpleadosPorRestaurante} empleados jugadores por restaurante`);
    }
    this.limpiarBuzon();
    let destino: string | null = null;
    if (a) {
      const c = this.cuentas[clave(a)];
      if (!c) throw new ErrorJuego('Esa cuenta no existe');
      if (this.esSocio(r, c.nombre)) throw new ErrorJuego(`${c.nombre} es socio: los socios no cobran sueldo`);
      const t = this.trabajoDe(c.nombre);
      if (t) throw new ErrorJuego(`${c.nombre} ya trabaja en ${t.restaurante.nombre}`);
      destino = c.nombre;
      this.buzon.ofertas = this.buzon.ofertas.filter((o) => !(o.restauranteId === r.id && o.a && clave(o.a) === clave(c.nombre)));
    } else if (this.buzon.ofertas.filter((o) => o.restauranteId === r.id && !o.a).length >= EMPLEO.maxOfertasPublicas) {
      throw new ErrorJuego(`Como mucho ${EMPLEO.maxOfertasPublicas} anuncios en el tablón por restaurante`);
    }
    const oferta: Oferta = { id: randomUUID().slice(0, 8), de, a: destino, restauranteId: r.id, restaurante: r.nombre, rol: rol as RolJugador, salario: Number(salario), creada: Date.now() };
    this.buzon.ofertas.push(oferta);
    this.guardarBuzon();
    return oferta;
  }

  /** Anuncios del tablón (con la reputación de cada empleador). */
  ofertasPublicas(): (Oferta & { valoracion: number | null; valoraciones: number; parcela: number | null })[] {
    this.limpiarBuzon();
    return this.buzon.ofertas
      .filter((o) => !o.a)
      .map((o) => {
        const r = this.restaurantes.get(o.restauranteId)!;
        return { ...o, ...this.empleador(r), parcela: r.parcela ?? null };
      })
      .sort((a, b) => b.salario - a.salario || b.creada - a.creada);
  }

  /** Ofertas que ha hecho un restaurante (las del tablón y las enviadas). */
  ofertasDe(restauranteId: string): Oferta[] {
    this.limpiarBuzon();
    return this.buzon.ofertas.filter((o) => o.restauranteId === restauranteId);
  }

  /** Sin ofertas de un restaurante (al quebrar). */
  retirarOfertasDe(restauranteId: string): void {
    this.buzon.ofertas = this.buzon.ofertas.filter((o) => o.restauranteId !== restauranteId);
    this.guardarBuzon();
  }

  retirarOferta(cuenta: string, id: string): void {
    const o = this.buzon.ofertas.find((x) => x.id === id);
    const r = o && this.restaurantes.get(o.restauranteId);
    if (!o || !r || !this.esSocio(r, cuenta)) throw new ErrorJuego('Esa oferta ya no existe');
    this.buzon.ofertas = this.buzon.ofertas.filter((x) => x.id !== id);
    this.guardarBuzon();
  }

  /** Aceptar (se firma el contrato) o rechazar una oferta. Las del tablón las acepta el primero que llega. */
  responderOferta(cuenta: string, id: string, aceptar: boolean): FichaRestaurante | null {
    this.limpiarBuzon();
    const o = this.buzon.ofertas.find((x) => x.id === id);
    if (!o || (o.a && clave(o.a) !== clave(cuenta))) throw new ErrorJuego('Esa oferta ya no existe');
    if (!aceptar) {
      if (!o.a) return null;
      this.buzon.ofertas = this.buzon.ofertas.filter((x) => x.id !== id);
      this.guardarBuzon();
      this.avisar(o.de, `${this.nombreDe(cuenta)} ha rechazado tu oferta de ${NOMBRE_ROL[o.rol].toLowerCase()}`);
      return null;
    }
    const r = this.restaurantes.get(o.restauranteId);
    if (!r) throw new ErrorJuego('Ese restaurante ya no existe');
    if (this.esSocio(r, cuenta)) throw new ErrorJuego('Eres socio de ese restaurante: allí no se cobra sueldo');
    if (r.socios.some((s) => this.mismaConexion(cuenta, s))) throw new ErrorJuego('Te conectas desde la misma red que un socio de ese restaurante: no puedes cobrar sueldo allí');
    const t = this.trabajoDe(cuenta);
    if (t) throw new ErrorJuego(`Ya trabajas en ${t.restaurante.nombre}: renuncia antes`);
    if ((r.empleados?.length ?? 0) >= EMPLEO.maxEmpleadosPorRestaurante) throw new ErrorJuego('Esa plantilla ya está completa');
    if (JSON.parse(r.partida).quebrado) throw new ErrorJuego('Ese restaurante está en quiebra');
    const nombre = this.nombreDe(cuenta);
    r.empleados = [...(r.empleados ?? []), { cuenta: nombre, nombre, rol: o.rol, salario: o.salario, desde: new Date().toISOString(), dias: 0 }];
    this.guardar(r);
    this.buzon.ofertas = this.buzon.ofertas.filter((x) => x.id !== id && !(x.a && clave(x.a) === clave(cuenta)));
    const c = this.cuentas[clave(cuenta)];
    if (c) {
      c.buscaTrabajo = false;
      this.escribir('cuentas.json', this.cuentas);
    }
    this.guardarBuzon();
    for (const s of r.socios) {
      this.avisar(s, `${nombre} trabaja ahora en ${r.nombre} de ${NOMBRE_ROL[o.rol].toLowerCase()} (${o.salario} €/día)`);
      this.contar(s, (x) => ({ ...x, contratados: (x.contratados ?? 0) + 1 }));
    }
    return r;
  }

  /** Termina un contrato (despido, renuncia o quiebra) y deja pendientes las valoraciones. */
  terminarContrato(restauranteId: string, cuenta: string, motivo: 'despido' | 'renuncia' | 'quiebra', quien?: string): Contrato {
    const r = this.restaurantes.get(restauranteId);
    const contrato = r && this.contratoEn(r, cuenta);
    if (!r || !contrato) throw new ErrorJuego('Ese jugador no trabaja ahí');
    r.empleados = (r.empleados ?? []).filter((c) => c !== contrato);
    this.guardar(r);
    const ahora = Date.now();
    const valorador = quien ?? r.dueno;
    this.buzon.valoraciones.push(
      { id: randomUUID().slice(0, 8), de: contrato.cuenta, tipo: 'empleador', objetivo: r.id, nombre: r.nombre, creada: ahora },
      { id: randomUUID().slice(0, 8), de: valorador, tipo: 'empleado', objetivo: contrato.cuenta, nombre: contrato.nombre, creada: ahora },
    );
    this.guardarBuzon();
    if (motivo === 'despido') this.avisar(contrato.cuenta, `Te han despedido de ${r.nombre}`, 'urgente');
    else if (motivo === 'quiebra') this.avisar(contrato.cuenta, `${r.nombre} ha quebrado: te has quedado sin trabajo`, 'urgente');
    else for (const s of r.socios) this.avisar(s, `${contrato.nombre} ha dejado su trabajo en ${r.nombre}`);
    return contrato;
  }

  /** Se ha pagado un día de trabajo: cuenta como experiencia y como día del contrato. */
  diaTrabajado(cuenta: string, rol: RolJugador, restauranteId?: string): void {
    const c = this.cuentas[clave(cuenta)];
    if (c) {
      c.experiencia = { ...c.experiencia, [rol]: (c.experiencia?.[rol] ?? 0) + 1 };
      this.escribir('cuentas.json', this.cuentas);
    }
    const r = restauranteId ? this.restaurantes.get(restauranteId) : undefined;
    const contrato = r && this.contratoEn(r, cuenta);
    if (r && contrato) {
      contrato.dias += 1;
      this.guardar(r);
    }
  }

  /** Dejar una valoración pendiente (1–5 estrellas). */
  valorar(cuenta: string, id: string, estrellas: unknown): void {
    const v = this.buzon.valoraciones.find((x) => x.id === id && clave(x.de) === clave(cuenta));
    if (!v) throw new ErrorJuego('Esa valoración ya no está pendiente');
    if (!estrellasValidas(estrellas)) throw new ErrorJuego('Elige de 1 a 5 estrellas');
    this.buzon.valoraciones = this.buzon.valoraciones.filter((x) => x !== v);
    this.guardarBuzon();
    if (v.tipo === 'empleador') {
      const r = this.restaurantes.get(v.objetivo);
      if (r) {
        r.valoracionesEmpleador = [...(r.valoracionesEmpleador ?? []), estrellas].slice(-50);
        this.guardar(r);
      }
    } else {
      const c = this.cuentas[clave(v.objetivo)];
      if (c) {
        c.valoracionesEmpleado = [...(c.valoracionesEmpleado ?? []), estrellas].slice(-50);
        this.escribir('cuentas.json', this.cuentas);
        if (estrellas === 5) this.contar(c.nombre, (x) => ({ ...x, valoracionesExcelentes: (x.valoracionesExcelentes ?? 0) + 1 }));
      }
    }
  }

  unirse(cuenta: string, codigo: string): FichaRestaurante {
    const r = [...this.restaurantes.values()].find((x) => x.codigo === String(codigo ?? '').trim().toUpperCase());
    if (!r) throw new ErrorJuego('No hay ningún restaurante con ese código');
    if (this.esSocio(r, cuenta)) return r;
    if (r.socios.length >= MAX_SOCIOS) throw new ErrorJuego(`Ese equipo ya tiene ${MAX_SOCIOS} socios`);
    r.socios.push(cuenta);
    // Quien pasa a socio deja de ser empleado ahí (sin valoraciones: no es un despido).
    r.empleados = (r.empleados ?? []).filter((c) => clave(c.cuenta) !== clave(cuenta));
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
