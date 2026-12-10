import * as THREE from 'three';
import type { Ingrediente, Objeto, TipoIngrediente } from '../sim/types';
import { PALETA, geo, malla, mat } from './materials';

/** Clave que cambia cuando cambia el aspecto visible del objeto. */
export function firmaObjeto(o: Objeto | null): string {
  if (!o) return '';
  if (o.clase === 'extintor') return 'ext';
  if (o.clase === 'bebida') return `beb:${o.tipo}`;
  if (o.clase === 'coctel') return `coc:${o.pasos.join(',')}:${o.agitado > 0 ? 'a' : ''}${o.licuado >= 1 ? 'l' : ''}`;
  if (o.clase === 'plato') return `plato:${o.sucio ? 's' : 'l'}:${o.contenido.map(firmaIngrediente).join(',')}`;
  return firmaIngrediente(o);
}

function firmaIngrediente(i: Ingrediente): string {
  return `${i.tipo}:${i.estado}`;
}

export function muestraIngrediente(tipo: TipoIngrediente): Ingrediente {
  return { clase: 'ingrediente', tipo, estado: 'crudo', corte: 0, coccion: 0 };
}

/** Orden de apilado en un bocadillo o hamburguesa (de abajo arriba). */
const ORDEN_PILA: TipoIngrediente[] = ['pan', 'carne', 'queso', 'lechuga', 'tomate'];
/** Bases que van en el centro del plato y llevan lo demás encima. */
const BASES: TipoIngrediente[] = ['pasta', 'arroz'];

/** Construye un modelo low-poly para el objeto. El origen queda en su base. */
export function crearMallaObjeto(o: Objeto): THREE.Group {
  const g = new THREE.Group();
  if (o.clase === 'extintor') {
    g.add(malla(geo('ext-cuerpo', () => new THREE.CylinderGeometry(0.11, 0.11, 0.42, 10)), mat(PALETA.extintor, { rugosidad: 0.4 }), 0, 0.21, 0));
    g.add(malla(geo('ext-cabeza', () => new THREE.CylinderGeometry(0.05, 0.07, 0.08, 8)), mat(PALETA.aceroOscuro), 0, 0.46, 0));
    const boquilla = malla(geo('ext-boquilla', () => new THREE.CylinderGeometry(0.025, 0.035, 0.22, 6)), mat(PALETA.aceroOscuro), 0, 0.46, -0.1);
    boquilla.rotation.x = Math.PI / 2;
    g.add(boquilla);
    return g;
  }
  if (o.clase === 'bebida') {
    g.add(crearMallaBebida(o.tipo));
    return g;
  }
  if (o.clase === 'coctel') {
    g.add(crearMallaCopa(o.pasos, o.agitado > 0 || o.licuado >= 1));
    return g;
  }
  if (o.clase === 'plato') {
    g.add(
      malla(
        geo('plato', () => new THREE.CylinderGeometry(0.3, 0.24, 0.05, 16)),
        mat(o.sucio ? PALETA.platoSucio : PALETA.plato, { rugosidad: 0.35 }),
        0,
        0.025,
        0,
      ),
    );
    if (o.sucio) {
      g.add(malla(geo('mancha', () => new THREE.CylinderGeometry(0.12, 0.12, 0.01, 7)), mat('#8c6a3e'), 0.05, 0.055, 0.03, false));
    }
    montarPlato(g, o.contenido);
    return g;
  }
  g.add(crearMallaIngrediente(o, false));
  return g;
}

