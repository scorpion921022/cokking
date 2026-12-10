import * as THREE from 'three';
import { CIUDAD, pasoManzana, type Trazado } from '../sim/Ciudad';
import { crearPeaton, type Figura } from './Characters';
import { geo, malla, mat } from './materials';

/** Generador pseudoaleatorio con semilla: la ciudad se ve igual en todas las pantallas. */
function azar(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Peaton = { figura: Figura; cx: number; cz: number; medio: number; t: number; sentido: number; velocidad: number; fase: number; pausa: number };
type Coche = { raiz: THREE.Group; ruedas: THREE.Object3D[]; eje: 'x' | 'z'; fijo: number; desde: number; hasta: number; pos: number; sentido: number; velocidad: number; actual: number };
type Paloma = { raiz: THREE.Group; cabeza: THREE.Object3D; x: number; z: number; volando: number; fase: number; vx: number; vz: number };

const COLORES_COCHE = ['#c94f4f', '#2f6fa8', '#f2c94c', '#f2efe6', '#3d6b4f', '#2f3337', '#e07f3a', '#8c5fb3'];

/**
 * Vida de la ciudad (solo vista, igual para todos porque usa semillas fijas):
 * vecinos que pasean por las aceras, coches que circulan y se paran si hay
 * alguien delante, palomas en la plaza que echan a volar y el agua de la fuente.
 */
export class VidaCiudad {
  readonly grupo = new THREE.Group();
  fuente: { x: number; z: number; r: number } | null = null;
  private peatones: Peaton[] = [];
  private coches: Coche[] = [];
  private palomas: Paloma[] = [];
  private readonly gotas: THREE.Mesh[] = [];
  private plaza = { x: 0, z: 0 };

  /** Reparte vecinos, coches y palomas por el trazado actual. */
  preparar(t: Trazado, _ocupadas: Map<number, unknown>): void {
    this.grupo.clear();
    this.peatones = [];
    this.coches = [];
    this.palomas = [];
    this.gotas.length = 0;
    const vida = CIUDAD.mapa.vida;
    const r = azar(20260 + t.parcelas);
    const m = CIUDAD.mapa.manzana / 2;
    const P = pasoManzana();
    const visitables = t.manzanas.filter((x) => x.tipo !== 'barrio');
    const total = Math.min(vida.peatonesMax, visitables.length * vida.peatonesPorManzana);
    for (let n = 0; n < total; n += 1) {
      const mz = visitables[n % visitables.length];
      const figura = crearPeaton(Math.floor(r() * 1000));
      this.grupo.add(figura.raiz);
      this.peatones.push({
        figura,
        cx: mz.centro.x,
        cz: mz.centro.z,
        medio: m + 1.2 + r() * 0.5,
        t: r(),
        sentido: r() < 0.5 ? -1 : 1,
        velocidad: 1 + r() * 0.6,
        fase: r() * 6,
        pausa: 0,
      });
    }
    // Coches: uno por calle de la zona visitable (en ambos sentidos alternos).
    const l = t.limites;
    const calles: { eje: 'x' | 'z'; fijo: number; desde: number; hasta: number }[] = [];
    for (let k = t.rango.minK - 1; k <= t.rango.maxK; k += 1) calles.push({ eje: 'x', fijo: (k + 0.5) * P, desde: l.minX, hasta: l.maxX });
    for (let i = t.rango.minI - 1; i <= t.rango.maxI; i += 1) calles.push({ eje: 'z', fijo: (i + 0.5) * P, desde: l.minZ, hasta: l.maxZ });
    let n = 0;
    for (const c of calles) {
      for (let j = 0; j < vida.cochesPorCalle && n < vida.cochesMax; j += 1, n += 1) {
        const { raiz, ruedas } = this.coche(COLORES_COCHE[Math.floor(r() * COLORES_COCHE.length)]);
        this.grupo.add(raiz);
        this.coches.push({ raiz, ruedas, ...c, pos: c.desde + r() * (c.hasta - c.desde), sentido: n % 2 === 0 ? 1 : -1, velocidad: vida.velocidadCoche * (0.8 + r() * 0.4), actual: 0 });
      }
    }
    // Palomas en la plaza.
    const plaza = t.manzanas.find((x) => x.tipo === 'plaza');
    this.plaza = plaza ? { ...plaza.centro } : { x: 0, z: 0 };
    for (let p = 0; p < vida.palomas; p += 1) {
      const raiz = new THREE.Group();
      raiz.add(malla(geo('paloma', () => new THREE.BoxGeometry(0.18, 0.16, 0.3)), mat('#8d9196'), 0, 0.12, 0));
      const cabeza = malla(geo('paloma-cabeza', () => new THREE.BoxGeometry(0.1, 0.1, 0.1)), mat('#6b7f86'), 0, 0.24, -0.16);
      raiz.add(cabeza);
      raiz.add(malla(geo('paloma-pico', () => new THREE.BoxGeometry(0.04, 0.03, 0.06)), mat('#e0a83a'), 0, 0.23, -0.23, false));
      this.grupo.add(raiz);
      const paloma: Paloma = { raiz, cabeza, x: 0, z: 0, volando: 0, fase: r() * 6, vx: 0, vz: 0 };
      this.posarPaloma(paloma, r);
      this.palomas.push(paloma);
    }
    // Chorros de la fuente.
    if (this.fuente) {
      for (let g = 0; g < 10; g += 1) {
        const gota = malla(geo('gota', () => new THREE.IcosahedronGeometry(0.09, 0)), mat('#bfe4f0', { rugosidad: 0.2 }), 0, 0, 0, false);
        this.gotas.push(gota);
        this.grupo.add(gota);
      }
    }
  }

  private posarPaloma(p: Paloma, r: () => number = Math.random): void {
    const ang = r() * Math.PI * 2;
    const d = 3.6 + r() * 7;
    p.x = this.plaza.x + Math.cos(ang) * d;
    p.z = this.plaza.z + Math.sin(ang) * d;
    p.volando = 0;
    p.raiz.position.set(p.x, 0.14, p.z);
    p.raiz.rotation.y = r() * Math.PI * 2;
  }

  private coche(color: string): { raiz: THREE.Group; ruedas: THREE.Object3D[] } {
    const raiz = new THREE.Group();
    const cuerpo = malla(geo('coche', () => new THREE.BoxGeometry(1.7, 0.6, 3.4)), mat(color, { rugosidad: 0.5 }), 0, 0.55, 0);
    raiz.add(cuerpo);
    raiz.add(malla(geo('coche-cabina', () => new THREE.BoxGeometry(1.5, 0.55, 1.8)), mat('#cfe6f2', { rugosidad: 0.2 }), 0, 1.1, 0.15));
    raiz.add(malla(geo('coche-techo', () => new THREE.BoxGeometry(1.55, 0.08, 1.7)), mat(color, { rugosidad: 0.5 }), 0, 1.4, 0.15, false));
    for (const x of [-0.5, 0.5]) {
      raiz.add(malla(geo('coche-faro', () => new THREE.BoxGeometry(0.3, 0.15, 0.05)), mat('#fff6d8', { emisivo: '#fff1b8' }), x, 0.65, -1.71, false));
      raiz.add(malla(geo('coche-piloto', () => new THREE.BoxGeometry(0.3, 0.12, 0.05)), mat('#c0392b', { emisivo: '#7a1a10' }), x, 0.65, 1.71, false));
    }
    const ruedas: THREE.Object3D[] = [];
    for (const [x, z] of [[-0.85, -1.1], [0.85, -1.1], [-0.85, 1.1], [0.85, 1.1]] as const) {
      const rueda = malla(geo('coche-rueda', () => new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12).rotateZ(Math.PI / 2)), mat('#1d1d22'), x, 0.32, z, false);
      raiz.add(rueda);
      ruedas.push(rueda);
    }
    return { raiz, ruedas };
  }

  update(dt: number, tiempo: number, jugadores: { x: number; z: number }[]): void {
    for (const p of this.peatones) this.pasoPeaton(p, dt, jugadores);
    for (const c of this.coches) this.pasoCoche(c, dt, jugadores);
    for (const p of this.palomas) this.pasoPaloma(p, dt, tiempo, jugadores);
    if (this.fuente) {
      const f = this.fuente;
      this.gotas.forEach((g, i) => {
        const t = (tiempo * 0.9 + i / this.gotas.length) % 1;
        const ang = (i / this.gotas.length) * Math.PI * 2;
        const d = 0.3 + t * f.r * 0.9;
        g.position.set(f.x + Math.cos(ang) * d, 1.75 + Math.sin(t * Math.PI) * 0.7 - t * 1.1, f.z + Math.sin(ang) * d);
      });
    }
  }

  /** Recorre el rectángulo de la acera alrededor de su manzana. */
  private pasoPeaton(p: Peaton, dt: number, jugadores: { x: number; z: number }[]): void {
    const lado = p.medio * 2;
    const perimetro = lado * 4;
    const pos = (t: number) => {
      const d = (((t % 1) + 1) % 1) * perimetro;
      const tramo = Math.floor(d / lado);
      const s = d - tramo * lado - p.medio;
      const h = p.medio;
      const [x, z] = tramo === 0 ? [s, -h] : tramo === 1 ? [h, s] : tramo === 2 ? [-s, h] : [-h, -s];
      return { x: p.cx + x, z: p.cz + z };
    };
    const aqui = pos(p.t);
    const cerca = jugadores.some((j) => Math.hypot(j.x - aqui.x, j.z - aqui.z) < 0.9);
    if (p.pausa > 0) p.pausa -= dt;
    const anda = !cerca && p.pausa <= 0;
    if (anda) {
      p.t += (p.sentido * p.velocidad * dt) / perimetro;
      p.fase += dt * 8 * p.velocidad;
      // De vez en cuando se para a mirar un escaparate.
      if (Math.random() < dt * 0.02) p.pausa = 1.5 + Math.random() * 2.5;
    }
    const nuevo = pos(p.t);
    const delante = pos(p.t + p.sentido * 0.002);
    const r = p.figura.raiz;
    r.position.set(nuevo.x, 0.12, nuevo.z);
    r.rotation.y = Math.atan2(-(delante.x - nuevo.x), -(delante.z - nuevo.z));
    p.figura.andar(p.fase, anda ? 1 : 0);
  }

  /** Circula por su carril; frena si hay alguien (o otro coche) delante. */
  private pasoCoche(c: Coche, dt: number, jugadores: { x: number; z: number }[]): void {
    const carril = 1.6 * c.sentido;
    const coord = (pos: number) => (c.eje === 'x' ? { x: pos, z: c.fijo + carril } : { x: c.fijo - carril, z: pos });
    const libre = (pos: number) => {
      const a = coord(pos);
      const delante = coord(pos + c.sentido * 4.5);
      for (const j of jugadores) {
        if (Math.hypot(j.x - (a.x + delante.x) / 2, j.z - (a.z + delante.z) / 2) < 2.6) return false;
      }
      for (const o of this.coches) {
        if (o === c || o.eje !== c.eje || o.fijo !== c.fijo || o.sentido !== c.sentido) continue;
        const d = (o.pos - pos) * c.sentido;
        if (d > 0 && d < 5) return false;
      }
      return true;
    };
    const objetivo = libre(c.pos) ? c.velocidad : 0;
    c.actual += (objetivo - c.actual) * Math.min(1, dt * (objetivo > c.actual ? 1.2 : 5));
    c.pos += c.sentido * c.actual * dt;
    if (c.pos > c.hasta + 2) c.pos = c.desde - 2;
    if (c.pos < c.desde - 2) c.pos = c.hasta + 2;
    const p = coord(c.pos);
    c.raiz.position.set(p.x, 0, p.z);
    // El modelo mira a -z: se gira hacia donde avanza.
    c.raiz.rotation.y = c.eje === 'x' ? (c.sentido > 0 ? -Math.PI / 2 : Math.PI / 2) : c.sentido > 0 ? Math.PI : 0;
    for (const r of c.ruedas) r.rotation.x -= (c.actual * dt) / 0.32;
  }

  /** Picotean el suelo; si alguien se acerca, echan a volar y vuelven más tarde. */
  private pasoPaloma(p: Paloma, dt: number, tiempo: number, jugadores: { x: number; z: number }[]): void {
    if (p.volando > 0) {
      p.volando += dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.raiz.position.set(p.x, 0.14 + p.volando * 3, p.z);
      p.raiz.rotation.z = Math.sin(tiempo * 30) * 0.3;
      if (p.volando > 6) {
        p.raiz.rotation.z = 0;
        this.posarPaloma(p);
      }
      return;
    }
    if (jugadores.some((j) => Math.hypot(j.x - p.x, j.z - p.z) < 2.2)) {
      p.volando = 0.01;
      const ang = Math.random() * Math.PI * 2;
      p.vx = Math.cos(ang) * 4;
      p.vz = Math.sin(ang) * 4;
      p.raiz.rotation.y = Math.atan2(-p.vx, -p.vz);
      return;
    }
    p.fase += dt;
    p.cabeza.position.y = 0.24 - Math.max(0, Math.sin(p.fase * 5)) * 0.1;
  }
}
