import * as THREE from 'three';

// Paleta compartida: un material por color para mantener bajas las llamadas de dibujo
// y que cada ingrediente se reconozca por forma y color (GDD sección 4).
export const PALETA = {
  suelo: '#d9c7a7',
  sueloOscuro: '#c9b28d',
  sueloCocina: '#b9c3c4',
  sueloCocinaOscuro: '#a6b1b3',
  pared: '#efe3cf',
  zocalo: '#8a5a3c',
  encimera: '#7b5236',
  encimeraTop: '#e9e4da',
  acero: '#b8bec4',
  aceroOscuro: '#5d646b',
  nevera: '#e8f1f4',
  madera: '#b0773f',
  maderaClara: '#d9a466',
  mesa: '#9c6a43',
  mantel: '#f3ede1',
  silla: '#6f4a2f',
  basura: '#4e5a52',
  extintor: '#d23a2c',
  carneCruda: '#d4645c',
  carneCocinada: '#7a4527',
  carneQuemada: '#2b1d17',
  tomate: '#e0402f',
  tomateInterior: '#f07a5e',
  lechuga: '#6fbf4a',
  lechugaClara: '#a6dc6c',
  pan: '#e1a85a',
  panSemilla: '#f6e7c4',
  queso: '#f4c542',
  quesoCorte: '#f8d978',
  papa: '#b98a52',
  papaCruda: '#efe0b0',
  papaFrita: '#f0b93a',
  platano: '#6f9e34',
  platanoPulpa: '#eedd8a',
  toston: '#d89a2b',
  pasta: '#e9cf86',
  pastaCocida: '#f6e3a6',
  salsa: '#c8402c',
  arroz: '#f6f2e6',
  frijol: '#4b2620',
  saco: '#cdb68a',
  sacoCuerda: '#7d5a36',
  aceite: '#e8b73a',
  agua: '#9cc7d6',
  quemado: '#2b1d17',
  plato: '#fbfbf7',
  platoSucio: '#cdbf9f',
  piel: '#f0c39b',
  chef: '#ffffff',
  chefDelantal: '#2f6f8f',
  pantalon: '#363b44',
} as const;

const cache = new Map<string, THREE.MeshStandardMaterial>();

export function mat(color: string, opciones: { rugosidad?: number; metal?: number; emisivo?: string } = {}): THREE.MeshStandardMaterial {
  const clave = `${color}|${opciones.rugosidad ?? 0.7}|${opciones.metal ?? 0}|${opciones.emisivo ?? ''}`;
  let m = cache.get(clave);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opciones.rugosidad ?? 0.7,
      metalness: opciones.metal ?? 0,
      flatShading: true,
      emissive: opciones.emisivo ?? '#000000',
      emissiveIntensity: opciones.emisivo ? 0.6 : 0,
    });
    cache.set(clave, m);
  }
  return m;
}

export function disposeMateriales(): void {
  for (const m of cache.values()) m.dispose();
  cache.clear();
}

const geometrias = new Map<string, THREE.BufferGeometry>();

/** Geometrías compartidas por clave; se crean una vez. */
export function geo(clave: string, crear: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geometrias.get(clave);
  if (!g) {
    g = crear();
    geometrias.set(clave, g);
  }
  return g;
}

export function disposeGeometrias(): void {
  for (const g of geometrias.values()) g.dispose();
  geometrias.clear();
}

export function malla(
  geometria: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  sombra = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geometria, material);
  m.position.set(x, y, z);
  m.castShadow = sombra;
  m.receiveShadow = true;
  return m;
}
