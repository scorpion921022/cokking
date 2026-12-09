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

/** Un edificio con fachada a la calle. `lado` -1 = norte (z negativa), 1 = sur. */
export type Edificio = { x: number; lado: number; ancho: number; fondo: number; puerta: { x: number; z: number }; centro: { x: number; z: number } };

function edificio(cfg: ConfigCiudad, x: number, lado: number, ancho: number, fondo: number): Edificio {
  const fachada = cfg.mapa.fachada;
  return {
    x,
    lado,
    ancho,
    fondo,
    puerta: { x, z: lado * (fachada - 0.7) },
    centro: { x, z: lado * (fachada + fondo / 2) },
  };
}

/** Parcela `i` de los restaurantes de jugadores: se alternan norte y sur. */
export function parcela(i: number, cfg: ConfigCiudad = CIUDAD): Edificio {
  const p = cfg.mapa.parcela;
  const lado = i % 2 === 0 ? -1 : 1;
  return edificio(cfg, p.inicioX + Math.floor(i / 2) * p.separacion, lado, p.ancho, p.fondo);
}

export function edificioTrabajo(t: Trabajo, cfg: ConfigCiudad = CIUDAD): Edificio {
  return edificio(cfg, t.x, t.lado, t.ancho, t.fondo);
}

/** Zona por la que se puede andar con `n` parcelas ocupadas. */
export function limitesCiudad(n: number, cfg: ConfigCiudad = CIUDAD): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const total = Math.max(n, cfg.mapa.parcelasMinimas);
  const ultima = parcela(total - 1, cfg);
  const m = cfg.mapa.mitadCalle;
  return { minX: cfg.mapa.minX, maxX: ultima.x + cfg.mapa.parcela.ancho, minZ: -m, maxZ: m };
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
