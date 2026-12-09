import * as THREE from 'three';
import type { Cliente, Objeto } from '../sim/types';
import { crearMallaObjeto, firmaObjeto } from './ItemMesh';
import { PALETA, geo, malla, mat } from './materials';

/** Figura humanoide low-poly con articulaciones simples para andar y trabajar. */
class Figura {
  readonly raiz = new THREE.Group();
  readonly cuerpo = new THREE.Group();
  readonly brazoI = new THREE.Group();
  readonly brazoD = new THREE.Group();
  readonly piernaI = new THREE.Group();
  readonly piernaD = new THREE.Group();
  readonly cabeza = new THREE.Group();

  constructor(colorTorso: string, colorPiernas: string, colorBrazos: string) {
    this.raiz.add(this.cuerpo);
    for (const [pierna, x] of [[this.piernaI, -0.11], [this.piernaD, 0.11]] as const) {
      pierna.position.set(x, 0.48, 0);
      pierna.add(malla(geo('pierna', () => new THREE.BoxGeometry(0.15, 0.48, 0.16).translate(0, -0.24, 0)), mat(colorPiernas)));
      pierna.add(malla(geo('zapato', () => new THREE.BoxGeometry(0.16, 0.07, 0.24).translate(0, -0.45, -0.03)), mat('#2a2522')));
      this.cuerpo.add(pierna);
    }
    this.cuerpo.add(malla(geo('torso', () => new THREE.BoxGeometry(0.46, 0.5, 0.28)), mat(colorTorso), 0, 0.74, 0));
    for (const [brazo, x] of [[this.brazoI, -0.29], [this.brazoD, 0.29]] as const) {
      brazo.position.set(x, 0.95, 0);
      brazo.add(malla(geo('brazo', () => new THREE.BoxGeometry(0.12, 0.44, 0.13).translate(0, -0.2, 0)), mat(colorBrazos)));
      brazo.add(malla(geo('mano', () => new THREE.BoxGeometry(0.11, 0.1, 0.11).translate(0, -0.46, 0)), mat(PALETA.piel)));
      this.cuerpo.add(brazo);
    }
    this.cabeza.position.y = 1.0;
    this.cabeza.add(malla(geo('cabeza', () => new THREE.BoxGeometry(0.32, 0.3, 0.3).translate(0, 0.17, 0)), mat(PALETA.piel)));
    for (const x of [-0.07, 0.07]) {
      this.cabeza.add(malla(geo('ojo', () => new THREE.BoxGeometry(0.04, 0.05, 0.02)), mat('#1d1b1a'), x, 0.2, -0.155, false));
    }
    this.cuerpo.add(this.cabeza);
  }

  /** Ciclo de andar: fase en radianes, intensidad 0..1. */
  andar(fase: number, intensidad: number): void {
    const a = Math.sin(fase) * 0.7 * intensidad;
    this.piernaI.rotation.x = a;
    this.piernaD.rotation.x = -a;
    this.brazoI.rotation.x = -a * 0.8;
    this.brazoD.rotation.x = a * 0.8;
    this.cuerpo.position.y = Math.abs(Math.cos(fase)) * 0.05 * intensidad;
  }
}

export class ChefView {
  readonly figura = new Figura(PALETA.chef, PALETA.pantalon, PALETA.chef);
  private readonly ancla = new THREE.Group();
  private firma = '';
  private fase = 0;
  private squash = 0;

