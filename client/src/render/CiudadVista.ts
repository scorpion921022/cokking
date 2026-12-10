import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CIUDAD,
  edificioTrabajo,
  indiceParcela,
  parcela,
  parcelaBarrio,
  pasoManzana,
  trazado,
  type Edificio,
  type Manzana,
  type Trazado,
} from '../sim/Ciudad';
import type { Obstaculo } from './KitchenView';
import { geo, malla, mat } from './materials';
import { VidaCiudad } from './VidaCiudad';

/** Lo que la vista necesita saber de cada parcela ocupada (lo manda la sala de la ciudad). */
export type ParcelaVisible = {
  id: string;
  nombre: string;
  parcela: number;
  reputacion: number;
  estado: string;
  decoracion: number;
  ampliado: boolean;
};

const FACHADAS = ['#e9b384', '#9ec5ab', '#f0d78c', '#c3a6d8', '#9bc1e3', '#e8a0a0', '#d9c7a7', '#b7d68f'];
const TOLDOS = ['#c23b3b', '#2a7f62', '#2f6fa8', '#d98a1f', '#7a3b5e', '#3d6b4f'];
const BARRIO = ['#d8c3a5', '#c7b299', '#e3d5b8', '#b9a48c', '#d1bfae', '#a9b8b0', '#c9a98f', '#e0cfc0', '#b3a7c2'];
const TEJADOS = ['#7a3b2e', '#5b4a3c', '#6b5b4b', '#8a4a32', '#4f4a48'];

function hash(t: string): number {
  let h = 2166136261;
  for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return Math.abs(h);
}

/** Una caja de 1×1×1 escalada: comparte geometría con todas las demás. */
function caja(color: string, ancho: number, alto: number, fondo: number, x: number, y: number, z: number, sombra = true, opciones: Parameters<typeof mat>[1] = {}): THREE.Mesh {
  const m = malla(geo('ciudad-caja', () => new THREE.BoxGeometry(1, 1, 1)), mat(color, { rugosidad: 0.9, ...opciones }), x, y + alto / 2, z, sombra);
  m.scale.set(ancho, alto, fondo);
  return m;
}

/** Grupo en el marco de un edificio: fachada en z = +fondo/2 mirando a +z. */
function marco(e: Edificio): THREE.Group {
  const g = new THREE.Group();
  g.position.set(e.centro.x, 0, e.centro.z);
  g.rotation.y = e.giro;
  return g;
}

/**
 * Junta todas las mallas estáticas de `raiz` en una por material: miles de cajas
 * de la ciudad quedan en unas pocas decenas de llamadas de dibujo.
 */
function fusionar(raiz: THREE.Object3D, destino: THREE.Group, sombra: boolean): void {
  raiz.updateMatrixWorld(true);
  const porMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  raiz.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = (o.geometry as THREE.BufferGeometry).index ? (o.geometry as THREE.BufferGeometry).toNonIndexed() : (o.geometry as THREE.BufferGeometry).clone();
    for (const nombre of Object.keys(g.attributes)) if (nombre !== 'position' && nombre !== 'normal') g.deleteAttribute(nombre);
    g.applyMatrix4(o.matrixWorld);
    const m = o.material as THREE.Material;
    const lista = porMaterial.get(m) ?? [];
    lista.push(g);
    porMaterial.set(m, lista);
  });
  for (const [m, geos] of porMaterial) {
    const unida = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!unida) continue;
    const malla = new THREE.Mesh(unida, m);
    malla.castShadow = sombra;
    malla.receiveShadow = true;
    malla.matrixAutoUpdate = false;
    destino.add(malla);
  }
}

/**
 * La ciudad en 3D low-poly (GDD sección 12): una cuadrícula de manzanas alrededor
 * de la plaza que crece con los restaurantes. Las manzanas visitables tienen los
 * restaurantes de los jugadores, los de bots y solares en alquiler; alrededor, un
 * anillo de barrio (casas y tiendas) cierra la vista. Peatones, coches y palomas
 * le dan vida (`VidaCiudad`).
 */
