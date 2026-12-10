import * as THREE from 'three';
import type { Cliente, Objeto } from '../sim/types';
import { crearMallaObjeto, firmaObjeto } from './ItemMesh';
import { PALETA, geo, malla, mat } from './materials';

/** Figura humanoide low-poly con articulaciones simples para andar y trabajar. */
export class Figura {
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

export type RopaChef = { camisa: string; delantal: string; gorro: boolean; pañuelo: string };

const ROPA_CHEF: RopaChef = { camisa: PALETA.chef, delantal: PALETA.chefDelantal, gorro: true, pañuelo: '#d23a2c' };

export class ChefView {
  readonly figura: Figura;
  private readonly ancla = new THREE.Group();
  private firma = '';
  private fase = 0;
  private squash = 0;

  constructor(ropa: RopaChef = ROPA_CHEF) {
    const f = (this.figura = new Figura(ropa.camisa, PALETA.pantalon, ropa.camisa));
    // Delantal y gorro de chef.
    f.cuerpo.add(malla(geo('delantal', () => new THREE.BoxGeometry(0.4, 0.5, 0.02)), mat(ropa.delantal), 0, 0.62, -0.15, false));
    if (ropa.gorro) {
      f.cabeza.add(malla(geo('gorro-base', () => new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10)), mat(PALETA.chef), 0, 0.37, 0));
      f.cabeza.add(malla(geo('gorro-copa', () => new THREE.SphereGeometry(0.21, 10, 8)), mat(PALETA.chef), 0, 0.52, 0));
    } else {
      f.cabeza.add(malla(geo('pelo', () => new THREE.BoxGeometry(0.34, 0.1, 0.32)), mat('#2b1e16'), 0, 0.33, 0.01));
    }
    f.cabeza.add(malla(geo('pañuelo', () => new THREE.BoxGeometry(0.3, 0.06, 0.04)), mat(ropa.pañuelo), 0, -0.02, -0.14, false));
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

/** Ropa por puesto: el camarero de chaleco, el ayudante de cocinero y el friegaplatos con delantal de goma. */
const ROPA_ROL: Record<string, (color: string) => RopaChef> = {
  camarero: (c) => ({ camisa: '#f4f1ea', delantal: '#1f2328', gorro: false, pañuelo: c }),
  cocinero: (c) => ({ camisa: '#ffffff', delantal: '#f4f1ea', gorro: true, pañuelo: c }),
  ayudante: (c) => ({ camisa: '#f4f1ea', delantal: c, gorro: true, pañuelo: '#3d6b4f' }),
  friegaplatos: (c) => ({ camisa: '#9fb7c9', delantal: '#2f6fa8', gorro: false, pañuelo: c }),
  /** Bartender: camisa negra y pajarita de color. */
  bartender: (c) => ({ camisa: '#2a2a33', delantal: '#5b2a4a', gorro: false, pañuelo: c }),
  /** Otro socio en una partida en equipo: chef como tú, con su color en el delantal. */
  socio: (c) => ({ camisa: '#ffffff', delantal: c, gorro: true, pañuelo: c }),
};

type BotVisible = {
  empleado: { id: string; rol: string; color: number };
  x: number;
  z: number;
  rumbo: number;
  mano: Objeto | null;
  andando: boolean;
  trabajando: boolean;
};

/** Empleados bot: misma figura que el chef con la ropa de su puesto. */
export class StaffView {
  readonly grupo = new THREE.Group();
  private readonly vistas = new Map<string, ChefView>();

  update(bots: BotVisible[], dt: number, tiempo: number, velocidadAndar: number): void {
    const vivos = new Set<string>();
    for (const b of bots) {
      vivos.add(b.empleado.id);
      let v = this.vistas.get(b.empleado.id);
      if (!v) {
        v = new ChefView(ROPA_ROL[b.empleado.rol](hex(b.empleado.color)));
        this.vistas.set(b.empleado.id, v);
        this.grupo.add(v.raiz);
      }
      v.raiz.position.set(b.x, 0, b.z);
      v.raiz.rotation.y = b.rumbo + Math.PI;
      v.update(dt, b.andando ? velocidadAndar : 0, b.mano, b.trabajando, tiempo);
    }
    for (const [id, v] of this.vistas) {
      if (!vivos.has(id)) {
        this.grupo.remove(v.raiz);
        this.vistas.delete(id);
      }
    }
  }