  constructor() {
    const f = this.figura;
    // Delantal y gorro de chef.
    f.cuerpo.add(malla(geo('delantal', () => new THREE.BoxGeometry(0.4, 0.5, 0.02)), mat(PALETA.chefDelantal), 0, 0.62, -0.15, false));
    f.cabeza.add(malla(geo('gorro-base', () => new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10)), mat(PALETA.chef), 0, 0.37, 0));
    f.cabeza.add(malla(geo('gorro-copa', () => new THREE.SphereGeometry(0.21, 10, 8)), mat(PALETA.chef), 0, 0.52, 0));
    f.cabeza.add(malla(geo('pañuelo', () => new THREE.BoxGeometry(0.3, 0.06, 0.04)), mat('#d23a2c'), 0, -0.02, -0.14, false));
    this.ancla.position.set(0, 0.92, -0.38);
    f.cuerpo.add(this.ancla);
  }

  get raiz(): THREE.Group {
    return this.figura.raiz;
  }

  /** Feedback visual de coger/soltar: un pequeño aplastamiento. */
  golpe(): void {
    this.squash = 1;
  }

  update(dt: number, velocidad: number, enMano: Objeto | null, trabajando: boolean, tiempo: number): void {
    const f = this.figura;
    const firma = firmaObjeto(enMano);
    if (firma !== this.firma) {
      this.firma = firma;
      this.ancla.clear();
      if (enMano) this.ancla.add(crearMallaObjeto(enMano));
    }

    const intensidad = Math.min(1, velocidad / 3.5);
    this.fase += dt * (6 + velocidad * 2.2);
    f.andar(this.fase, intensidad);

    if (trabajando) {
      // Golpe de cuchillo / frotar: los dos brazos al frente, vaivén rápido.
      const vaiven = Math.sin(tiempo * 22) * 0.35;
      f.brazoD.rotation.x = 1.2 + vaiven;
      f.brazoI.rotation.x = 1.0 - vaiven * 0.5;
    } else if (enMano) {
      f.brazoI.rotation.x = 1.35;
      f.brazoD.rotation.x = 1.35;
    }

    this.squash = Math.max(0, this.squash - dt * 6);
    const s = Math.sin(this.squash * Math.PI) * 0.12;
    f.raiz.scale.set(1 + s * 0.6, 1 - s, 1 + s * 0.6);
  }

  estabilizar(): void {
    this.figura.andar(0, 0);
    this.squash = 0;
    this.figura.raiz.scale.setScalar(1);
  }
}

type VistaCliente = { figura: Figura; fase: number };

export class CustomersView {
  readonly grupo = new THREE.Group();
  private readonly vistas = new Map<number, VistaCliente>();

  update(clientes: Cliente[], dt: number): void {
    const vivos = new Set<number>();
    for (const c of clientes) {
      vivos.add(c.id);
      let v = this.vistas.get(c.id);
      if (!v) {
        const color = `#${c.colorCamisa.toString(16).padStart(6, '0')}`;
        const figura = new Figura(color, '#3b4a63', color);
        // Pelo para variar siluetas.
        figura.cabeza.add(malla(geo('pelo', () => new THREE.BoxGeometry(0.34, 0.1, 0.32)), mat(c.id % 3 === 0 ? '#2b1e16' : c.id % 3 === 1 ? '#8a5a2b' : '#d9b36c'), 0, 0.33, 0.01));
        figura.raiz.position.set(c.x, 0, c.z);
        this.grupo.add(figura.raiz);
        v = { figura, fase: c.id };
        this.vistas.set(c.id, v);
      }

      const r = v.figura.raiz;
      const dx = c.x - r.position.x;
      const dz = c.z - r.position.z;
      const movimiento = Math.hypot(dx, dz);
      r.position.x = c.x;
      r.position.z = c.z;

      const sentado = c.fase === 'pidiendo' || c.fase === 'esperandoComida' || c.fase === 'comiendo' || c.fase === 'esperandoCuenta';
      if (movimiento > 0.0005) {
        r.rotation.y = Math.atan2(-dx, -dz);
        v.fase += dt * 9;
        v.figura.andar(v.fase, 1);
      } else if (sentado) {
        r.rotation.y = 0; // mirando a la cocina (-z)
        v.figura.andar(0, 0);
        v.figura.piernaI.rotation.x = v.figura.piernaD.rotation.x = Math.PI / 2;
        v.figura.cuerpo.position.y = -0.02;
        if (c.fase === 'comiendo') {
          v.figura.brazoD.rotation.x = 1.1 + Math.sin(v.fase) * 0.4;
          v.fase += dt * 7;
        } else if (c.fase === 'pidiendo' || c.fase === 'esperandoCuenta') {
          v.figura.brazoD.rotation.x = 2.7; // levanta la mano para llamar
        }
      } else {
        v.figura.andar(0, 0);
        r.rotation.y = Math.PI; // en la cola, mirando hacia dentro
      }
      // El cliente enfadado sale encogido.
      v.figura.cabeza.rotation.x = c.enfadado ? -0.35 : 0;
    }
    for (const [id, v] of this.vistas) {
      if (!vivos.has(id)) {
        this.grupo.remove(v.figura.raiz);
        this.vistas.delete(id);
      }
    }
  }

  posicionCabeza(id: number, destino: THREE.Vector3): THREE.Vector3 | null {
    const v = this.vistas.get(id);
    if (!v) return null;
    return destino.copy(v.figura.raiz.position).setY(1.75);
  }
}
