import * as THREE from 'three';
import type { Restaurant } from '../sim/Restaurant';
import type { Estacion, Layout, Mesa, Objeto } from '../sim/types';
import { crearMallaObjeto, firmaObjeto } from './ItemMesh';
import { PALETA, geo, malla, mat } from './materials';

/** Caja de colisión en el plano XZ. */
export type Obstaculo = { minX: number; maxX: number; minZ: number; maxZ: number };

/** Un hueco donde se dibuja un objeto; solo reconstruye la malla cuando cambia. */
class Hueco {
  readonly ancla = new THREE.Group();
  private firma = '';
  private malla: THREE.Group | null = null;

  set(objeto: Objeto | null): void {
    const firma = firmaObjeto(objeto);
    if (firma === this.firma) return;
    this.firma = firma;
    if (this.malla) this.ancla.remove(this.malla);
    this.malla = objeto ? crearMallaObjeto(objeto) : null;
    if (this.malla) this.ancla.add(this.malla);
  }
}

type VistaEstacion = {
  estacion: Estacion;
  grupo: THREE.Group;
  hueco: Hueco;
  /** Pila visual (platos limpios o sucios). */
  pila?: THREE.Group;
  fuego?: THREE.Group;
  luzFuego?: THREE.PointLight;
  extintor?: THREE.Group;
  /** Altura de la superficie donde se apoyan los objetos. */
  alturaTope: number;
};

type VistaMesa = { mesa: Mesa; grupo: THREE.Group; hueco: Hueco };

type Pared = { malla: THREE.Mesh; material: THREE.MeshStandardMaterial; normal: THREE.Vector3 };

export class KitchenView {
  readonly grupo = new THREE.Group();
  readonly obstaculos: Obstaculo[] = [];
  private readonly estaciones = new Map<string, VistaEstacion>();
  private readonly mesas = new Map<string, VistaMesa>();
  private readonly paredes: Pared[] = [];
  private readonly resaltado: THREE.LineSegments;
  private readonly texturas: THREE.Texture[] = [];