  posicionCabeza(id: string, destino: THREE.Vector3): THREE.Vector3 | null {
    const v = this.vistas.get(id);
    return v ? destino.copy(v.raiz.position).setY(2.05) : null;
  }
}

type VistaCliente = { figura: Figura; pareja: Figura | null; fase: number; previo: THREE.Vector2 };

const PELOS = ['#2b1e16', '#8a5a2b', '#d9b36c', '#4a4a4a'];

function hex(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`;
}

export class CustomersView {
  readonly grupo = new THREE.Group();
  private readonly vistas = new Map<number, VistaCliente>();

  private crearFigura(camisa: string, pelo: string, tipo: string): Figura {
    const figura = new Figura(camisa, '#3b4a63', camisa);
    figura.cabeza.add(malla(geo('pelo', () => new THREE.BoxGeometry(0.34, 0.1, 0.32)), mat(pelo), 0, 0.33, 0.01));
    if (tipo === 'gourmet') {
      // Sombrero de copa: el gourmet se reconoce de lejos.
      figura.cabeza.add(malla(geo('ala-sombrero', () => new THREE.CylinderGeometry(0.26, 0.26, 0.03, 12)), mat('#1d1d22'), 0, 0.39, 0));
      figura.cabeza.add(malla(geo('copa-sombrero', () => new THREE.CylinderGeometry(0.16, 0.17, 0.26, 12)), mat('#1d1d22'), 0, 0.53, 0));
      figura.cabeza.add(malla(geo('cinta-sombrero', () => new THREE.CylinderGeometry(0.172, 0.172, 0.05, 12)), mat('#b8323a'), 0, 0.44, 0, false));
    } else if (tipo === 'prisa') {
      // Corbata y maletín del oficinista.
      figura.cuerpo.add(malla(geo('corbata', () => new THREE.BoxGeometry(0.07, 0.3, 0.02)), mat('#c23b3b'), 0, 0.8, -0.15, false));
      figura.brazoI.add(malla(geo('maletin', () => new THREE.BoxGeometry(0.08, 0.24, 0.32)), mat('#4b3424'), 0, -0.5, 0));
    }
    return figura;
  }

  update(clientes: Cliente[], dt: number): void {
    const vivos = new Set<number>();
    for (const c of clientes) {
      vivos.add(c.id);
      let v = this.vistas.get(c.id);
      if (!v) {
        const figura = this.crearFigura(hex(c.colorCamisa), PELOS[c.id % PELOS.length], c.tipo.id);
        figura.raiz.position.set(c.x, 0, c.z);
        this.grupo.add(figura.raiz);
        let pareja: Figura | null = null;
        if (c.tipo.comensales > 1) {
          pareja = this.crearFigura(hex(c.colorPareja), PELOS[(c.id + 2) % PELOS.length], 'pareja');
          pareja.raiz.position.set(c.x + 0.45, 0, c.z + 0.35);
          this.grupo.add(pareja.raiz);
        }
        v = { figura, pareja, fase: c.id, previo: new THREE.Vector2(c.x, c.z) };
        this.vistas.set(c.id, v);
      }

      const dx = c.x - v.previo.x;
      const dz = c.z - v.previo.y;
      v.previo.set(c.x, c.z);
      const andando = Math.hypot(dx, dz) > 0.0005;
      const sentado = c.fase === 'pidiendo' || c.fase === 'esperandoComida' || c.fase === 'comiendo' || c.fase === 'esperandoCuenta';
      if (andando) v.fase += dt * 9;
      if (c.fase === 'comiendo') v.fase += dt * 7;

      const rumbo = Math.atan2(-dx, -dz);
      this.posar(v.figura, c, c.x, c.z, andando, sentado, rumbo, 0, v.fase);
      if (v.pareja) {
        if (sentado) {
          // Enfrente, en la silla norte, mirando al compañero.
          this.posar(v.pareja, c, c.x, c.z - 1.5, false, true, 0, Math.PI, v.fase + 1.3);
        } else {
          // Camina a su lado, un poco por detrás.
          const lado = new THREE.Vector2(-Math.cos(v.figura.raiz.rotation.y), Math.sin(v.figura.raiz.rotation.y)).multiplyScalar(0.45);
          const atras = new THREE.Vector2(Math.sin(v.figura.raiz.rotation.y), Math.cos(v.figura.raiz.rotation.y)).multiplyScalar(0.3);
          const destinoX = c.x + lado.x + atras.x;
          const destinoZ = c.z + lado.y + atras.y;
          const p = v.pareja.raiz.position;
          const k = Math.min(1, dt * 8);
          this.posar(v.pareja, c, p.x + (destinoX - p.x) * k, p.z + (destinoZ - p.z) * k, andando, false, rumbo, 0, v.fase + 0.8);
        }
      }
    }
    for (const [id, v] of this.vistas) {
      if (!vivos.has(id)) {
        this.grupo.remove(v.figura.raiz);
        if (v.pareja) this.grupo.remove(v.pareja.raiz);
        this.vistas.delete(id);
      }
    }
  }

  private posar(f: Figura, c: Cliente, x: number, z: number, andando: boolean, sentado: boolean, rumbo: number, giroSentado: number, fase: number): void {
    const r = f.raiz;
    r.position.x = x;
    r.position.z = z;
    f.cuerpo.position.y = 0;
    if (andando) {
      r.rotation.y = rumbo;
      f.andar(fase, 1);
    } else if (sentado) {
      r.rotation.y = giroSentado; // 0: mirando a la cocina (-z)
      f.andar(0, 0);
      f.piernaI.rotation.x = f.piernaD.rotation.x = Math.PI / 2;
      f.cuerpo.position.y = -0.02;
      if (c.fase === 'comiendo') {
        f.brazoD.rotation.x = 1.1 + Math.sin(fase) * 0.4;
      } else if ((c.fase === 'pidiendo' || c.fase === 'esperandoCuenta') && giroSentado === 0) {
        f.brazoD.rotation.x = 2.7; // levanta la mano para llamar
      }
    } else {
      f.andar(0, 0);
      r.rotation.y = Math.PI; // en la cola, mirando hacia dentro
    }
    // El cliente enfadado sale encogido.
    f.cabeza.rotation.x = c.enfadado ? -0.35 : 0;
  }

  posicionCabeza(id: number, destino: THREE.Vector3): THREE.Vector3 | null {
    const v = this.vistas.get(id);
    if (!v) return null;
    return destino.copy(v.figura.raiz.position).setY(1.75);
  }
}

const CAMISAS_CALLE = ['#c94f4f', '#4f7fc9', '#e0a83a', '#5fa36b', '#8c5fb3', '#e07fa6', '#3f8f8f', '#d9d2c3', '#6b6f78'];
const PANTALONES_CALLE = ['#3b4a63', '#4a3b2f', '#2f3337', '#6b5a45', '#55606e'];

/** Un vecino que pasea por la ciudad (solo decorado): ropa y pelo según la semilla. */
export function crearPeaton(semilla: number): Figura {
  const camisa = CAMISAS_CALLE[semilla % CAMISAS_CALLE.length];
  const f = new Figura(camisa, PANTALONES_CALLE[(semilla >> 2) % PANTALONES_CALLE.length], camisa);
  f.cabeza.add(malla(geo('pelo', () => new THREE.BoxGeometry(0.34, 0.1, 0.32)), mat(PELOS[(semilla >> 1) % PELOS.length]), 0, 0.33, 0.01));
  if (semilla % 5 === 0) f.brazoI.add(malla(geo('bolsa', () => new THREE.BoxGeometry(0.1, 0.26, 0.22)), mat('#e9dcc0'), 0, -0.55, 0));
  if (semilla % 7 === 3) {
    f.cabeza.add(malla(geo('gorra', () => new THREE.BoxGeometry(0.35, 0.08, 0.34)), mat(PANTALONES_CALLE[semilla % PANTALONES_CALLE.length]), 0, 0.36, 0));
    f.cabeza.add(malla(geo('visera', () => new THREE.BoxGeometry(0.3, 0.03, 0.16)), mat(PANTALONES_CALLE[semilla % PANTALONES_CALLE.length]), 0, 0.33, -0.22));
  }
  return f;
}
