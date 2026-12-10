import ciudadJson from '../config/ciudad.json';
import { Partida } from './Partida';
import type { Balance, Empleado, Layout, RolEmpleado } from './types';
import { TIPOS_INGREDIENTE } from './types';

/**
 * Ciudad compartida (fase 4, GDD sección 12): plano de la calle, parcelas de los
 * restaurantes de jugadores y restaurantes de bots donde se trabaja por un sueldo.
 * Sin Three.js: lo usan el servidor y la vista.
 */
export type ConfigCiudad = typeof ciudadJson;
export type Trabajo = ConfigCiudad['trabajos'][number];
export const CIUDAD: ConfigCiudad = ciudadJson;

/** Un punto del suelo de la ciudad. */
export type Punto = { x: number; z: number };

/**
 * Un edificio con fachada a una calle. `normal` apunta de la fachada a la calle;
 * `giro` es el ángulo (eje y) que lleva el +z local de la vista a esa normal.
 * `ancho` va a lo largo de la fachada y `fondo` hacia dentro de la manzana.
 */
export type Edificio = {
  manzana: [number, number];
  cara: number;
  ancho: number;
  fondo: number;
  normal: Punto;
  giro: number;
  centro: Punto;
  fachada: Punto;
  puerta: Punto;
  caja: { minX: number; maxX: number; minZ: number; maxZ: number };
};

export type TipoManzana = 'plaza' | 'parcelas' | 'barrio';
export type Manzana = { i: number; k: number; tipo: TipoManzana; centro: Punto };

/** Trazado visible de la ciudad para `n` parcelas en uso. */
export type Trazado = {
  /** Parcelas que se dibujan (ocupadas y en alquiler). */
  parcelas: number;
  manzanas: Manzana[];
  /** Zona por la que se anda: las calles que rodean las manzanas visitables. */
  limites: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Rango de manzanas visitables (sin el barrio de alrededor). */
  rango: { minI: number; maxI: number; minK: number; maxK: number };
};

/** Distancia entre centros de manzanas: manzana + una calle. */
export function pasoManzana(cfg: ConfigCiudad = CIUDAD): number {
  return cfg.mapa.manzana + 2 * cfg.mapa.fachada;
}

export function centroManzana(i: number, k: number, cfg: ConfigCiudad = CIUDAD): Punto {
  const p = pasoManzana(cfg);
  return { x: i * p, z: k * p };
}

/** Gira un punto 90° (cara 0 = norte, 1 = este, 2 = sur, 3 = oeste). */
function girar(x: number, z: number, cara: number): Punto {
  let a = x;
  let b = z;
  for (let n = 0; n < ((cara % 4) + 4) % 4; n += 1) [a, b] = [-b, a];
  return { x: a + 0, z: b + 0 };
}

/**
 * Edificio en una cara de una manzana. En el marco de la cara norte la fachada
 * está en z = -manzana/2 y la cara ocupa x ∈ [-m/2, m/2 - fondoParcela]: las
 * cuatro caras giradas forman un molinete y no se pisan en las esquinas.
 */
export function edificioEn(i: number, k: number, cara: number, u: number, ancho: number, fondo: number, cfg: ConfigCiudad = CIUDAD): Edificio {
  const m = cfg.mapa.manzana / 2;
  const c = centroManzana(i, k, cfg);
  const mover = (x: number, z: number): Punto => {
    const g = girar(x, z, cara);
    return { x: g.x + c.x, z: g.z + c.z };
  };
  const normal = girar(0, -1, cara);
  const centro = mover(u, -m + fondo / 2);
  const a = Math.abs(normal.z) > 0.5 ? ancho / 2 : fondo / 2;
  const b = Math.abs(normal.z) > 0.5 ? fondo / 2 : ancho / 2;
  return {
    manzana: [i, k],
    cara,
    ancho,
    fondo,
    normal,
    giro: Math.atan2(normal.x, normal.z),
    centro,
    fachada: mover(u, -m),
    puerta: mover(u, -m - 0.7),
    caja: { minX: centro.x - a, maxX: centro.x + a, minZ: centro.z - b, maxZ: centro.z + b },
  };
}