function montarPlato(g: THREE.Group, contenido: Ingrediente[]): void {
  const pila = contenido.some((c) => c.tipo === 'pan');
  if (pila) {
    // Bocadillo / hamburguesa: todo apilado y tapa de pan encima.
    const orden = [...contenido].sort((a, b) => ORDEN_PILA.indexOf(a.tipo) - ORDEN_PILA.indexOf(b.tipo));
    let altura = 0.05;
    for (const ing of orden) {
      const pieza = crearMallaIngrediente(ing, true);
      pieza.position.y = altura;
      altura += ing.tipo === 'pan' || ing.tipo === 'carne' ? 0.07 : 0.035;
      g.add(pieza);
    }
    const tapa = malla(geo('pan-tapa', () => new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), mat(PALETA.pan), 0, altura, 0);
    tapa.scale.y = 0.65;
    g.add(tapa);
    return;
  }
  const base = contenido.filter((c) => BASES.includes(c.tipo));
  const resto = contenido.filter((c) => !BASES.includes(c.tipo));
  for (const ing of base) {
    const pieza = crearMallaIngrediente(ing, true);
    pieza.position.y = 0.05;
    g.add(pieza);
  }
  resto.forEach((ing, i) => {
    const pieza = crearMallaIngrediente(ing, true);
    if (base.length) {
      // Encima de la base (salsa de tomate, frijoles…).
      pieza.position.set((i - (resto.length - 1) / 2) * 0.12, 0.12, 0);
      pieza.scale.setScalar(0.8);
    } else if (resto.length === 1) {
      pieza.position.y = 0.05;
    } else {
      const angulo = (i / resto.length) * Math.PI * 2;
      pieza.position.set(Math.cos(angulo) * 0.09, 0.05, Math.sin(angulo) * 0.09);
    }
    g.add(pieza);
  });
}