export class CiudadVista {
  readonly grupo = new THREE.Group();
  readonly obstaculos: Obstaculo[] = [];
  readonly vida = new VidaCiudad();
  private readonly fijos = new THREE.Group();
  private clave = '';
  private plano: Trazado = trazado(0);
  /** Puertas con su texto para las etiquetas (id → edificio). */
  readonly puertas = new Map<string, Edificio>();

  constructor() {
    this.grupo.add(this.fijos, this.vida.grupo);
  }

  get trazado(): Trazado {
    return this.plano;
  }

  /** (Re)construye la ciudad si cambian las parcelas ocupadas o su aspecto. */
  actualizar(parcelas: ParcelaVisible[]): void {
    const n = Math.max(0, ...parcelas.map((p) => p.parcela + 1));
    const plano = trazado(n);
    const clave = JSON.stringify([plano.parcelas, parcelas.map((p) => [p.id, p.parcela, p.estado === 'quiebra', p.decoracion > 0, p.ampliado])]);
    if (clave === this.clave) return;
    this.clave = clave;
    this.plano = plano;
    for (const o of this.fijos.children) (o as THREE.Mesh).geometry?.dispose();
    this.fijos.clear();
    this.obstaculos.length = 0;
    this.puertas.clear();

    const conSombra = new THREE.Group();
    const sinSombra = new THREE.Group();
    this.crearSuelo(sinSombra);
    const ocupadas = new Map(parcelas.map((p) => [p.parcela, p]));
    for (const m of plano.manzanas) {
      if (m.tipo === 'plaza') this.crearPlaza(m, conSombra, sinSombra);
      else this.crearManzana(m, ocupadas, conSombra, sinSombra);
    }
    this.crearLimites(sinSombra);
    fusionar(conSombra, this.fijos, true);
    fusionar(sinSombra, this.fijos, false);
    this.vida.preparar(plano, ocupadas);
  }

  update(dt: number, tiempo: number, jugadores: { x: number; z: number }[]): void {
    this.vida.update(dt, tiempo, jugadores);
  }

  // ---------------------------------------------------------------------------
  // Suelo: césped, asfalto, aceras, marcas viales y pasos de cebra.