/** Posición `u` (a lo largo de la fachada) del hueco `h` de una cara. */
function huecoU(h: number, cfg: ConfigCiudad): number {
  const p = cfg.mapa.parcela;
  return -cfg.mapa.manzana / 2 + p.separacion / 2 + h * p.separacion;
}

const reservadas = (cfg: ConfigCiudad) => new Set(cfg.trabajos.map((t) => `${t.manzana[0]},${t.manzana[1]},${t.cara}`));

/** Una parcela de jugador: manzana, cara y hueco. */
export type Ubicacion = { i: number; k: number; cara: number; hueco: number };

const cacheOrden = new WeakMap<ConfigCiudad, Ubicacion[]>();

/**
 * Orden en que se ocupan las parcelas: de la plaza hacia fuera, anillo a anillo,
 * y en cada manzana primero la cara que mira hacia la plaza. Así la ciudad crece
 * alrededor de la plaza y las calles "doblan la esquina".
 */
function orden(n: number, cfg: ConfigCiudad): Ubicacion[] {
  let lista = cacheOrden.get(cfg);
  if (lista && lista.length > n) return lista;
  lista = [];
  const r = reservadas(cfg);
  const porCara = cfg.mapa.porCara;
  const paso = pasoManzana(cfg);
  const desempate = [2, 1, 3, 0];
  for (let anillo = 1; lista.length <= n; anillo += 1) {
    const manzanas: [number, number][] = [];
    for (let i = -anillo; i <= anillo; i += 1) {
      for (let k = -anillo; k <= anillo; k += 1) if (Math.max(Math.abs(i), Math.abs(k)) === anillo) manzanas.push([i, k]);
    }
    const angulo = (i: number, k: number) => (Math.atan2(k, i) + 2 * Math.PI) % (2 * Math.PI);
    manzanas.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])) || angulo(a[0], a[1]) - angulo(b[0], b[1]));
    for (const [i, k] of manzanas) {
      const caras = [0, 1, 2, 3]
        .filter((cara) => !r.has(`${i},${k},${cara}`))
        .map((cara) => {
          const nrm = girar(0, -1, cara);
          const d = Math.hypot(i * paso + nrm.x * paso / 2, k * paso + nrm.z * paso / 2);
          return { cara, d };
        })
        .sort((a, b) => a.d - b.d || desempate.indexOf(a.cara) - desempate.indexOf(b.cara));
      for (const { cara } of caras) for (let hueco = 0; hueco < porCara; hueco += 1) lista.push({ i, k, cara, hueco });
    }
  }
  cacheOrden.set(cfg, lista);
  return lista;
}

export function ubicacion(n: number, cfg: ConfigCiudad = CIUDAD): Ubicacion {
  return orden(n, cfg)[n];
}

/** Parcela `n` de los restaurantes de jugadores. */
export function parcela(n: number, cfg: ConfigCiudad = CIUDAD): Edificio {
  const u = ubicacion(n, cfg);
  const p = cfg.mapa.parcela;
  return edificioEn(u.i, u.k, u.cara, huecoU(u.hueco, cfg), p.ancho, p.fondo, cfg);
}

/** Edificio de relleno (barrio): mismas parcelas, sin puerta que se pueda usar. */
export function parcelaBarrio(i: number, k: number, cara: number, hueco: number, cfg: ConfigCiudad = CIUDAD): Edificio {
  const p = cfg.mapa.parcela;
  return edificioEn(i, k, cara, huecoU(hueco, cfg), p.ancho, p.fondo, cfg);
}

/** Un restaurante de bots ocupa una cara entera de su manzana, centrado en ella. */
export function edificioTrabajo(t: Trabajo, cfg: ConfigCiudad = CIUDAD): Edificio {
  const u = -cfg.mapa.parcela.fondo / 2;
  return edificioEn(t.manzana[0], t.manzana[1], t.cara, u, t.ancho, t.fondo, cfg);
}