function crearMallaIngrediente(i: Ingrediente, enPlato: boolean): THREE.Group {
  const g = new THREE.Group();
  const quemado = i.estado === 'quemado';
  switch (i.tipo) {
    case 'carne': {
      const color = quemado ? PALETA.carneQuemada : i.estado === 'cocinado' ? PALETA.carneCocinada : PALETA.carneCruda;
      g.add(malla(geo('carne', () => new THREE.CylinderGeometry(0.16, 0.17, 0.07, 9)), mat(color), 0, 0.035, 0));
      if (i.estado === 'cocinado') {
        // Marcas de plancha para distinguirlo a distancia.
        for (const dx of [-0.06, 0.02, 0.1]) {
          const marca = malla(geo('marca', () => new THREE.BoxGeometry(0.02, 0.01, 0.24)), mat('#3d2112'), dx - 0.02, 0.072, 0, false);
          marca.rotation.y = 0.5;
          g.add(marca);
        }
      }
      break;
    }
    case 'tomate':
      if (i.estado === 'cortado') {
        for (let k = 0; k < 3; k += 1) {
          const rodaja = malla(geo('rodaja-tomate', () => new THREE.CylinderGeometry(0.09, 0.09, 0.025, 10)), mat(PALETA.tomateInterior), (k - 1) * 0.07, 0.015 + k * 0.012, enPlato ? 0 : (k - 1) * 0.02);
          rodaja.rotation.z = enPlato ? 0 : 0.15;
          g.add(rodaja);
        }
      } else {
        g.add(malla(geo('tomate', () => new THREE.IcosahedronGeometry(0.14, 1)), mat(PALETA.tomate, { rugosidad: 0.4 }), 0, 0.13, 0));
        g.add(malla(geo('rabito', () => new THREE.ConeGeometry(0.04, 0.05, 5)), mat(PALETA.lechuga), 0, 0.28, 0, false));
      }
      break;
    case 'lechuga':
      if (i.estado === 'cortado') {
        const hojas = [
          [-0.08, 0.02, -0.04],
          [0.06, 0.03, 0.05],
          [0.02, 0.05, -0.07],
          [-0.03, 0.04, 0.08],
        ];
        hojas.forEach(([x, y, z], k) => {
          const hoja = malla(geo('hoja', () => new THREE.BoxGeometry(0.13, 0.02, 0.1)), mat(k % 2 ? PALETA.lechuga : PALETA.lechugaClara), x, y, z, false);
          hoja.rotation.y = k * 0.9;
          hoja.rotation.z = 0.2 * (k % 2 ? 1 : -1);
          g.add(hoja);
        });
      } else {
        const bola = malla(geo('lechuga', () => new THREE.IcosahedronGeometry(0.17, 0)), mat(PALETA.lechuga), 0, 0.16, 0);
        bola.scale.y = 0.85;
        g.add(bola);
        g.add(malla(geo('lechuga-int', () => new THREE.IcosahedronGeometry(0.12, 0)), mat(PALETA.lechugaClara), 0, 0.24, 0, false));
      }
      break;
    case 'pan': {
      g.add(malla(geo('pan-base', () => new THREE.CylinderGeometry(0.17, 0.16, 0.06, 10)), mat(PALETA.pan), 0, 0.03, 0));
      if (!enPlato) {
        const tapa = malla(geo('pan-tapa', () => new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), mat(PALETA.pan), 0, 0.06, 0);
        tapa.scale.y = 0.65;
        g.add(tapa);
        g.add(malla(geo('semilla', () => new THREE.BoxGeometry(0.03, 0.01, 0.015)), mat(PALETA.panSemilla), 0.04, 0.17, 0.02, false));
      }
      break;
    }
    case 'queso':
      if (i.estado === 'cortado') {
        // Lonchas cuadradas: se leen distinto de la cuña entera.
        for (let k = 0; k < 2; k += 1) {
          const loncha = malla(geo('loncha', () => new THREE.BoxGeometry(0.24, 0.02, 0.24)), mat(PALETA.quesoCorte), k * 0.03, 0.012 + k * 0.022, k * 0.03, false);
          loncha.rotation.y = k * 0.4;
          g.add(loncha);
        }
      } else {
        const cuna = malla(geo('cuna-queso', () => new THREE.CylinderGeometry(0.2, 0.2, 0.14, 3)), mat(PALETA.queso), 0, 0.07, 0);
        cuna.rotation.y = 0.3;
        g.add(cuna);
        for (const [x, z] of [[0.03, 0.04], [-0.06, -0.02]]) {
          g.add(malla(geo('agujero', () => new THREE.CylinderGeometry(0.025, 0.025, 0.01, 6)), mat('#d9a520'), x, 0.142, z, false));
        }
      }
      break;
    case 'papa':
      if (i.estado === 'crudo') {
        const papa = malla(geo('papa', () => new THREE.IcosahedronGeometry(0.13, 0)), mat(PALETA.papa), 0, 0.1, 0);
        papa.scale.set(1.25, 0.8, 0.95);
        g.add(papa);
      } else {
        palitos(g, quemado ? PALETA.quemado : i.estado === 'frito' ? PALETA.papaFrita : PALETA.papaCruda);
      }
      break;
    case 'platano':
      if (i.estado === 'crudo') {
        // Plátano macho verde: tres tramos que forman la curva.
        for (let k = -1; k <= 1; k += 1) {
          const tramo = malla(geo('platano', () => new THREE.CylinderGeometry(0.055, 0.06, 0.18, 6)), mat(PALETA.platano), k * 0.15, 0.07 + Math.abs(k) * 0.035, 0);
          tramo.rotation.z = Math.PI / 2 + k * 0.45;
          g.add(tramo);
        }
      } else {
        const color = quemado ? PALETA.quemado : i.estado === 'frito' ? PALETA.toston : PALETA.platanoPulpa;
        const alto = i.estado === 'frito' || quemado ? 0.025 : 0.05;
        for (let k = 0; k < 4; k += 1) {
          const a = (k / 4) * Math.PI * 2 + 0.3;
          const disco = malla(geo(`disco-platano-${alto}`, () => new THREE.CylinderGeometry(0.075, 0.075, alto, 8)), mat(color), Math.cos(a) * 0.08, alto / 2 + (k % 2) * 0.01, Math.sin(a) * 0.08, false);
          g.add(disco);
        }
      }
      break;
    case 'pasta':
      if (i.estado === 'crudo') {
        // Manojo de espaguetis secos atado.
        const manojo = malla(geo('pasta-seca', () => new THREE.CylinderGeometry(0.05, 0.05, 0.42, 7)), mat(PALETA.pasta), 0, 0.06, 0);
        manojo.rotation.z = Math.PI / 2;
        g.add(manojo);
        const cinta = malla(geo('cinta', () => new THREE.CylinderGeometry(0.056, 0.056, 0.05, 7)), mat('#3f6fb0'), 0, 0.06, 0, false);
        cinta.rotation.z = Math.PI / 2;
        g.add(cinta);
      } else {
        montoncito(g, quemado ? PALETA.quemado : PALETA.pastaCocida, 'nido', 0.17);
        if (!quemado) {
          for (let k = 0; k < 3; k += 1) {
            const fideo = malla(geo('fideo', () => new THREE.TorusGeometry(0.08, 0.012, 4, 12)), mat(PALETA.pasta), (k - 1) * 0.05, 0.08, (k % 2) * 0.04 - 0.02, false);
            fideo.rotation.x = Math.PI / 2;
            g.add(fideo);
          }
        }
      }
      break;
    case 'arroz':
      if (i.estado === 'crudo') saco(g, PALETA.arroz);
      else montoncito(g, quemado ? PALETA.quemado : PALETA.arroz, 'arroz', 0.16);
      break;
    case 'frijoles':
      if (i.estado === 'crudo') saco(g, PALETA.frijol);
      else {
        montoncito(g, quemado ? PALETA.quemado : PALETA.frijol, 'frijoles', 0.12);
        for (let k = 0; k < 3; k += 1) {
          g.add(malla(geo('frijol', () => new THREE.IcosahedronGeometry(0.025, 0)), mat('#6b3a2e'), (k - 1) * 0.05, 0.085, (k % 2) * 0.04, false));
        }
      }
      break;
  }
  return g;
}