  constructor(private readonly layout: Layout, sim: Restaurant) {
    this.crearSuelo();
    this.crearParedes();
    for (const e of sim.estaciones) this.crearEstacion(e);
    for (const m of sim.mesas) this.crearMesa(m);

    this.resaltado = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 1.04, 1.04)),
      new THREE.LineBasicMaterial({ color: '#ffd54a', transparent: true, opacity: 0.95 }),
    );
    this.resaltado.visible = false;
    this.grupo.add(this.resaltado);
  }

  /** Posición del ancla (mundo) de una estación o mesa, para la interfaz flotante. */
  anclaDe(id: string, destino: THREE.Vector3): THREE.Vector3 | null {
    const e = this.estaciones.get(id);
    if (e) return destino.set(e.estacion.x, e.alturaTope + 0.55, e.estacion.z);
    const m = this.mesas.get(id);
    if (m) return destino.set(m.mesa.x, 1.25, m.mesa.z);
    return null;
  }

  update(sim: Restaurant, objetivoId: string | null, tiempo: number, camara: THREE.Camera): void {
    for (const v of this.estaciones.values()) {
      const e = v.estacion;
      v.hueco.set(e.objeto);
      if (v.pila) this.actualizarPila(v.pila, e.pila, e.tipo === 'fregadero');
      if (v.extintor) v.extintor.visible = e.tieneExtintor;
      if (v.fuego && v.luzFuego) {
        v.fuego.visible = e.enLlamas;
        v.luzFuego.intensity = e.enLlamas ? 6 + Math.sin(tiempo * 23) * 1.5 : 0;
        if (e.enLlamas) {
          v.fuego.children.forEach((llama, i) => {
            const s = 0.85 + Math.sin(tiempo * (11 + i * 3) + i) * 0.2;
            llama.scale.set(s, 0.8 + Math.abs(Math.sin(tiempo * (9 + i * 2))) * 0.6, s);
          });
        }
      }
    }
    for (const v of this.mesas.values()) v.hueco.set(v.mesa.objeto);

    // Resaltar lo que el jugador tiene delante.
    const objetivo = objetivoId ? this.estaciones.get(objetivoId) ?? this.mesas.get(objetivoId) : undefined;
    if (objetivo) {
      const p = 'estacion' in objetivo ? objetivo.estacion : objetivo.mesa;
      const alto = 'estacion' in objetivo ? objetivo.alturaTope : 0.8;
      this.resaltado.visible = true;
      this.resaltado.position.set(p.x, alto / 2, p.z);
      this.resaltado.scale.set(1, alto + 0.05, 'estacion' in objetivo ? 1 : 1.9);
      (this.resaltado.material as THREE.LineBasicMaterial).opacity = 0.65 + Math.sin(tiempo * 8) * 0.3;
    } else {
      this.resaltado.visible = false;
    }

    this.actualizarParedes(camara);
    void sim;
  }

  dispose(): void {
    this.resaltado.geometry.dispose();
    (this.resaltado.material as THREE.Material).dispose();
    for (const p of this.paredes) p.material.dispose();
    for (const t of this.texturas) t.dispose();
  }

  // ---------------------------------------------------------------------------

  private crearSuelo(): void {
    const s = this.layout.sala;
    const exterior = malla(
      geo('exterior', () => new THREE.PlaneGeometry(60, 60)),
      mat('#6f8f5a', { rugosidad: 1 }),
      0,
      -0.02,
      0,
      false,
    );
    exterior.rotation.x = -Math.PI / 2;
    this.grupo.add(exterior);

    // Acera delante de la puerta.
    const acera = malla(geo('acera', () => new THREE.BoxGeometry(18, 0.04, 3)), mat('#b4b0a8', { rugosidad: 0.95 }), 0, 0, s.maxZ + 1.7, false);
    this.grupo.add(acera);

    const zCorte = -0.5; // la cocina termina en la isla del pase
    const cocina = this.losetas(PALETA.sueloCocina, PALETA.sueloCocinaOscuro, 2);
    cocina.repeat.set((s.maxX - s.minX) / 2, (zCorte - s.minZ) / 2);
    const sueloCocina = malla(
      new THREE.PlaneGeometry(s.maxX - s.minX, zCorte - s.minZ),
      new THREE.MeshStandardMaterial({ map: cocina, roughness: 0.55 }),
      (s.minX + s.maxX) / 2,
      0.001,
      (s.minZ + zCorte) / 2,
      false,
    );
    sueloCocina.rotation.x = -Math.PI / 2;
    this.grupo.add(sueloCocina);

    const comedor = this.tablones();
    comedor.repeat.set((s.maxX - s.minX) / 2, (s.maxZ - zCorte) / 2);
    const sueloComedor = malla(
      new THREE.PlaneGeometry(s.maxX - s.minX, s.maxZ - zCorte),
      new THREE.MeshStandardMaterial({ map: comedor, roughness: 0.8 }),
      (s.minX + s.maxX) / 2,
      0.001,
      (zCorte + s.maxZ) / 2,
      false,
    );
    sueloComedor.rotation.x = -Math.PI / 2;
    this.grupo.add(sueloComedor);

    // Alfombra de entrada.
    const felpudo = malla(new THREE.BoxGeometry(1.4, 0.02, 0.8), mat('#9e3b2f'), (s.puertaMinX + s.puertaMaxX) / 2, 0.01, s.maxZ - 0.5, false);
    this.grupo.add(felpudo);
  }

  private crearParedes(): void {
    const s = this.layout.sala;
    const alto = 2.4;
    const grosor = 0.2;
    const anchoX = s.maxX - s.minX + grosor * 2;
    const fondoZ = s.maxZ - s.minZ;

    const pared = (ancho: number, profundo: number, x: number, z: number, normal: THREE.Vector3) => {
      const material = new THREE.MeshStandardMaterial({ color: PALETA.pared, roughness: 0.9, transparent: true, opacity: 1 });
      const m = malla(new THREE.BoxGeometry(ancho, alto, profundo), material, x, alto / 2, z);
      this.grupo.add(m);
      this.paredes.push({ malla: m, material, normal });
      // Zócalo de madera.
      const zocalo = malla(new THREE.BoxGeometry(ancho + 0.02, 0.18, profundo + 0.02), mat(PALETA.zocalo), 0, -alto / 2 + 0.09, 0, false);
      m.add(zocalo);
      this.obstaculos.push({ minX: x - ancho / 2, maxX: x + ancho / 2, minZ: z - profundo / 2, maxZ: z + profundo / 2 });
    };

    pared(anchoX, grosor, 0, s.minZ - grosor / 2, new THREE.Vector3(0, 0, -1));
    pared(grosor, fondoZ, s.minX - grosor / 2, (s.minZ + s.maxZ) / 2, new THREE.Vector3(-1, 0, 0));
    pared(grosor, fondoZ, s.maxX + grosor / 2, (s.minZ + s.maxZ) / 2, new THREE.Vector3(1, 0, 0));
    // Fachada con hueco de puerta.
    const izq = s.puertaMinX - (s.minX - grosor);
    pared(izq, grosor, s.minX - grosor + izq / 2, s.maxZ + grosor / 2, new THREE.Vector3(0, 0, 1));
    const der = s.maxX + grosor - s.puertaMaxX;
    pared(der, grosor, s.puertaMaxX + der / 2, s.maxZ + grosor / 2, new THREE.Vector3(0, 0, 1));

  }

  /** Atenúa las paredes que quedan entre la cámara y el local. */
  private actualizarParedes(camara: THREE.Camera): void {
    const dir = new THREE.Vector3(camara.position.x, 0, camara.position.z).normalize();
    for (const p of this.paredes) {
      const tapa = p.normal.dot(dir) > 0.35;
      const objetivo = tapa ? 0.12 : 1;
      p.material.opacity += (objetivo - p.material.opacity) * 0.2;
      p.material.depthWrite = p.material.opacity > 0.9;
      p.malla.castShadow = !tapa;
    }
  }

  private crearEstacion(e: Estacion): void {
    const grupo = new THREE.Group();
    grupo.position.set(e.x, 0, e.z);
    this.grupo.add(grupo);
    const hueco = new Hueco();
    const v: VistaEstacion = { estacion: e, grupo, hueco, alturaTope: 0.92 };

    const mueble = (colorTope: string = PALETA.encimeraTop, metal = 0) => {
      grupo.add(malla(geo('mueble', () => new THREE.BoxGeometry(0.96, 0.86, 0.96)), mat(PALETA.encimera), 0, 0.43, 0));
      grupo.add(malla(geo('tope', () => new THREE.BoxGeometry(1.0, 0.06, 1.0)), mat(colorTope, { rugosidad: metal ? 0.35 : 0.6, metal }), 0, 0.89, 0));
      // Tirador y frente de puerta para dar lectura de mueble.
      grupo.add(malla(geo('tirador', () => new THREE.BoxGeometry(0.3, 0.04, 0.03)), mat(PALETA.aceroOscuro), 0, 0.7, 0.49, false));
    };
    let caja = { hx: 0.5, hz: 0.5 };

    switch (e.tipo) {
      case 'encimera':
        mueble();
        break;
      case 'pase':
        mueble(PALETA.acero, 0.6);
        // Lámpara de calor sobre el pase.
        grupo.add(malla(geo('lampara-pase', () => new THREE.CylinderGeometry(0.06, 0.14, 0.12, 8)), mat(PALETA.aceroOscuro, { metal: 0.6 }), 0, 1.55, 0, false));
        grupo.add(malla(geo('bombilla-pase', () => new THREE.SphereGeometry(0.07, 8, 6)), mat('#ffb347', { emisivo: '#ff8a1f' }), 0, 1.48, 0, false));
        grupo.add(malla(geo('cable-pase', () => new THREE.CylinderGeometry(0.012, 0.012, 0.9, 4)), mat('#222222'), 0, 2.05, 0, false));
        break;
      case 'tabla': {
        mueble();
        const tabla = malla(geo('tabla', () => new THREE.BoxGeometry(0.72, 0.04, 0.52)), mat(PALETA.maderaClara), 0, 0.94, 0);
        grupo.add(tabla);
        const cuchillo = malla(geo('cuchillo', () => new THREE.BoxGeometry(0.04, 0.015, 0.3)), mat(PALETA.acero, { metal: 0.8, rugosidad: 0.3 }), 0.31, 0.97, 0.05, false);
        grupo.add(cuchillo);
        v.alturaTope = 0.96;
        break;
      }
      case 'plancha': {
        grupo.add(malla(geo('mueble-plancha', () => new THREE.BoxGeometry(0.96, 0.86, 0.96)), mat(PALETA.aceroOscuro, { metal: 0.5, rugosidad: 0.4 }), 0, 0.43, 0));
        grupo.add(malla(geo('placa', () => new THREE.BoxGeometry(0.92, 0.07, 0.92)), mat('#25282b', { metal: 0.6, rugosidad: 0.35 }), 0, 0.9, 0));
        for (let i = -3; i <= 3; i += 1) {
          grupo.add(malla(geo('rejilla', () => new THREE.BoxGeometry(0.8, 0.012, 0.03)), mat('#4a4f55', { metal: 0.7 }), 0, 0.94, i * 0.11, false));
        }
        for (const dx of [-0.3, -0.1, 0.1, 0.3]) {
          grupo.add(malla(geo('mando', () => new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8)), mat('#c9c9c9'), dx, 0.72, 0.49, false).rotateX(Math.PI / 2));
        }
        v.alturaTope = 0.94;
        const fuego = new THREE.Group();
        const llamas: [number, number, string][] = [
          [-0.18, 0.05, '#ff6a1a'],
          [0.15, -0.1, '#ffb21a'],
          [0.02, 0.18, '#ff3d12'],
          [0, -0.02, '#ffe066'],
        ];
        for (const [x, z, c] of llamas) {
          const llama = malla(geo('llama', () => new THREE.ConeGeometry(0.22, 0.85, 6)), mat(c, { emisivo: c }), x, 0, z, false);
          fuego.add(llama);
        }
        fuego.position.y = 1.35;
        fuego.visible = false;
        grupo.add(fuego);
        const luz = new THREE.PointLight('#ff7a2a', 0, 5, 2);
        luz.position.set(0, 1.6, 0.3);
        grupo.add(luz);
        v.fuego = fuego;
        v.luzFuego = luz;
        break;
      }
      case 'dispensador': {
        if (e.ingrediente === 'pan') {
          // Despensa: estantería de madera con panes.
          grupo.add(malla(geo('despensa', () => new THREE.BoxGeometry(0.96, 1.7, 0.7)), mat(PALETA.madera), 0, 0.85, -0.12));
          for (const y of [0.45, 0.95, 1.45]) {
            grupo.add(malla(geo('balda', () => new THREE.BoxGeometry(0.9, 0.04, 0.3)), mat(PALETA.maderaClara), 0, y, 0.25, false));
            for (const x of [-0.25, 0.05, 0.3]) {
              const pan = crearMallaObjeto({ clase: 'ingrediente', tipo: 'pan', estado: 'crudo', corte: 0, coccion: 0 });
              pan.position.set(x, y + 0.02, 0.27);
              pan.scale.setScalar(0.75);
              grupo.add(pan);
            }
          }
        } else {
          // Nevera con el ingrediente expuesto encima para leerla de lejos.
          grupo.add(malla(geo('nevera', () => new THREE.BoxGeometry(0.94, 1.8, 0.9)), mat(PALETA.nevera, { rugosidad: 0.3 }), 0, 0.9, -0.03));
          grupo.add(malla(geo('nevera-linea', () => new THREE.BoxGeometry(0.94, 0.03, 0.02)), mat('#aab7bd'), 0, 1.15, 0.43, false));
          grupo.add(malla(geo('nevera-tirador', () => new THREE.BoxGeometry(0.05, 0.5, 0.05)), mat(PALETA.aceroOscuro), 0.36, 0.8, 0.45, false));
          grupo.add(malla(geo('nevera-tirador', () => new THREE.BoxGeometry(0.05, 0.5, 0.05)), mat(PALETA.aceroOscuro), 0.36, 1.45, 0.45, false));
          const muestra = crearMallaObjeto({ clase: 'ingrediente', tipo: e.ingrediente!, estado: 'crudo', corte: 0, coccion: 0 });
          muestra.scale.setScalar(1.6);
          muestra.position.set(0, 1.8, 0.05);
          grupo.add(muestra);
          const placa = malla(geo('placa-nevera', () => new THREE.BoxGeometry(0.5, 0.3, 0.02)), mat('#ffffff'), 0, 1.45, 0.43, false);
          grupo.add(placa);
          const icono = crearMallaObjeto({ clase: 'ingrediente', tipo: e.ingrediente!, estado: 'crudo', corte: 0, coccion: 0 });
          icono.scale.setScalar(0.7);
          icono.rotation.x = Math.PI / 2;
          icono.position.set(0, 1.36, 0.45);
          grupo.add(icono);
        }
        v.alturaTope = 1.0;
        break;
      }
      case 'fregadero': {
        mueble(PALETA.acero, 0.7);
        grupo.add(malla(geo('pila-agua', () => new THREE.BoxGeometry(0.62, 0.02, 0.52)), mat('#5a8fa8', { rugosidad: 0.15, metal: 0.2 }), 0, 0.905, 0, false));
        const grifo = malla(geo('grifo', () => new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6)), mat(PALETA.acero, { metal: 0.9, rugosidad: 0.2 }), 0, 1.1, -0.38);
        grupo.add(grifo);
        const caño = malla(geo('caño', () => new THREE.BoxGeometry(0.04, 0.04, 0.22)), mat(PALETA.acero, { metal: 0.9, rugosidad: 0.2 }), 0, 1.3, -0.28);
        grupo.add(caño);
        v.pila = new THREE.Group();
        v.pila.position.y = 0.92;
        grupo.add(v.pila);
        break;
      }
      case 'platos': {
        mueble();
        v.pila = new THREE.Group();
        v.pila.position.y = 0.92;
        grupo.add(v.pila);
        break;
      }
      case 'basura': {
        grupo.add(malla(geo('cubo', () => new THREE.CylinderGeometry(0.3, 0.26, 0.8, 10)), mat(PALETA.basura), 0, 0.4, 0));
        grupo.add(malla(geo('tapa-cubo', () => new THREE.CylinderGeometry(0.32, 0.32, 0.06, 10)), mat('#3a453e'), 0, 0.83, 0));
        grupo.add(malla(geo('pedal', () => new THREE.BoxGeometry(0.16, 0.04, 0.12)), mat(PALETA.aceroOscuro), 0, 0.04, 0.3, false));
        v.alturaTope = 0.86;
        caja = { hx: 0.33, hz: 0.33 };
        break;
      }
      case 'extintor': {
        grupo.add(malla(geo('soporte-ext', () => new THREE.BoxGeometry(0.1, 1.3, 0.5)), mat('#9f2a20'), -0.2, 0.65, 0));
        grupo.add(malla(geo('cartel-ext', () => new THREE.BoxGeometry(0.03, 0.3, 0.3)), mat('#ffffff'), -0.14, 1.5, 0, false));
        const ext = crearMallaObjeto({ clase: 'extintor' });
        ext.position.set(-0.02, 0.5, 0);
        ext.scale.setScalar(1.3);
        grupo.add(ext);
        v.extintor = ext;
        v.alturaTope = 1.0;
        caja = { hx: 0.25, hz: 0.3 };
        break;
      }
    }

    hueco.ancla.position.y = v.alturaTope;
    grupo.add(hueco.ancla);
    this.estaciones.set(e.id, v);
    this.obstaculos.push({ minX: e.x - caja.hx, maxX: e.x + caja.hx, minZ: e.z - caja.hz, maxZ: e.z + caja.hz });
  }

  private actualizarPila(pila: THREE.Group, cantidad: number, sucios: boolean): void {
    const visibles = Math.min(cantidad, 6);
    if (pila.children.length === visibles && pila.userData.sucios === sucios) return;
    pila.clear();
    pila.userData.sucios = sucios;
    for (let i = 0; i < visibles; i += 1) {
      const plato = crearMallaObjeto({ clase: 'plato', sucio: sucios, contenido: [] });
      plato.position.set(sucios ? (i % 2) * 0.08 - 0.04 : 0, i * 0.055, sucios ? (i % 2) * 0.05 : 0);
      plato.rotation.z = sucios ? (i % 2 ? 0.08 : -0.06) : 0;
      pila.add(plato);
    }
  }

  private crearMesa(m: Mesa): void {
    const grupo = new THREE.Group();
    grupo.position.set(m.x, 0, m.z);
    this.grupo.add(grupo);

    grupo.add(malla(geo('mesa-tope', () => new THREE.BoxGeometry(1.0, 0.06, 0.8)), mat(PALETA.mesa), 0, 0.74, 0));
    grupo.add(malla(geo('mantel', () => new THREE.BoxGeometry(0.7, 0.01, 0.82)), mat(PALETA.mantel), 0, 0.775, 0, false));
    for (const [x, z] of [[-0.42, -0.32], [0.42, -0.32], [-0.42, 0.32], [0.42, 0.32]]) {
      grupo.add(malla(geo('pata', () => new THREE.BoxGeometry(0.06, 0.72, 0.06)), mat(PALETA.silla), x, 0.36, z));
    }
    for (const lado of [-1, 1]) {
      const silla = new THREE.Group();
      silla.position.set(0, 0, lado * 0.75);
      silla.add(malla(geo('silla-asiento', () => new THREE.BoxGeometry(0.44, 0.05, 0.42)), mat(PALETA.silla), 0, 0.46, 0));
      silla.add(malla(geo('silla-respaldo', () => new THREE.BoxGeometry(0.44, 0.5, 0.05)), mat(PALETA.silla), 0, 0.72, lado * 0.2));
      for (const [x, z] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) {
        silla.add(malla(geo('silla-pata', () => new THREE.BoxGeometry(0.04, 0.45, 0.04)), mat(PALETA.silla), x, 0.225, z, false));
      }
      grupo.add(silla);
    }
    // Florero para dar vida a la mesa.
    grupo.add(malla(geo('florero', () => new THREE.CylinderGeometry(0.04, 0.05, 0.14, 8)), mat('#5f8fb0', { rugosidad: 0.3 }), -0.32, 0.85, -0.22, false));
    grupo.add(malla(geo('flor', () => new THREE.IcosahedronGeometry(0.06, 0)), mat('#e85d75'), -0.32, 0.96, -0.22, false));

    const hueco = new Hueco();
    hueco.ancla.position.set(0.05, 0.78, 0.18);
    grupo.add(hueco.ancla);
    this.mesas.set(m.id, { mesa: m, grupo, hueco });
    this.obstaculos.push({ minX: m.x - 0.5, maxX: m.x + 0.5, minZ: m.z - 0.4, maxZ: m.z + 0.4 });
  }

  private losetas(a: string, b: string, n: number): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const lado = 128 / n;
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        ctx.fillStyle = (i + j) % 2 ? a : b;
        ctx.fillRect(i * lado, j * lado, lado, lado);
      }
    }
    ctx.strokeStyle = 'rgba(80,90,95,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= n; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * lado, 0);
      ctx.lineTo(i * lado, 128);
      ctx.moveTo(0, i * lado);
      ctx.lineTo(128, i * lado);
      ctx.stroke();
    }
    return this.textura(c);
  }

  private tablones(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const tonos = [PALETA.suelo, PALETA.sueloOscuro, '#d2bd98', '#dccbab'];
    for (let i = 0; i < 4; i += 1) {
      ctx.fillStyle = tonos[i];
      ctx.fillRect(0, i * 32, 128, 32);
      ctx.fillStyle = 'rgba(90,60,30,0.25)';
      ctx.fillRect(0, i * 32 + 30, 128, 2);
      ctx.fillRect(((i * 53) % 128), i * 32, 2, 32);
    }
    return this.textura(c);
  }

  private textura(c: HTMLCanvasElement): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    this.texturas.push(t);
    return t;
  }
}
