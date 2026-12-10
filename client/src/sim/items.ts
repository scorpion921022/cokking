import balanceJson from '../config/balance.json';
import type {
  Componente,
  EstadoIngrediente,
  Ingrediente,
  Objeto,
  Plato,
  Proceso,
  Receta,
  TipoIngrediente,
} from './types';

export const ESTADOS_COCINADOS: EstadoIngrediente[] = ['cocinado', 'frito', 'hervido'];

export function nuevoIngrediente(tipo: TipoIngrediente, caduca?: number): Ingrediente {
  return { clase: 'ingrediente', tipo, estado: 'crudo', corte: 0, coccion: 0, caduca };
}

export function nuevoPlato(sucio = false): Plato {
  return { clase: 'plato', sucio, contenido: [] };
}

/** Proceso manual de la tabla aplicable al objeto, si lo hay. */
export function procesoDeCorte(objeto: Objeto | null, procesos: Proceso[]): Proceso | null {
  if (objeto?.clase !== 'ingrediente') return null;
  return procesos.find((p) => p.manual && p.estacion === 'tabla' && p.tipo === objeto.tipo && p.de === objeto.estado) ?? null;
}

/** ¿Cuadra este ingrediente con un componente de receta? Lo quemado cuenta como cocinado (con penalización). */
function cumple(ing: Ingrediente, c: Componente): boolean {
  if (ing.tipo !== c.tipo) return false;
  if (ing.estado === c.estado) return true;
  return ing.estado === 'quemado' && ESTADOS_COCINADOS.includes(c.estado);
}

/** Un ingrediente se puede emplatar si algún plato lo usa en ese estado. */
export function esEmplatable(ing: Ingrediente, recetas: Receta[]): boolean {
  return recetas.some((r) => r.componentes.some((c) => cumple(ing, c)));
}

/** Motivo por el que no se puede añadir el ingrediente al plato, o null si se puede. */
export function puedeEmplatar(plato: Plato, ing: Ingrediente, recetas: Receta[], max: number): string | null {
  if (plato.sucio) return 'El plato está sucio';
  if (!esEmplatable(ing, recetas)) {
    const necesita = recetas.flatMap((r) => r.componentes).find((c) => c.tipo === ing.tipo);
    if (!necesita) return 'Eso no va en ningún plato';
    return `Primero hay que dejarlo ${ETIQUETA_ESTADO[necesita.estado] ?? 'listo'}`;
  }
  if (plato.contenido.some((c) => c.tipo === ing.tipo)) return 'Ya lleva ese ingrediente';
  if (plato.contenido.length >= max) return 'El plato está lleno';
  return null;
}

const ETIQUETA_ESTADO: Partial<Record<EstadoIngrediente, string>> = {
  cortado: 'cortado',
  cocinado: 'a la plancha',
  frito: 'frito',
  hervido: 'hervido',
};

/** Receta cuyo conjunto de ingredientes coincide exactamente con el plato. */
export function recetaDelPlato(plato: Plato, recetas: Receta[]): Receta | null {
  if (plato.sucio || plato.contenido.length === 0) return null;
  const receta = recetas.find(
    (r) =>
      r.componentes.length === plato.contenido.length &&
      r.componentes.every((c) => plato.contenido.some((ing) => cumple(ing, c))),
  );
  return receta ?? null;
}

export function platoQuemado(plato: Plato): boolean {
  return plato.contenido.some((c) => c.estado === 'quemado');
}

export function nombreObjeto(objeto: Objeto | null): string {
  if (!objeto) return '';
  if (objeto.clase === 'extintor') return 'Extintor';
  if (objeto.clase === 'bebida') return NOMBRE_BEBIDA[objeto.tipo] ?? 'Bebida';
  if (objeto.clase === 'coctel') {
    if (!objeto.pasos.length) return 'Copa vacía';
    const receta = balanceJson.recetas.find(
      (r) => 'coctel' in r && r.coctel && r.coctel.pasos.length === objeto.pasos.length && r.coctel.pasos.every((p) => objeto.pasos.includes(p)),
    );
    const listo = receta && 'coctel' in receta && (receta.coctel!.metodo === 'directo' || objeto.agitado > 0 || objeto.licuado >= 1);
    if (receta && listo) return receta.nombre;
    return `Copa con ${objeto.pasos.map((p) => nombreBotellaItem(p).toLowerCase()).join(', ')}${objeto.agitado > 0 ? ' (agitada)' : ''}`;
  }
  if (objeto.clase === 'plato') {
    if (objeto.sucio) return 'Plato sucio';
    if (objeto.contenido.length === 0) return 'Plato limpio';
    return `Plato con ${objeto.contenido.map((c) => nombreIngrediente(c).toLowerCase()).join(', ')}`;
  }
  return nombreIngrediente(objeto);
}

const ETIQUETAS: Record<TipoIngrediente, Partial<Record<EstadoIngrediente, string>>> = {
  carne: { crudo: 'Carne cruda', cocinado: 'Carne a la plancha', quemado: 'Carne quemada' },
  tomate: { crudo: 'Tomate entero', cortado: 'Tomate cortado' },
  lechuga: { crudo: 'Lechuga entera', cortado: 'Lechuga cortada' },
  pan: { crudo: 'Pan' },
  queso: { crudo: 'Queso en bloque', cortado: 'Queso en lonchas' },
  papa: { crudo: 'Papa entera', cortado: 'Papa cortada', frito: 'Papas fritas', quemado: 'Papas quemadas' },
  platano: { crudo: 'Plátano entero', cortado: 'Plátano cortado', frito: 'Tostones', quemado: 'Tostones quemados' },
  pasta: { crudo: 'Pasta seca', hervido: 'Pasta hervida', quemado: 'Pasta pegada' },
  arroz: { crudo: 'Arroz crudo', hervido: 'Arroz hervido', quemado: 'Arroz pegado' },
  frijoles: { crudo: 'Frijoles secos', hervido: 'Frijoles hervidos', quemado: 'Frijoles pegados' },
};

export const NOMBRE_BEBIDA: Record<string, string> = Object.fromEntries(
  balanceJson.recetas.filter((r) => 'bebida' in r && r.bebida).map((r) => [(r as { bebida: string }).bebida, r.nombre]),
);

/** Nombre de un ingrediente de bar (fase 6). */
export function nombreBotellaItem(id: string): string {
  return (balanceJson.bar.ingredientes as Record<string, { nombre: string }>)[id]?.nombre ?? id;
}

export const NOMBRE_INGREDIENTE: Record<TipoIngrediente, string> = {
  carne: 'Carne',
  tomate: 'Tomate',
  lechuga: 'Lechuga',
  pan: 'Pan',
  queso: 'Queso',
  papa: 'Papa',
  platano: 'Plátano',
  pasta: 'Pasta',
  arroz: 'Arroz',
  frijoles: 'Frijoles',
};

export function nombreIngrediente(ing: Ingrediente): string {
  return ETIQUETAS[ing.tipo][ing.estado] ?? `${NOMBRE_INGREDIENTE[ing.tipo]} (${ing.estado})`;
}