function palitos(g: THREE.Group, color: string): void {
  const disposicion = [
    [-0.06, 0.02, 0.2],
    [0.0, 0.02, -0.25],
    [0.06, 0.02, 0.4],
    [-0.03, 0.05, -0.6],
    [0.03, 0.05, 0.9],
  ];
  for (const [x, y, r] of disposicion) {
    const palo = malla(geo('palito', () => new THREE.BoxGeometry(0.04, 0.04, 0.24)), mat(color), x, y, 0, false);
    palo.rotation.y = r;
    g.add(palo);
  }
}

function montoncito(g: THREE.Group, color: string, clave: string, radio: number): void {
  const m = malla(geo(`monton-${clave}`, () => new THREE.SphereGeometry(radio, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2)), mat(color), 0, 0, 0);
  m.scale.y = 0.55;
  g.add(m);
}

function saco(g: THREE.Group, contenido: string): void {
  g.add(malla(geo('saco', () => new THREE.CylinderGeometry(0.11, 0.14, 0.24, 8)), mat(PALETA.saco), 0, 0.12, 0));
  g.add(malla(geo('saco-boca', () => new THREE.CylinderGeometry(0.1, 0.1, 0.03, 8)), mat(contenido), 0, 0.25, 0, false));
  g.add(malla(geo('saco-cuerda', () => new THREE.TorusGeometry(0.105, 0.012, 4, 10)), mat(PALETA.sacoCuerda), 0, 0.21, 0, false).rotateX(Math.PI / 2));
}

let cristal: THREE.MeshStandardMaterial | null = null;

/** Material de vidrio compartido (transparente, sin escribir profundidad). */
function vidrio(): THREE.MeshStandardMaterial {
  cristal ??= new THREE.MeshStandardMaterial({ color: '#e8f4f8', roughness: 0.08, transparent: true, opacity: 0.45, depthWrite: false });
  return cristal;
}

const COLOR_BEBIDA: Record<string, string> = {
  refresco: '#4a2015',
  jugo: '#f29a2e',
  cafe: '#3b2416',
  cerveza: '#e2a531',
  vino: '#7a1f2e',
  cubaLibre: '#5a2a17',
  mojito: '#cfe8b0',
  daiquiri: '#f1f0d0',
  pinaColada: '#fbf1d4',
  canchanchara: '#e7c06a',
  mulata: '#7b4a2c',
};

