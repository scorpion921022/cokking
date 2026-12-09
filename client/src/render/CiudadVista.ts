import * as THREE from 'three';
import { CIUDAD, edificioTrabajo, limitesCiudad, parcela, type Edificio } from '../sim/Ciudad';
import type { Obstaculo } from './KitchenView';
import { geo, malla, mat } from './materials';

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

function hash(t: string): number {
  let h = 2166136261;
  for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return Math.abs(h);
}

/** Una caja de 1×1×1 escalada: comparte geometría con todas las demás. */
function caja(color: string, ancho: number, alto: number, fondo: number, x: number, y: number, z: number, sombra = true): THREE.Mesh {
  const m = malla(geo('ciudad-caja', () => new THREE.BoxGeometry(1, 1, 1)), mat(color, { rugosidad: 0.9 }), x, y + alto / 2, z, sombra);
  m.scale.set(ancho, alto, fondo);
  return m;
}

/**
 * La ciudad en 3D low-poly (GDD sección 12): calle principal, plaza con fuente,
 * los restaurantes de los jugadores en sus parcelas y los de bots donde se trabaja.
 */
export class CiudadVista {
  readonly grupo = new THREE.Group();
  readonly obstaculos: Obstaculo[] = [];
  private readonly fijos = new THREE.Group();
  private readonly parcelasGrupo = new THREE.Group();
  private clave = '';
  /** Puertas con su texto para las etiquetas (id → edificio). */
  readonly puertas = new Map<string, Edificio>();

  constructor() {
    this.grupo.add(this.fijos, this.parcelasGrupo);
  }

  /** (Re)construye la ciudad si cambian las parcelas ocupadas o su aspecto. */
  actualizar(parcelas: ParcelaVisible[]): void {
    const clave = JSON.stringify(parcelas.map((p) => [p.id, p.parcela, p.estado === 'quiebra', p.decoracion > 0, p.ampliado]));
    if (clave === this.clave) return;
    this.clave = clave;
    this.fijos.clear();
    this.parcelasGrupo.clear();
    this.obstaculos.length = 0;
    this.puertas.clear();
    const n = Math.max(CIUDAD.mapa.parcelasMinimas, ...parcelas.map((p) => p.parcela + 1));
    this.crearCalle(n);
    for (const t of CIUDAD.trabajos) {
      const e = edificioTrabajo(t);
      this.puertas.set(`trabajo:${t.id}`, e);
      this.crearEdificio(e, t.color, t.tejado, '#3a2a20', 2, true);
    }
    const ocupadas = new Map(parcelas.map((p) => [p.parcela, p]));
    for (let i = 0; i < n; i += 1) {
      const e = parcela(i);
      const p = ocupadas.get(i);
      if (!p) {
        this.crearSolar(e);
        this.puertas.set(`solar:${i}`, e);
        continue;
      }
      this.puertas.set(p.id, e);
      const h = hash(p.id);
      const quiebra = p.estado === 'quiebra';
      this.crearEdificio(e, quiebra ? '#9a958c' : FACHADAS[h % FACHADAS.length], '#5b4a3c', quiebra ? '#55514b' : TOLDOS[h % TOLDOS.length], p.ampliado ? 2 : 1, false, p.decoracion > 0 && !quiebra);
    }
  }

  private crearCalle(n: number): void {
    const l = limitesCiudad(n);
    const largo = l.maxX - l.minX + 30;
    const cx = (l.maxX + l.minX) / 2;
    const cesped = malla(geo('ciudad-cesped', () => new THREE.PlaneGeometry(1, 1)), mat('#7fa35f', { rugosidad: 1 }), cx, -0.02, 0, false);
    cesped.scale.set(largo + 40, 80, 1);
    cesped.rotation.x = -Math.PI / 2;
    this.fijos.add(cesped);
    // Asfalto, aceras y marcas viales.
    this.fijos.add(caja('#4a4f55', largo, 0.02, 6, cx, 0, 0, false));
    for (const lado of [-1, 1]) this.fijos.add(caja('#c9c4ba', largo, 0.06, 2.6, cx, 0, lado * 4.3, false));
    for (let x = l.minX; x < l.maxX + 10; x += 3) this.fijos.add(caja('#f2efe6', 1.4, 0.025, 0.14, x, 0, 0, false));
    // Plaza con fuente (lugar para socializar).
    const f = CIUDAD.mapa.fuente;
    const plaza = malla(geo('ciudad-plaza', () => new THREE.CylinderGeometry(4.2, 4.2, 0.05, 28)), mat('#d8cbb1', { rugosidad: 0.95 }), f.x, 0.025, f.z, false);
    this.fijos.add(plaza);
    this.fijos.add(malla(geo('ciudad-fuente', () => new THREE.CylinderGeometry(f.radio, f.radio * 1.1, 0.55, 20)), mat('#b9b2a6'), f.x, 0.27, f.z));
    this.fijos.add(malla(geo('ciudad-agua', () => new THREE.CylinderGeometry(f.radio * 0.86, f.radio * 0.86, 0.05, 20)), mat('#7fc4dc', { rugosidad: 0.2 }), f.x, 0.55, f.z, false));
    this.fijos.add(malla(geo('ciudad-pilar', () => new THREE.CylinderGeometry(0.14, 0.18, 1.2, 10)), mat('#b9b2a6'), f.x, 0.6, f.z));
    this.obstaculos.push({ minX: f.x - f.radio, maxX: f.x + f.radio, minZ: f.z - f.radio, maxZ: f.z + f.radio });
    // Bancos de la plaza.
    for (const [dx, dz, giro] of [[0, 2.8, 0], [0, -2.8, 0], [-2.8, 0, Math.PI / 2]] as const) {
      const banco = caja('#8a5a3c', 1.6, 0.45, 0.45, f.x + dx, 0, f.z + dz);
      banco.rotation.y = giro;
      this.fijos.add(banco);
    }
    // Árboles y farolas por las aceras.
    for (let x = l.minX + 2; x < l.maxX + 6; x += 7) {
      for (const lado of [-1, 1]) {
        const z = lado * 4.9;
        if (Math.abs(x - f.x) < 4.5) continue;
        if ((Math.round(x / 7) + (lado > 0 ? 1 : 0)) % 2 === 0) {
          this.fijos.add(malla(geo('ciudad-tronco', () => new THREE.CylinderGeometry(0.12, 0.16, 1.4, 8)), mat('#6b4a2f'), x, 0.7, z));
          this.fijos.add(malla(geo('ciudad-copa', () => new THREE.IcosahedronGeometry(0.8, 0)), mat('#4f8a3d', { rugosidad: 1 }), x, 1.9, z));
        } else {
          this.fijos.add(malla(geo('ciudad-farola', () => new THREE.CylinderGeometry(0.06, 0.08, 2.6, 8)), mat('#2f3337'), x, 1.3, z));
          this.fijos.add(malla(geo('ciudad-luz', () => new THREE.SphereGeometry(0.18, 10, 8)), mat('#fff2c4', { emisivo: '#ffd98a' }), x, 2.65, z, false));
        }
      }
    }
    // Límites invisibles: no se sale de la calle.
    const m = 50;
    this.obstaculos.push(
      { minX: l.minX - m, maxX: l.minX, minZ: -m, maxZ: m },
      { minX: l.maxX, maxX: l.maxX + m, minZ: -m, maxZ: m },
      { minX: -1e3, maxX: 1e3, minZ: l.maxZ, maxZ: l.maxZ + m },
      { minX: -1e3, maxX: 1e3, minZ: l.minZ - m, maxZ: l.minZ },
    );
  }

