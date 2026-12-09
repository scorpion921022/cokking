import * as THREE from 'three';
import type { Colocacion } from '../sim/Colocacion';
import type { Restaurant } from '../sim/Restaurant';
import type { Estacion, Layout, Mesa, Objeto } from '../sim/types';
import { crearMallaBebida, crearMallaObjeto, firmaObjeto, muestraIngrediente } from './ItemMesh';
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
  /** Aceite o agua hirviendo (freidora y olla). */
  burbujas?: THREE.Group;
  /** Altura de la superficie donde se apoyan los objetos. */
  alturaTope: number;
};

type VistaMesa = { mesa: Mesa; grupo: THREE.Group; huecos: Hueco[]; vasos: THREE.Group; firmaVasos: string };

/** Lo que la partida ha comprado y cambia el aspecto del local. */
export type AspectoLocal = { ampliado: boolean; decoracion: string[]; mobiliario: number; colocacion?: Colocacion };

type Pared = { malla: THREE.Mesh; material: THREE.MeshStandardMaterial; normal: THREE.Vector3 };

export class KitchenView {
  readonly grupo = new THREE.Group();
  readonly obstaculos: Obstaculo[] = [];
  private readonly estaciones = new Map<string, VistaEstacion>();
  private readonly mesas = new Map<string, VistaMesa>();
  private readonly paredes: Pared[] = [];
  /** Grupos de las piezas que se pueden mover en el modo edición (mesas y decoración). */
  private readonly piezasVista = new Map<string, THREE.Group>();
  /** Marca bajo la pieza que se arrastra (verde si cabe, roja si no). */
  readonly marca: THREE.Mesh;
  private readonly resaltado: THREE.LineSegments;
  private readonly texturas: THREE.Texture[] = [];

  private readonly minX: number;