/** Lo que lleva cada cóctel servido (solo para dibujarlo). */
const PASOS_COCTEL: Record<string, string[]> = {
  cubaLibre: ['hielo', 'ron', 'cola', 'lima'],
  mojito: ['menta', 'azucar', 'lima', 'ron', 'hielo'],
  daiquiri: ['ron', 'lima', 'azucar', 'hielo'],
  pinaColada: ['ron', 'pina', 'coco', 'hielo'],
  canchanchara: ['miel', 'lima', 'ron', 'hielo'],
  mulata: ['ron', 'cacao', 'lima', 'azucar', 'hielo'],
};

/** Color que aporta cada ingrediente de bar a la copa. */
const COLOR_BOTELLA: Record<string, string> = {
  ron: '#d9a441',
  cola: '#4a2015',
  pina: '#f6d65a',
  coco: '#fbf6ea',
  cacao: '#6b3a22',
  lima: '#9bd35a',
  menta: '#4fae5a',
  azucar: '#f5f1e6',
  miel: '#e0a326',
  hielo: '#d8f1ff',
};

/**
 * Copa de cóctel en preparación: una capa por ingrediente echado (se ve el
 * orden) y, una vez agitada o licuada, una sola mezcla.
 */
export function crearMallaCopa(pasos: string[], mezclado: boolean): THREE.Group {
  const g = new THREE.Group();
  g.add(malla(geo('copa-c-pie', () => new THREE.CylinderGeometry(0.055, 0.055, 0.012, 10)), vidrio(), 0, 0.006, 0, false));
  g.add(malla(geo('copa-c-tallo', () => new THREE.CylinderGeometry(0.01, 0.01, 0.1, 5)), vidrio(), 0, 0.06, 0, false));
  g.add(malla(geo('copa-c', () => new THREE.CylinderGeometry(0.085, 0.04, 0.13, 10, 1, true)), vidrio(), 0, 0.175, 0, false));
  const liquidos = pasos.filter((p) => p !== 'hielo');
  if (mezclado && liquidos.length) {
    const r = liquidos.reduce((t, p) => t.add(new THREE.Color(COLOR_BOTELLA[p] ?? '#cccccc')), new THREE.Color(0, 0, 0)).multiplyScalar(1 / liquidos.length);
    g.add(malla(geo('copa-c-mezcla', () => new THREE.CylinderGeometry(0.078, 0.043, 0.11, 10)), mat(`#${r.getHexString()}`, { rugosidad: 0.25 }), 0, 0.17, 0));
  } else {
    const alto = 0.11 / Math.max(1, pasos.length);
    pasos.forEach((p, i) => {
      const capa = malla(geo('copa-c-capa', () => new THREE.CylinderGeometry(0.07, 0.05, 1, 10)), mat(COLOR_BOTELLA[p] ?? '#cccccc', { rugosidad: 0.25 }), 0, 0.115 + alto * (i + 0.5), 0, false);
      capa.scale.y = alto;
      g.add(capa);
    });
  }
  if (pasos.includes('hielo')) {
    for (const [x, z] of [[-0.025, 0.02], [0.03, -0.01]]) {
      g.add(malla(geo('cubito', () => new THREE.BoxGeometry(0.035, 0.035, 0.035)), mat('#e8f7ff', { rugosidad: 0.1 }), x, 0.22, z, false));
    }
  }
  if (pasos.includes('menta')) g.add(malla(geo('hoja-menta', () => new THREE.IcosahedronGeometry(0.025, 0)), mat('#3f9a4a'), 0.04, 0.245, 0.02, false));
  if (pasos.includes('lima')) {
    const rodaja = malla(geo('rodaja-lima', () => new THREE.CylinderGeometry(0.035, 0.035, 0.01, 8)), mat('#8cc94a'), 0.075, 0.235, 0, false);
    rodaja.rotation.x = Math.PI / 2;
    g.add(rodaja);
  }
  return g;
}