  private crearEdificio(e: Edificio, fachada: string, tejado: string, toldo: string, plantas: number, grande: boolean, plantas2 = false): void {
    const g = new THREE.Group();
    const alto = 2.6 * plantas + (grande ? 0.8 : 0);
    const { ancho, fondo } = e;
    const zc = e.centro.z;
    g.add(caja(fachada, ancho, alto, fondo, e.x, 0, zc));
    g.add(caja(tejado, ancho + 0.4, 0.35, fondo + 0.4, e.x, alto, zc));
    const frente = e.lado * -1; // la fachada mira a la calle
    const zFrente = zc + (frente * fondo) / 2;
    // Puerta, escaparates y toldo.
    g.add(caja('#3a2a20', 1.1, 2.1, 0.12, e.x, 0, zFrente + frente * 0.05));
    for (const dx of [-1, 1]) {
      const ventana = caja('#cfe6f2', ancho * 0.25, 1.2, 0.1, e.x + dx * ancho * 0.28, 0.8, zFrente + frente * 0.05, false);
      g.add(ventana);
      for (let p = 1; p < plantas; p += 1) g.add(caja('#cfe6f2', ancho * 0.2, 1, 0.1, e.x + dx * ancho * 0.25, 2.6 * p + 0.8, zFrente + frente * 0.05, false));
    }
    const t = caja(toldo, ancho * 0.9, 0.12, 1.1, e.x, 2.35, zFrente + frente * 0.55);
    t.rotation.x = frente * 0.25;
    g.add(t);
    if (plantas2) {
      // Macetas en la puerta: el local está decorado.
      for (const dx of [-0.9, 0.9]) {
        g.add(caja('#8a5a3c', 0.4, 0.4, 0.4, e.x + dx, 0, zFrente + frente * 0.5));
        g.add(malla(geo('ciudad-planta', () => new THREE.IcosahedronGeometry(0.32, 0)), mat('#4f8a3d'), e.x + dx, 0.65, zFrente + frente * 0.5));
      }
    }
    this.parcelasGrupo.add(g);
    this.obstaculos.push({ minX: e.x - ancho / 2, maxX: e.x + ancho / 2, minZ: zc - fondo / 2, maxZ: zc + fondo / 2 });
  }

  /** Parcela libre: solar con cartel de "se alquila". */
  private crearSolar(e: Edificio): void {
    const zc = e.centro.z;
    const tierra = caja('#a88f6a', e.ancho, 0.03, e.fondo, e.x, 0, zc, false);
    this.parcelasGrupo.add(tierra);
    const frente = -e.lado;
    const zFrente = zc + (frente * e.fondo) / 2 + frente * -0.6;
    this.parcelasGrupo.add(caja('#6b4a2f', 0.1, 1.2, 0.1, e.x, 0, zFrente));
    this.parcelasGrupo.add(caja('#f3ede1', 1.3, 0.7, 0.06, e.x, 1.0, zFrente));
  }

  /** Punto sobre la puerta para el cartel del edificio. */
  anclaCartel(id: string, destino: THREE.Vector3): THREE.Vector3 | null {
    const e = this.puertas.get(id);
    if (!e) return null;
    return destino.set(e.puerta.x, 3.4, e.centro.z - (e.lado * e.fondo) / 2);
  }
}