  constructor(
    private readonly layout: Layout,
    sim: Restaurant,
    private readonly aspecto: AspectoLocal = { ampliado: false, decoracion: [], mobiliario: 0 },
  ) {
    this.minX = aspecto.ampliado ? layout.ampliacion.minX : layout.sala.minX;
    this.crearSuelo();
    this.crearParedes();
    for (const e of sim.estaciones) this.crearEstacion(e);
    for (const m of sim.mesas) this.crearMesa(m);
    this.crearDecoracion(sim);

    this.marca = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#5cc96b', transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.marca.position.y = 0.03;
    this.marca.visible = false;
    this.grupo.add(this.marca);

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
        if (v.burbujas) {
          v.burbujas.visible = !e.enLlamas && e.objeto !== null;
          v.burbujas.children.forEach((b, i) => {
            const f = (tiempo * 1.6 + i * 0.37) % 1;
            b.position.y = f * 0.08;
            b.scale.setScalar(0.4 + f * 0.8);
          });
        }
        if (e.enLlamas) {
          v.fuego.children.forEach((llama, i) => {
            const s = 0.85 + Math.sin(tiempo * (11 + i * 3) + i) * 0.2;
            llama.scale.set(s, 0.8 + Math.abs(Math.sin(tiempo * (9 + i * 2))) * 0.6, s);
          });
        }
      }
    }
    for (const v of this.mesas.values()) {
      v.huecos.forEach((h, i) => h.set(v.mesa.platos[i] ?? null));
      const firma = v.mesa.bebidas.join(',');
      if (firma !== v.firmaVasos) {
        v.firmaVasos = firma;
        v.vasos.clear();
        v.mesa.bebidas.forEach((tipo, i) => {
          const vaso = crearMallaBebida(tipo);
          vaso.position.set(0.36 - i * 0.16, 0, i % 2 ? -0.2 : 0.2);
          v.vasos.add(vaso);
        });
      }
    }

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

  /** Grupo 3D de una pieza movible, para arrastrarlo en el modo edición. */
  pieza(id: string): THREE.Group | undefined {
    return this.piezasVista.get(id);
  }

  dispose(): void {
    this.marca.geometry.dispose();
    (this.marca.material as THREE.Material).dispose();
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
    const acera = malla(geo('acera', () => new THREE.BoxGeometry(32, 0.04, 3)), mat('#b4b0a8', { rugosidad: 0.95 }), -3, 0, s.maxZ + 1.7, false);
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

    if (this.aspecto.ampliado) {
      // Sala nueva del local contiguo: todo comedor.
      const ancho = s.minX - this.minX;
      const nueva = this.tablones();
      nueva.repeat.set(ancho / 2, (s.maxZ - s.minZ) / 2);
      const sala = malla(
        new THREE.PlaneGeometry(ancho, s.maxZ - s.minZ),
        new THREE.MeshStandardMaterial({ map: nueva, roughness: 0.8 }),
        this.minX + ancho / 2,
        0.001,
        (s.minZ + s.maxZ) / 2,
        false,
      );
      sala.rotation.x = -Math.PI / 2;
      this.grupo.add(sala);
    }

    // Alfombra de entrada.
    const felpudo = malla(new THREE.BoxGeometry(1.4, 0.02, 0.8), mat('#9e3b2f'), (s.puertaMinX + s.puertaMaxX) / 2, 0.01, s.maxZ - 0.5, false);
    this.grupo.add(felpudo);
  }

  private crearParedes(): void {
    const s = this.layout.sala;
    const alto = 2.4;
    const grosor = 0.2;
    const minX = this.minX;
    const anchoX = s.maxX - minX + grosor * 2;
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

    pared(anchoX, grosor, (minX + s.maxX) / 2, s.minZ - grosor / 2, new THREE.Vector3(0, 0, -1));
    pared(grosor, fondoZ, minX - grosor / 2, (s.minZ + s.maxZ) / 2, new THREE.Vector3(-1, 0, 0));
    pared(grosor, fondoZ, s.maxX + grosor / 2, (s.minZ + s.maxZ) / 2, new THREE.Vector3(1, 0, 0));
    if (this.aspecto.ampliado) {
      // La pared vieja se abre hacia la sala nueva; solo queda el tramo de la cocina.
      const a = this.layout.ampliacion.aberturaMinZ;
      pared(grosor, a - s.minZ, s.minX - grosor / 2, (s.minZ + a) / 2, new THREE.Vector3(-1, 0, 0));
    }
    // Fachada con hueco de puerta.
    const izq = s.puertaMinX - (minX - grosor);
    pared(izq, grosor, minX - grosor + izq / 2, s.maxZ + grosor / 2, new THREE.Vector3(0, 0, 1));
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
        this.crearFuego(grupo, v);
        break;
      }
      case 'freidora': {
        grupo.add(malla(geo('mueble-plancha', () => new THREE.BoxGeometry(0.96, 0.86, 0.96)), mat(PALETA.aceroOscuro, { metal: 0.5, rugosidad: 0.4 }), 0, 0.43, 0));
        // Cubeta de acero con aceite dorado y cesta.
        grupo.add(malla(geo('cubeta', () => new THREE.BoxGeometry(0.96, 0.12, 0.96)), mat(PALETA.acero, { metal: 0.7, rugosidad: 0.3 }), 0, 0.92, 0));
        grupo.add(malla(geo('aceite', () => new THREE.BoxGeometry(0.74, 0.02, 0.74)), mat(PALETA.aceite, { rugosidad: 0.15, emisivo: '#7a4f0a' }), 0, 0.975, 0, false));
        const asa = malla(geo('asa-cesta', () => new THREE.BoxGeometry(0.05, 0.05, 0.42)), mat('#222222'), 0, 1.05, 0.5, false);
        asa.rotation.x = -0.5;
        grupo.add(asa);
        for (const dx of [-0.36, 0.36]) {
          grupo.add(malla(geo('canto-cesta', () => new THREE.BoxGeometry(0.03, 0.08, 0.74)), mat('#8d949b', { metal: 0.7 }), dx, 1.0, 0, false));
        }
        grupo.add(malla(geo('rotulo-freidora', () => new THREE.BoxGeometry(0.5, 0.12, 0.02)), mat('#f0b93a'), 0, 0.7, 0.49, false));
        v.alturaTope = 0.97;
        v.burbujas = this.crearBurbujas('#fff2b8', 0.985);
        grupo.add(v.burbujas);
        this.crearFuego(grupo, v);
        break;
      }
      case 'olla': {
        // Fogón con una olla grande de agua.
        grupo.add(malla(geo('mueble-plancha', () => new THREE.BoxGeometry(0.96, 0.86, 0.96)), mat(PALETA.aceroOscuro, { metal: 0.5, rugosidad: 0.4 }), 0, 0.43, 0));
        grupo.add(malla(geo('placa', () => new THREE.BoxGeometry(0.92, 0.07, 0.92)), mat('#25282b', { metal: 0.6, rugosidad: 0.35 }), 0, 0.9, 0));
        grupo.add(malla(geo('olla', () => new THREE.CylinderGeometry(0.36, 0.32, 0.36, 14, 1, true)), mat(PALETA.acero, { metal: 0.8, rugosidad: 0.25 }), 0, 1.11, 0));
        grupo.add(malla(geo('olla-fondo', () => new THREE.CylinderGeometry(0.32, 0.32, 0.02, 14)), mat(PALETA.aceroOscuro), 0, 0.94, 0, false));
        grupo.add(malla(geo('agua', () => new THREE.CylinderGeometry(0.34, 0.34, 0.02, 14)), mat(PALETA.agua, { rugosidad: 0.1 }), 0, 1.2, 0, false));
        for (const dx of [-0.42, 0.42]) {
          grupo.add(malla(geo('asa-olla', () => new THREE.BoxGeometry(0.1, 0.04, 0.14)), mat(PALETA.aceroOscuro), dx, 1.24, 0, false));
        }
        v.alturaTope = 1.15;
        v.burbujas = this.crearBurbujas('#e8f6fb', 1.21);
        grupo.add(v.burbujas);
        this.crearFuego(grupo, v);
        break;
      }
      case 'dispensador':
        this.crearDispensador(grupo, e);
        v.alturaTope = 1.0;
        break;
      case 'bebidas': {
        mueble();
        // Máquina de refrescos con grifos y vasos de muestra.
        grupo.add(malla(geo('maquina', () => new THREE.BoxGeometry(0.6, 0.5, 0.36)), mat('#c23b3b', { rugosidad: 0.35 }), 0, 1.17, -0.2));
        grupo.add(malla(geo('maquina-panel', () => new THREE.BoxGeometry(0.5, 0.18, 0.02)), mat('#f6efe2'), 0, 1.3, -0.01, false));
        for (const dx of [-0.17, 0, 0.17]) {
          grupo.add(malla(geo('grifo-bebida', () => new THREE.BoxGeometry(0.05, 0.08, 0.08)), mat(PALETA.aceroOscuro), dx, 1.02, 0.0, false));
        }
        grupo.add(malla(geo('bandeja-goteo', () => new THREE.BoxGeometry(0.56, 0.02, 0.18)), mat(PALETA.acero, { metal: 0.6 }), 0, 0.93, 0.05, false));
        const muestras = ['refresco', 'jugo'];
        muestras.forEach((t, i) => {
          const m = crearMallaBebida(t);
          m.position.set(-0.36 + i * 0.72, 0.92, 0.3);
          grupo.add(m);
        });
        v.alturaTope = 0.92;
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

  /** Plantas, cuadros, lámparas y altavoces comprados (GDD sección 9). */
  private crearDecoracion(sim: Restaurant): void {
    const colocacion = this.aspecto.colocacion ?? {};
    const piezas = (this.layout.decoracion as { id: string; piezas: { x: number; z: number; tipo: string; giro?: number }[] }[])
      .filter((d) => this.aspecto.decoracion.includes(d.id))
      .flatMap((d) => d.piezas.map((p, i) => ({ ...p, id: `${d.id}-${i}`, ...(colocacion[`${d.id}-${i}`] ?? {}) })))
      // Las lámparas cuelgan sobre cada mesa, esté donde esté.
      .filter((p) => p.tipo !== 'lampara');
    if (this.aspecto.decoracion.includes('lamparas')) {
      for (const m of sim.mesas) piezas.push({ id: `lampara-${m.id}`, x: m.x, z: m.z, tipo: 'lampara' });
    }
    for (const p of piezas) {
      // Con la pared vieja abierta, sus cuadros pasan a la pared de la sala nueva.
      if (this.aspecto.ampliado && p.tipo === 'cuadro' && p.x < this.layout.sala.minX + 0.1 && p.z > this.layout.ampliacion.aberturaMinZ) {
        p.x = this.minX + 0.02;
      }
      const g = new THREE.Group();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.giro ?? 0;
      switch (p.tipo) {
        case 'planta':
          g.add(malla(geo('maceta', () => new THREE.CylinderGeometry(0.2, 0.15, 0.36, 8)), mat('#b5653a'), 0, 0.18, 0));
          for (const [x, y, z, r] of [[0, 0.62, 0, 0.26], [0.12, 0.5, 0.08, 0.18], [-0.1, 0.52, -0.06, 0.2]]) {
            g.add(malla(geo(`hoja-planta-${r}`, () => new THREE.IcosahedronGeometry(r, 0)), mat(r > 0.2 ? '#3f8f4a' : '#5cae5a'), x, y, z));
          }
          this.obstaculos.push({ minX: p.x - 0.22, maxX: p.x + 0.22, minZ: p.z - 0.22, maxZ: p.z + 0.22 });
          break;
        case 'cuadro':
          g.add(malla(geo('marco', () => new THREE.BoxGeometry(0.9, 0.62, 0.04)), mat('#6b4a2b'), 0, 1.55, 0, false));
          g.add(malla(geo('lienzo', () => new THREE.BoxGeometry(0.78, 0.5, 0.02)), mat('#f2d38a'), 0, 1.55, 0.02, false));
          g.add(malla(geo('lienzo-sol', () => new THREE.CircleGeometry(0.09, 10)), mat('#e2643a'), 0.18, 1.62, 0.035, false));
          g.add(malla(geo('lienzo-monte', () => new THREE.ConeGeometry(0.22, 0.24, 3)), mat('#5a9e6f'), -0.12, 1.42, 0.035, false));
          break;
        case 'lampara':
          g.add(malla(geo('cable-lampara', () => new THREE.CylinderGeometry(0.01, 0.01, 0.6, 4)), mat('#222222'), 0, 2.1, 0, false));
          g.add(malla(geo('pantalla-lampara', () => new THREE.ConeGeometry(0.28, 0.22, 12, 1, true)), mat('#2f6f8f', { rugosidad: 0.4 }), 0, 1.75, 0, false));
          g.add(malla(geo('bombilla-lampara', () => new THREE.SphereGeometry(0.07, 8, 6)), mat('#ffe6a6', { emisivo: '#ffcf6a' }), 0, 1.66, 0, false));
          break;
        case 'altavoz':
          g.add(malla(geo('altavoz', () => new THREE.BoxGeometry(0.34, 0.6, 0.3)), mat('#2a2d33'), 0, 0.3, 0));
          g.add(malla(geo('cono', () => new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12)), mat('#55595f'), 0, 0.38, 0.16, false).rotateX(Math.PI / 2));
          g.add(malla(geo('nota', () => new THREE.BoxGeometry(0.06, 0.18, 0.02)), mat('#f2c14e', { emisivo: '#f2c14e' }), 0.05, 0.82, 0, false));
          this.obstaculos.push({ minX: p.x - 0.2, maxX: p.x + 0.2, minZ: p.z - 0.2, maxZ: p.z + 0.2 });
          break;
      }
      if (p.tipo === 'planta' || p.tipo === 'altavoz') this.piezasVista.set(p.id, g);
      this.grupo.add(g);
    }
  }

  private crearFuego(grupo: THREE.Group, v: VistaEstacion): void {
    const fuego = new THREE.Group();
    const llamas: [number, number, string][] = [
      [-0.18, 0.05, '#ff6a1a'],
      [0.15, -0.1, '#ffb21a'],
      [0.02, 0.18, '#ff3d12'],
      [0, -0.02, '#ffe066'],
    ];
    for (const [x, z, c] of llamas) {
      fuego.add(malla(geo('llama', () => new THREE.ConeGeometry(0.22, 0.85, 6)), mat(c, { emisivo: c }), x, 0, z, false));
    }
    fuego.position.y = v.alturaTope + 0.41;
    fuego.visible = false;
    grupo.add(fuego);
    const luz = new THREE.PointLight('#ff7a2a', 0, 5, 2);
    luz.position.set(0, 1.6, 0.3);
    grupo.add(luz);
    v.fuego = fuego;
    v.luzFuego = luz;
  }

  private crearBurbujas(color: string, y: number): THREE.Group {
    const g = new THREE.Group();
    g.position.y = y;
    for (const [x, z] of [[-0.2, 0.1], [0.15, -0.18], [0.22, 0.2], [-0.1, -0.22], [0.02, 0.02]]) {
      g.add(malla(geo('burbuja', () => new THREE.SphereGeometry(0.03, 6, 4)), mat(color, { rugosidad: 0.2 }), x, 0, z, false));
    }
    g.visible = false;
    return g;
  }

  /** Neveras, cajón de viandas y despensa, con muestras de lo que ofrecen. */
  private crearDispensador(grupo: THREE.Group, e: Estacion): void {
    const tipos = e.ingredientes;
    if (tipos.includes('pan') || tipos.includes('pasta')) {
      // Despensa: estantería de madera, una columna por producto.
      grupo.add(malla(geo('despensa', () => new THREE.BoxGeometry(0.96, 1.7, 0.7)), mat(PALETA.madera), 0, 0.85, -0.12));
      for (const y of [0.45, 0.95, 1.45]) {
        grupo.add(malla(geo('balda', () => new THREE.BoxGeometry(0.9, 0.04, 0.3)), mat(PALETA.maderaClara), 0, y, 0.25, false));
      }
      tipos.forEach((tipo, i) => {
        const x = -0.33 + (i * 0.66) / Math.max(1, tipos.length - 1);
        for (const y of [0.47, 0.97, 1.47]) {
          const m = crearMallaObjeto(muestraIngrediente(tipo));
          m.position.set(x, y, 0.27);
          m.scale.setScalar(0.6);
          grupo.add(m);
        }
      });
      return;
    }
    if (tipos.includes('papa') || tipos.includes('platano')) {
      // Cajón de viandas: caja de madera baja con el género a la vista.
      grupo.add(malla(geo('cajon', () => new THREE.BoxGeometry(0.96, 0.8, 0.9)), mat(PALETA.madera), 0, 0.4, 0));
      for (const y of [0.2, 0.45, 0.7]) {
        grupo.add(malla(geo('liston', () => new THREE.BoxGeometry(0.98, 0.06, 0.02)), mat(PALETA.maderaClara), 0, y, 0.46, false));
      }
      grupo.add(malla(geo('cajon-separador', () => new THREE.BoxGeometry(0.04, 0.12, 0.86)), mat(PALETA.maderaClara), 0, 0.84, 0, false));
      tipos.forEach((tipo, i) => {
        const x = tipos.length > 1 ? (i === 0 ? -0.24 : 0.24) : 0;
        for (const [dx, dz] of [[-0.06, -0.15], [0.07, 0.12], [0, -0.02]]) {
          const m = crearMallaObjeto(muestraIngrediente(tipo));
          m.position.set(x + dx, 0.8, dz);
          m.rotation.y = dx * 9;
          m.scale.setScalar(0.85);
          grupo.add(m);
        }
      });
      return;
    }
    // Nevera con los ingredientes expuestos encima para leerla de lejos.
    grupo.add(malla(geo('nevera', () => new THREE.BoxGeometry(0.94, 1.8, 0.9)), mat(PALETA.nevera, { rugosidad: 0.3 }), 0, 0.9, -0.03));
    grupo.add(malla(geo('nevera-linea', () => new THREE.BoxGeometry(0.94, 0.03, 0.02)), mat('#aab7bd'), 0, 1.15, 0.43, false));
    grupo.add(malla(geo('nevera-tirador', () => new THREE.BoxGeometry(0.05, 0.5, 0.05)), mat(PALETA.aceroOscuro), 0.36, 0.8, 0.45, false));
    grupo.add(malla(geo('nevera-tirador', () => new THREE.BoxGeometry(0.05, 0.5, 0.05)), mat(PALETA.aceroOscuro), 0.36, 1.45, 0.45, false));
    tipos.forEach((tipo, i) => {
      const x = tipos.length > 1 ? (i === 0 ? -0.22 : 0.22) : 0;
      const muestra = crearMallaObjeto(muestraIngrediente(tipo));
      muestra.scale.setScalar(1.25);
      muestra.position.set(x, 1.8, 0.05);
      grupo.add(muestra);
      const placa = malla(geo('placa-nevera-2', () => new THREE.BoxGeometry(0.34, 0.3, 0.02)), mat('#ffffff'), x * 0.9 - 0.05, 1.45, 0.43, false);
      grupo.add(placa);
      const icono = crearMallaObjeto(muestraIngrediente(tipo));
      icono.scale.setScalar(0.55);
      icono.rotation.x = Math.PI / 2;
      icono.position.set(x * 0.9 - 0.05, 1.38, 0.45);
      grupo.add(icono);
    });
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
    this.piezasVista.set(m.id, grupo);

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

    if (this.aspecto.mobiliario >= 2) {
      // Mesas cómodas: mantel largo y cojines.
      grupo.add(malla(geo('mantel-largo', () => new THREE.BoxGeometry(1.04, 0.3, 0.84)), mat('#c94f4f'), 0, 0.64, 0, false));
    }
    if (this.aspecto.mobiliario >= 1) {
      for (const lado of [-1, 1]) {
        grupo.add(malla(geo('cojin', () => new THREE.BoxGeometry(0.38, 0.05, 0.36)), mat('#e0a13a'), 0, 0.5, lado * 0.75, false));
      }
    }
    const vasos = new THREE.Group();
    vasos.position.y = 0.78;
    grupo.add(vasos);
    // Un hueco por comensal: el del pasillo (sur) y el de la pareja (norte).
    const huecos = [0.18, -0.18].map((z) => {
      const h = new Hueco();
      h.ancla.position.set(0.05, 0.78, z);
      grupo.add(h.ancla);
      return h;
    });
    this.mesas.set(m.id, { mesa: m, grupo, huecos, vasos, firmaVasos: '' });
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