/** Vaso, taza, jarra o copa según la bebida. El origen queda en la base. */
export function crearMallaBebida(tipo: string): THREE.Group {
  const g = new THREE.Group();
  const liquido = mat(COLOR_BEBIDA[tipo] ?? '#88aacc', { rugosidad: 0.2 });
  switch (tipo) {
    case 'cafe':
      g.add(malla(geo('platillo', () => new THREE.CylinderGeometry(0.11, 0.09, 0.02, 12)), mat('#ffffff'), 0, 0.01, 0));
      g.add(malla(geo('taza', () => new THREE.CylinderGeometry(0.07, 0.055, 0.09, 12)), mat('#ffffff', { rugosidad: 0.3 }), 0, 0.065, 0));
      g.add(malla(geo('cafe-sup', () => new THREE.CylinderGeometry(0.064, 0.064, 0.01, 12)), liquido, 0, 0.106, 0, false));
      g.add(malla(geo('asa-taza', () => new THREE.TorusGeometry(0.03, 0.01, 4, 8)), mat('#ffffff'), 0.08, 0.07, 0, false));
      break;
    case 'cerveza': {
      g.add(malla(geo('cerveza-liq', () => new THREE.CylinderGeometry(0.07, 0.07, 0.2, 10)), liquido, 0, 0.1, 0));
      g.add(malla(geo('espuma', () => new THREE.CylinderGeometry(0.075, 0.072, 0.05, 10)), mat('#fbf6e6'), 0, 0.225, 0, false));
      g.add(malla(geo('jarra', () => new THREE.CylinderGeometry(0.082, 0.082, 0.25, 10, 1, true)), vidrio(), 0, 0.125, 0, false));
      const asa = malla(geo('asa-jarra', () => new THREE.TorusGeometry(0.05, 0.012, 4, 8, Math.PI)), vidrio(), 0.085, 0.13, 0, false);
      asa.rotation.z = -Math.PI / 2;
      g.add(asa);
      break;
    }
    case 'vino':
      g.add(malla(geo('copa-pie', () => new THREE.CylinderGeometry(0.05, 0.05, 0.01, 10)), vidrio(), 0, 0.005, 0, false));
      g.add(malla(geo('copa-tallo', () => new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5)), vidrio(), 0, 0.07, 0, false));
      g.add(malla(geo('copa-vino', () => new THREE.SphereGeometry(0.065, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)), liquido, 0, 0.19, 0));
      g.add(malla(geo('copa-borde', () => new THREE.CylinderGeometry(0.068, 0.068, 0.07, 10, 1, true)), vidrio(), 0, 0.215, 0, false));
      break;
    case 'cubaLibre':
    case 'mojito':
    case 'daiquiri':
    case 'pinaColada':
    case 'canchanchara':
    case 'mulata': {
      const pasos = PASOS_COCTEL[tipo] ?? [];
      g.add(crearMallaCopa(pasos, tipo !== 'cubaLibre'));
      break;
    }
    default: {
      // Vaso alto: refresco con pajita o jugo con rodaja.
      g.add(malla(geo('vaso-liq', () => new THREE.CylinderGeometry(0.06, 0.05, 0.2, 10)), liquido, 0, 0.1, 0));
      g.add(malla(geo('vaso', () => new THREE.CylinderGeometry(0.068, 0.056, 0.24, 10, 1, true)), vidrio(), 0, 0.12, 0, false));
      if (tipo === 'refresco') {
        const pajita = malla(geo('pajita', () => new THREE.CylinderGeometry(0.008, 0.008, 0.2, 4)), mat('#e23b3b'), 0.02, 0.26, 0, false);
        pajita.rotation.z = -0.25;
        g.add(pajita);
      } else {
        const rodaja = malla(geo('rodaja-naranja', () => new THREE.CylinderGeometry(0.04, 0.04, 0.012, 8)), mat('#ffb347'), 0.06, 0.22, 0, false);
        rodaja.rotation.x = Math.PI / 2;
        g.add(rodaja);
      }
    }
  }
  return g;
}