  private crearSuelo(g: THREE.Group): void {
    const t = this.plano;
    const P = pasoManzana();
    const m = CIUDAD.mapa.manzana / 2;
    const f = CIUDAD.mapa.fachada;
    const r = t.rango;
    const x0 = (r.minI - 1) * P - m - 2 * f;
    const x1 = (r.maxI + 1) * P + m + 2 * f;
    const z0 = (r.minK - 1) * P - m - 2 * f;
    const z1 = (r.maxK + 1) * P + m + 2 * f;
    const cesped = malla(geo('ciudad-cesped', () => new THREE.PlaneGeometry(1, 1)), mat('#7fa35f', { rugosidad: 1 }), (x0 + x1) / 2, -0.03, (z0 + z1) / 2, false);
    cesped.scale.set(x1 - x0 + 160, z1 - z0 + 160, 1);
    cesped.rotation.x = -Math.PI / 2;
    g.add(cesped);
    g.add(caja('#4a4f55', x1 - x0, 0.02, z1 - z0, (x0 + x1) / 2, -0.02, (z0 + z1) / 2, false));
    // Aceras de cada manzana.
    const acera = m + (f - CIUDAD.mapa.calzada);
    for (const mz of t.manzanas) {
      g.add(caja('#c9c4ba', acera * 2, 0.12, acera * 2, mz.centro.x, 0, mz.centro.z, false));
      g.add(caja('#9d988f', acera * 2 + 0.2, 0.1, acera * 2 + 0.2, mz.centro.x, 0, mz.centro.z, false));
    }
    // Línea discontinua en el centro de cada calle, entre esquinas.
    for (let i = r.minI - 1; i <= r.maxI + 1; i += 1) {
      for (let k = r.minK - 2; k <= r.maxK + 1; k += 1) {
        const z = (k + 0.5) * P;
        for (let x = i * P - m + 1; x < i * P + m; x += 3) g.add(caja('#f2efe6', 1.4, 0.025, 0.14, x, 0, z, false));
      }
    }
    for (let i = r.minI - 2; i <= r.maxI + 1; i += 1) {
      for (let k = r.minK - 1; k <= r.maxK + 1; k += 1) {
        const x = (i + 0.5) * P;
        for (let z = k * P - m + 1; z < k * P + m; z += 3) g.add(caja('#f2efe6', 0.14, 0.025, 1.4, x, 0, z, false));
      }
    }
    // Pasos de cebra en los cruces de la zona visitable.
    const c = CIUDAD.mapa.calzada;
    for (let i = r.minI - 1; i <= r.maxI; i += 1) {
      for (let k = r.minK - 1; k <= r.maxK; k += 1) {
        const cx = (i + 0.5) * P;
        const cz = (k + 0.5) * P;
        for (let s = -c + 0.4; s < c; s += 0.9) {
          for (const lado of [-1, 1]) {
            g.add(caja('#f2efe6', 0.45, 0.03, 1.6, cx + s, 0, cz + lado * (f + 1), false));
            g.add(caja('#f2efe6', 1.6, 0.03, 0.45, cx + lado * (f + 1), 0, cz + s, false));
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // La plaza: fuente, bancos, árboles, quiosco y farolas. Se puede pasear por ella.

  private crearPlaza(mz: Manzana, g: THREE.Group, s: THREE.Group): void {
    const { x, z } = mz.centro;
    const m = CIUDAD.mapa.manzana / 2;
    s.add(caja('#d8cbb1', m * 2, 0.14, m * 2, x, 0, z, false));
    const anillo = malla(geo('ciudad-plaza', () => new THREE.CylinderGeometry(7.5, 7.5, 0.05, 32)), mat('#e6dcc6', { rugosidad: 0.95 }), x, 0.15, z, false);
    s.add(anillo);
    // Caminos en cruz.
    s.add(caja('#e6dcc6', m * 2, 0.04, 3, x, 0.13, z, false));
    s.add(caja('#e6dcc6', 3, 0.04, m * 2, x, 0.13, z, false));
    const r = CIUDAD.mapa.fuente.radio;
    g.add(malla(geo('ciudad-fuente', () => new THREE.CylinderGeometry(r * 1.6, r * 1.7, 0.6, 24)), mat('#b9b2a6'), x, 0.3, z));
    s.add(malla(geo('ciudad-agua', () => new THREE.CylinderGeometry(r * 1.45, r * 1.45, 0.05, 24)), mat('#7fc4dc', { rugosidad: 0.2 }), x, 0.6, z, false));
    g.add(malla(geo('ciudad-pilar', () => new THREE.CylinderGeometry(0.2, 0.28, 1.5, 10)), mat('#b9b2a6'), x, 0.75, z));
    g.add(malla(geo('ciudad-taza', () => new THREE.CylinderGeometry(0.75, 0.4, 0.25, 16)), mat('#b9b2a6'), x, 1.5, z));
    this.obstaculos.push({ minX: x - r * 1.6, maxX: x + r * 1.6, minZ: z - r * 1.6, maxZ: z + r * 1.6 });
    this.vida.fuente = { x, z, r };
    // Bancos alrededor de la fuente.
    for (let a = 0; a < 8; a += 1) {
      if (a % 2 === 0) continue;
      const ang = (a * Math.PI) / 4;
      const bx = x + Math.cos(ang) * 5.4;
      const bz = z + Math.sin(ang) * 5.4;
      const banco = new THREE.Group();
      banco.position.set(bx, 0, bz);
      banco.rotation.y = -ang + Math.PI / 2;
      banco.add(caja('#8a5a3c', 1.8, 0.1, 0.5, 0, 0.42, 0));
      banco.add(caja('#8a5a3c', 1.8, 0.45, 0.1, 0, 0.52, 0.22));
      for (const dx of [-0.75, 0.75]) banco.add(caja('#3a3d40', 0.08, 0.42, 0.45, dx, 0, 0));
      g.add(banco);
    }
    // Árboles en jardineras en las esquinas, con flores.
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const ax = x + dx * (m - 4.5);
      const az = z + dz * (m - 4.5);
      g.add(caja('#8a7a66', 4, 0.45, 4, ax, 0, az));
      s.add(caja('#5c7f3e', 3.6, 0.04, 3.6, ax, 0.45, az, false));
      this.arbol(g, ax, az, 1.4);
      for (const [fx, fz, c] of [[-1.2, -1.2, '#e05a7a'], [1.2, -1.2, '#f2c94c'], [-1.2, 1.2, '#f2f2f2'], [1.2, 1.2, '#b06fd8']] as const) {
        s.add(malla(geo('ciudad-flor', () => new THREE.IcosahedronGeometry(0.22, 0)), mat(c), ax + fx, 0.6, az + fz, false));
      }
      this.obstaculos.push({ minX: ax - 2, maxX: ax + 2, minZ: az - 2, maxZ: az + 2 });
    }
    // Quiosco de prensa y helados.
    const kx = x + m - 3;
    const kz = z;
    g.add(caja('#2f6f8f', 2.4, 2.2, 2.4, kx, 0, kz));
    g.add(caja('#f2efe6', 2.9, 0.25, 2.9, kx, 2.2, kz));
    g.add(caja('#d23a2c', 2.5, 0.12, 0.8, kx - 1.5, 1.9, kz, true));
    this.obstaculos.push({ minX: kx - 1.2, maxX: kx + 1.2, minZ: kz - 1.2, maxZ: kz + 1.2 });
    // Fase 5: tablón de empleo (anuncios de trabajo), frente al quiosco y mirando a la fuente.
    const tx = x - m + 3;
    const tz = z;
    const tablon = new THREE.Group();
    tablon.position.set(tx, 0, tz);
    tablon.rotation.y = Math.PI / 2;
    for (const dx of [-1.1, 1.1]) tablon.add(caja('#5b3b26', 0.16, 2.3, 0.16, dx, 0, 0));
    tablon.add(caja('#9a6b43', 2.6, 1.4, 0.14, 0, 0.75, 0));
    tablon.add(caja('#c9a477', 2.35, 1.2, 0.02, 0, 0.85, 0.08, false));
    tablon.add(caja('#7a4a2c', 2.9, 0.16, 0.5, 0, 2.3, 0));
    for (const [px, py, c] of [[-0.75, 1.65, '#f6f1e3'], [0, 1.55, '#fde68a'], [0.72, 1.7, '#cde9f6'], [-0.4, 1.05, '#f8d5d5'], [0.5, 1.1, '#f6f1e3']] as const) {
      tablon.add(caja(c, 0.5, 0.42, 0.02, px, py - 0.21, 0.1, false));
    }
    g.add(tablon);
    this.obstaculos.push({ minX: tx - 0.3, maxX: tx + 0.3, minZ: tz - 1.4, maxZ: tz + 1.4 });
    this.puertas.set('tablon', {
      manzana: [mz.i, mz.k],
      cara: 1,
      ancho: 2.6,
      fondo: 0.3,
      normal: { x: 1, z: 0 },
      giro: Math.PI / 2,
      centro: { x: tx, z: tz },
      fachada: { x: tx + 0.1, z: tz },
      puerta: { x: tx + 1, z: tz },
      caja: { minX: tx - 0.3, maxX: tx + 0.3, minZ: tz - 1.4, maxZ: tz + 1.4 },
    });
    // Farolas.
    for (const [dx, dz] of [[-6, 0], [6, 0], [0, -6], [0, 6]] as const) this.farola(g, s, x + dx * 1.35, z + dz * 1.35);
  }

  // ---------------------------------------------------------------------------
  // Manzanas: restaurantes, solares y barrio.

  private crearManzana(mz: Manzana, ocupadas: Map<number, ParcelaVisible>, g: THREE.Group, s: THREE.Group): void {
    const { x, z } = mz.centro;
    const m = CIUDAD.mapa.manzana / 2;
    const fondo = CIUDAD.mapa.parcela.fondo;
    // Patio interior de la manzana.
    const patio = m * 2 - 2 * fondo - 0.4;
    s.add(caja('#7fa35f', patio, 0.13, patio, x, 0, z, false));
    this.arbol(g, x + 2, z - 1.5, 1.2);
    this.arbol(g, x - 2.5, z + 2, 1);
    this.obstaculos.push({ minX: x - m, maxX: x + m, minZ: z - m, maxZ: z + m });
    const visitable = mz.tipo === 'parcelas';
    for (let cara = 0; cara < 4; cara += 1) {
      const trabajo = CIUDAD.trabajos.find((t) => t.manzana[0] === mz.i && t.manzana[1] === mz.k && t.cara === cara);
      if (trabajo) {
        const e = edificioTrabajo(trabajo);
        this.puertas.set(`trabajo:${trabajo.id}`, e);
        this.edificio(g, s, e, trabajo.color, trabajo.tejado, '#3a2a20', 2, true, false, true);
        continue;
      }
      for (let hueco = 0; hueco < CIUDAD.mapa.porCara; hueco += 1) {
        if (!visitable) {
          this.casa(g, s, parcelaBarrio(mz.i, mz.k, cara, hueco), hash(`${mz.i},${mz.k},${cara},${hueco}`));
          continue;
        }
        const n = indiceParcela(mz.i, mz.k, cara, hueco);
        const e = parcela(n);
        const p = ocupadas.get(n);
        if (!p) {
          this.solar(g, s, e);
          this.puertas.set(`solar:${n}`, e);
          continue;
        }
        this.puertas.set(p.id, e);
        const h = hash(p.id);
        const quiebra = p.estado === 'quiebra';
        this.edificio(g, s, e, quiebra ? '#9a958c' : FACHADAS[h % FACHADAS.length], '#5b4a3c', quiebra ? '#55514b' : TOLDOS[h % TOLDOS.length], p.ampliado ? 2 : 1, false, p.decoracion > 0 && !quiebra, !quiebra);
      }
    }
    // Árboles y farolas en la acera, entre las puertas.
    const borde = m + 1.95;
    for (let cara = 0; cara < 4; cara += 1) {
      for (const u of [-m + CIUDAD.mapa.parcela.separacion, m - 3]) {
        const p = girarCara(u, -borde, cara);
        if (u > 0) this.farola(g, s, x + p.x, z + p.z);
        else this.arbol(g, x + p.x, z + p.z, 0.9);
      }
    }
  }

  /** Restaurante (de jugador o de bots). Fachada a +z en su marco. */
  private edificio(g: THREE.Group, s: THREE.Group, e: Edificio, fachada: string, tejado: string, toldo: string, plantas: number, grande: boolean, macetas: boolean, luces: boolean): void {
    const c = marco(e);
    const alto = 2.6 * plantas + (grande ? 0.8 : 0);
    const { ancho, fondo } = e;
    const fz = fondo / 2;
    c.add(caja(fachada, ancho, alto, fondo, 0, 0, 0));
    c.add(caja(tejado, ancho + 0.4, 0.35, fondo + 0.4, 0, alto, 0));
    c.add(caja('#3a2a20', 1.1, 2.1, 0.12, 0, 0, fz + 0.05));
    const vidrio = luces ? { emisivo: '#ffe1a0' } : {};
    for (const dx of [-1, 1]) {
      c.add(caja('#cfe6f2', ancho * 0.25, 1.2, 0.1, dx * ancho * 0.28, 0.8, fz + 0.05, false, vidrio));
      for (let p = 1; p < plantas; p += 1) c.add(caja('#cfe6f2', ancho * 0.2, 1, 0.1, dx * ancho * 0.25, 2.6 * p + 0.8, fz + 0.05, false));
    }
    // Rótulo sobre la puerta y toldo.
    c.add(caja(toldo, ancho * 0.5, 0.5, 0.12, 0, 2.55, fz + 0.08));
    const t = caja(toldo, ancho * 0.9, 0.12, 1.1, 0, 2.15, fz + 0.55);
    t.rotation.x = 0.25;
    c.add(t);
    if (macetas) {
      for (const dx of [-0.9, 0.9]) {
        c.add(caja('#8a5a3c', 0.4, 0.4, 0.4, dx, 0, fz + 0.5));
        c.add(malla(geo('ciudad-planta', () => new THREE.IcosahedronGeometry(0.32, 0)), mat('#4f8a3d'), dx, 0.65, fz + 0.5));
      }
    }
    if (grande) {
      // Mástil con bandera: los restaurantes de la ciudad se ven de lejos.
      c.add(caja('#d9d4ca', 0.08, 2.2, 0.08, ancho / 2 - 0.6, alto, fz - 0.6));
      c.add(caja(toldo === '#3a2a20' ? tejado : toldo, 0.9, 0.55, 0.04, ancho / 2 - 0.1, alto + 1.55, fz - 0.6, false));
    }
    g.add(c);
    void s;
  }

  /** Parcela libre: solar con cartel de "se alquila". */
  private solar(g: THREE.Group, s: THREE.Group, e: Edificio): void {
    const c = marco(e);
    s.add(c);
    c.add(caja('#a88f6a', e.ancho, 0.16, e.fondo, 0, 0, 0, false));
    const fz = e.fondo / 2 - 0.6;
    const cartel = marco(e);
    cartel.add(caja('#6b4a2f', 0.1, 1.2, 0.1, 0, 0, fz));
    cartel.add(caja('#f3ede1', 1.3, 0.7, 0.06, 0, 1.0, fz));
    cartel.add(caja('#d98a1f', 1.3, 0.12, 0.07, 0, 1.55, fz));
    // Valla baja de obra.
    for (const dx of [-e.ancho / 2 + 0.6, e.ancho / 2 - 0.6]) cartel.add(caja('#d9d4ca', 0.08, 0.8, e.fondo - 1, dx, 0, -0.5));
    g.add(cartel);
  }

  /** Casa o tienda del barrio (decorado, sin puerta que se use). */
  private casa(g: THREE.Group, s: THREE.Group, e: Edificio, h: number): void {
    const c = marco(e);
    const fz = e.fondo / 2;
    if (h % 11 === 0) {
      // Un jardincillo entre casas.
      s.add(c);
      c.add(caja('#6f9a4f', e.ancho, 0.16, e.fondo, 0, 0, 0, false));
      const arboles = marco(e);
      this.arbol(arboles, -2, 0, 1.1);
      this.arbol(arboles, 2, -1, 1.3);
      g.add(arboles);
      return;
    }
    const plantas = 1 + (h % 3);
    const alto = 2.6 * plantas + 0.4;
    const ancho = e.ancho - (h % 2) * 0.6;
    const color = BARRIO[h % BARRIO.length];
    c.add(caja(color, ancho, alto, e.fondo, 0, 0, 0));
    c.add(caja(TEJADOS[(h >> 3) % TEJADOS.length], ancho + 0.3, 0.3, e.fondo + 0.3, 0, alto, 0));
    const tienda = (h >> 2) % 3 === 0;
    c.add(caja('#4a3a2e', 1, 2, 0.1, tienda ? -ancho * 0.3 : 0, 0, fz + 0.05));
    if (tienda) {
      c.add(caja('#cfe6f2', ancho * 0.45, 1.5, 0.1, ancho * 0.15, 0.5, fz + 0.05, false, { emisivo: '#ffe1a0' }));
      const toldo = caja(TOLDOS[(h >> 4) % TOLDOS.length], ancho * 0.6, 0.1, 1, ancho * 0.12, 2.2, fz + 0.5);
      toldo.rotation.x = 0.3;
      c.add(toldo);
    }
    for (let p = tienda ? 1 : 0; p < plantas; p += 1) {
      for (const dx of [-1, 1]) {
        if (p === 0 && dx === 0) continue;
        c.add(caja('#bcd6e3', 1.1, 1, 0.1, dx * ancho * 0.28, 2.6 * p + 0.9, fz + 0.05, false));
        c.add(caja('#f2efe6', 1.3, 0.1, 0.25, dx * ancho * 0.28, 2.6 * p + 0.82, fz + 0.12, false));
      }
    }
    if (h % 4 === 1 && plantas > 1) c.add(caja('#8a5a3c', 2, 0.1, 0.7, 0, 2.6 + 0.4, fz + 0.35));
    g.add(c);
  }

  private arbol(g: THREE.Object3D, x: number, z: number, escala: number): void {
    g.add(malla(geo('ciudad-tronco', () => new THREE.CylinderGeometry(0.12, 0.16, 1.4, 8)), mat('#6b4a2f'), x, 0.7 * escala, z));
    const copa = malla(geo('ciudad-copa', () => new THREE.IcosahedronGeometry(0.8, 0)), mat('#4f8a3d', { rugosidad: 1 }), x, 1.9 * escala, z);
    copa.scale.setScalar(escala);
    g.add(copa);
  }

  private farola(g: THREE.Group, s: THREE.Group, x: number, z: number): void {
    g.add(malla(geo('ciudad-farola', () => new THREE.CylinderGeometry(0.06, 0.08, 2.8, 8)), mat('#2f3337'), x, 1.4, z));
    s.add(malla(geo('ciudad-luz', () => new THREE.SphereGeometry(0.2, 10, 8)), mat('#fff2c4', { emisivo: '#ffd98a' }), x, 2.85, z, false));
  }

  // ---------------------------------------------------------------------------
  // Fin de la zona visitable: vallas de obra en las calles que siguen y muros invisibles.

  private crearLimites(g: THREE.Group): void {
    const l = this.plano.limites;
    const r = this.plano.rango;
    const P = pasoManzana();
    const f = CIUDAD.mapa.fachada;
    const valla = (x: number, z: number, aLoLargoDeX: boolean) => {
      const largo = 2 * f;
      for (let s = -largo / 2 + 0.5; s < largo / 2; s += 1) {
        const color = Math.round(s + 10) % 2 === 0 ? '#d23a2c' : '#f2efe6';
        g.add(aLoLargoDeX ? caja(color, 1, 0.3, 0.12, x + s + 0.5, 0.7, z) : caja(color, 0.12, 0.3, 1, x, 0.7, z + s + 0.5));
      }
      for (const s of [-largo / 2 + 0.3, 0, largo / 2 - 0.3]) {
        g.add(aLoLargoDeX ? caja('#2f3337', 0.1, 1, 0.1, x + s, 0, z) : caja('#2f3337', 0.1, 1, 0.1, x, 0, z + s));
        const cono = malla(geo('ciudad-cono', () => new THREE.ConeGeometry(0.22, 0.6, 8)), mat('#e8792b'), aLoLargoDeX ? x + s + 0.4 : x + 0.6, 0.3, aLoLargoDeX ? z + 0.6 : z + s + 0.4, false);
        g.add(cono);
      }
    };
    for (let k = r.minK - 1; k <= r.maxK; k += 1) {
      const z = (k + 0.5) * P;
      valla(l.minX, z, false);
      valla(l.maxX, z, false);
    }
    for (let i = r.minI - 1; i <= r.maxI; i += 1) {
      const x = (i + 0.5) * P;
      valla(x, l.minZ, true);
      valla(x, l.maxZ, true);
    }
    const m = 80;
    this.obstaculos.push(
      { minX: l.minX - m, maxX: l.minX, minZ: -1e4, maxZ: 1e4 },
      { minX: l.maxX, maxX: l.maxX + m, minZ: -1e4, maxZ: 1e4 },
      { minX: -1e4, maxX: 1e4, minZ: l.maxZ, maxZ: l.maxZ + m },
      { minX: -1e4, maxX: 1e4, minZ: l.minZ - m, maxZ: l.minZ },
    );
  }

  /** Punto sobre la puerta para el cartel del edificio. */
  anclaCartel(id: string, destino: THREE.Vector3): THREE.Vector3 | null {
    const e = this.puertas.get(id);
    if (!e) return null;
    return destino.set(e.fachada.x + e.normal.x * 0.3, 3.4, e.fachada.z + e.normal.z * 0.3);
  }
}

/** Gira (u, v) del marco de la cara norte a la cara `cara` (como en `sim/Ciudad`). */
function girarCara(u: number, v: number, cara: number): { x: number; z: number } {
  let a = u;
  let b = v;
  for (let n = 0; n < cara; n += 1) [a, b] = [-b, a];
  return { x: a, z: b };
}