/** Manzanas visibles y zona por la que se anda con `n` parcelas en uso (máximo índice + 1). */
export function trazado(n: number, cfg: ConfigCiudad = CIUDAD): Trazado {
  const parcelas = Math.max(cfg.mapa.parcelasMinimas, n + cfg.mapa.libresExtra);
  const visitables = new Set<string>(['0,0']);
  for (let j = 0; j < parcelas; j += 1) {
    const u = ubicacion(j, cfg);
    visitables.add(`${u.i},${u.k}`);
  }
  for (const t of cfg.trabajos) visitables.add(`${t.manzana[0]},${t.manzana[1]}`);
  const lista = [...visitables].map((c) => c.split(',').map(Number) as [number, number]);
  const rango = {
    minI: Math.min(...lista.map((c) => c[0])),
    maxI: Math.max(...lista.map((c) => c[0])),
    minK: Math.min(...lista.map((c) => c[1])),
    maxK: Math.max(...lista.map((c) => c[1])),
  };
  const manzanas: Manzana[] = [];
  for (let i = rango.minI - 1; i <= rango.maxI + 1; i += 1) {
    for (let k = rango.minK - 1; k <= rango.maxK + 1; k += 1) {
      const clave = `${i},${k}`;
      const tipo: TipoManzana = clave === '0,0' ? 'plaza' : visitables.has(clave) ? 'parcelas' : 'barrio';
      manzanas.push({ i, k, tipo, centro: centroManzana(i, k, cfg) });
    }
  }
  const paso = pasoManzana(cfg);
  const borde = cfg.mapa.manzana / 2 + 2 * cfg.mapa.fachada;
  return {
    parcelas,
    manzanas,
    rango,
    limites: {
      minX: rango.minI * paso - borde,
      maxX: rango.maxI * paso + borde,
      minZ: rango.minK * paso - borde,
      maxZ: rango.maxK * paso + borde,
    },
  };
}

/** Zona por la que se puede andar con `n` parcelas en uso (máximo índice + 1). */
export function limitesCiudad(n: number, cfg: ConfigCiudad = CIUDAD): Trazado['limites'] {
  return trazado(n, cfg).limites;
}

/** ¿Está alguien junto a la puerta de un edificio? */
export function junto(e: Edificio, x: number, z: number, cfg: ConfigCiudad = CIUDAD): boolean {
  return Math.hypot(e.puerta.x - x, e.puerta.z - z) <= cfg.mapa.alcancePuerta;
}

/**
 * La partida de un restaurante de bots para un turno de trabajo: licencias y menú
 * fijos, despensa llena, caja de empresa y su propio personal bot. El servicio es
 * más corto que en un restaurante propio.
 */
export function partidaTrabajo(balanceBase: Balance, layout: Layout, t: Trabajo, semilla: number): Partida {
  const balance = structuredClone(balanceBase);
  balance.jornada.segundosPreparacion = t.segundosPreparacion;
  balance.jornada.duracionSegundos = t.segundosServicio;
  const p = Partida.nueva(balance, layout, semilla);
  const e = p.estado;
  e.caja = 1_000_000;
  e.alquilerPrepagadoHasta = 1_000_000;
  e.licencias = [...t.licencias];
  e.menu = t.menu.map((recetaId) => ({ recetaId, factor: 1 }));
  e.reputacionBase = t.reputacion;
  e.inventario.splice(0, e.inventario.length, ...TIPOS_INGREDIENTE.map((tipo) => ({ tipo, cantidad: 99, caduca: 1_000_000 })));
  const nombres = balance.personal.nombres;
  e.personal = t.personal.map(
    (rol, i): Empleado => ({
      id: `${t.id}-${rol}`,
      nombre: nombres[(semilla + i * 3) % nombres.length],
      rol: rol as RolEmpleado,
      velocidad: 1,
      destreza: 1,
      salario: 0,
      dias: 0,
      color: 0x2b3a4a,
    }),
  );
  return p;
}

/** Sueldo de un turno: fijo + por cliente atendido. */
export function sueldoTurno(t: Trabajo, atendidos: number): number {
  return t.salarioBase + t.porCliente * atendidos;
}

/** Índice de parcela de un hueco (manzana, cara, hueco), o -1 si está reservado a un trabajo. */
export function indiceParcela(i: number, k: number, cara: number, hueco: number, cfg: ConfigCiudad = CIUDAD): number {
  const r = Math.max(Math.abs(i), Math.abs(k));
  const lista = orden((2 * r + 1) ** 2 * 4 * cfg.mapa.porCara, cfg);
  return lista.findIndex((u) => u.i === i && u.k === k && u.cara === cara && u.hueco === hueco);
}
