import * as THREE from 'three';
import type { Ingrediente, Objeto } from '../sim/types';
import { PALETA, geo, malla, mat } from './materials';

/** Clave que cambia cuando cambia el aspecto visible del objeto. */
export function firmaObjeto(o: Objeto | null): string {
  if (!o) return '';
  if (o.clase === 'extintor') return 'ext';
  if (o.clase === 'plato') return `plato:${o.sucio ? 's' : 'l'}:${o.contenido.map(firmaIngrediente).join(',')}`;
  return firmaIngrediente(o);
}

function firmaIngrediente(i: Ingrediente): string {
  return `${i.tipo}:${i.estado}`;
}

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
  if (o.clase === 'plato') {
    const plato = malla(
      geo('plato', () => new THREE.CylinderGeometry(0.3, 0.24, 0.05, 16)),
      mat(o.sucio ? PALETA.platoSucio : PALETA.plato, { rugosidad: 0.35 }),
      0,
      0.025,
      0,
    );
    g.add(plato);
    if (o.sucio) {
      const mancha = malla(geo('mancha', () => new THREE.CylinderGeometry(0.12, 0.12, 0.01, 7)), mat('#8c6a3e'), 0.05, 0.055, 0.03, false);
      g.add(mancha);
    }
    // Montaje: pan abajo, carne encima, verdura arriba; o reparto en ensalada.
    const orden = ['pan', 'carne', 'lechuga', 'tomate'];
    const contenido = [...o.contenido].sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo));
    const esHamburguesa = contenido.some((c) => c.tipo === 'pan');
    let altura = 0.05;
    contenido.forEach((ing, i) => {
      const pieza = crearMallaIngrediente(ing, true);
      if (esHamburguesa) {
        pieza.position.y = altura;
        altura += ing.tipo === 'pan' ? 0.07 : ing.tipo === 'carne' ? 0.07 : 0.04;
      } else {
        const angulo = (i / Math.max(1, contenido.length)) * Math.PI * 2;
        pieza.position.set(Math.cos(angulo) * 0.09, 0.05, Math.sin(angulo) * 0.09);
      }
      g.add(pieza);
    });
    if (esHamburguesa) {
      // Tapa del pan.
      const tapa = malla(geo('pan-tapa', () => new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), mat(PALETA.pan), 0, altura, 0);
      tapa.scale.y = 0.65;
      g.add(tapa);
    }
    return g;
  }
  g.add(crearMallaIngrediente(o, false));
  return g;
}

function crearMallaIngrediente(i: Ingrediente, enPlato: boolean): THREE.Group {
  const g = new THREE.Group();
  switch (i.tipo) {
    case 'carne': {
      const color =
        i.estado === 'quemado' ? PALETA.carneQuemada : i.estado === 'cocinado' ? PALETA.carneCocinada : PALETA.carneCruda;
      const filete = malla(geo('carne', () => new THREE.CylinderGeometry(0.16, 0.17, 0.07, 9)), mat(color), 0, 0.035, 0);
      g.add(filete);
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
      const base = malla(geo('pan-base', () => new THREE.CylinderGeometry(0.17, 0.16, 0.06, 10)), mat(PALETA.pan), 0, 0.03, 0);
      g.add(base);
      if (!enPlato) {
        const tapa = malla(geo('pan-tapa', () => new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), mat(PALETA.pan), 0, 0.06, 0);
        tapa.scale.y = 0.65;
        g.add(tapa);
        g.add(malla(geo('semilla', () => new THREE.BoxGeometry(0.03, 0.01, 0.015)), mat(PALETA.panSemilla), 0.04, 0.17, 0.02, false));
      }
      break;
    }
  }
  return g;
}
