import type { Ingrediente, Objeto, Plato, Receta, TipoIngrediente } from './types';

export function nuevoIngrediente(tipo: TipoIngrediente): Ingrediente {
  return { clase: 'ingrediente', tipo, estado: 'crudo', corte: 0, coccion: 0 };
}

export function nuevoPlato(sucio = false): Plato {
  return { clase: 'plato', sucio, contenido: [] };
}

export function esCortable(objeto: Objeto | null): objeto is Ingrediente {
  return (
    objeto?.clase === 'ingrediente' &&
    objeto.estado === 'crudo' &&
    (objeto.tipo === 'tomate' || objeto.tipo === 'lechuga')
  );
}

/** Un ingrediente se puede poner en un plato cuando está listo para comer. */
export function esEmplatable(ingrediente: Ingrediente): boolean {
  switch (ingrediente.tipo) {
    case 'pan':
      return true;
    case 'carne':
      return ingrediente.estado === 'cocinado' || ingrediente.estado === 'quemado';
    case 'tomate':
    case 'lechuga':
      return ingrediente.estado === 'cortado';
  }
}

/** Intenta añadir el ingrediente al plato. Devuelve el motivo si no se puede. */
export function puedeEmplatar(plato: Plato, ingrediente: Ingrediente): string | null {
  if (plato.sucio) return 'El plato está sucio';
  if (!esEmplatable(ingrediente)) {
    if (ingrediente.tipo === 'carne') return 'La carne está cruda';
    return 'Hay que cortarlo primero';
  }
  if (plato.contenido.some((c) => c.tipo === ingrediente.tipo)) return 'Ya lleva ese ingrediente';
  if (plato.contenido.length >= 3) return 'El plato está lleno';
  return null;
}

/** Devuelve la receta cuyo conjunto de ingredientes coincide con el plato. */
export function recetaDelPlato(plato: Plato, recetas: Receta[]): Receta | null {
  if (plato.sucio || plato.contenido.length === 0) return null;
  const tipos = plato.contenido.map((c) => c.tipo).sort().join('+');
  return recetas.find((r) => r.componentes.map((c) => c.tipo).sort().join('+') === tipos) ?? null;
}

export function nombreObjeto(objeto: Objeto | null): string {
  if (!objeto) return '';
  if (objeto.clase === 'extintor') return 'Extintor';
  if (objeto.clase === 'plato') {
    if (objeto.sucio) return 'Plato sucio';
    if (objeto.contenido.length === 0) return 'Plato limpio';
    return `Plato con ${objeto.contenido.map((c) => nombreIngrediente(c).toLowerCase()).join(', ')}`;
  }
  return nombreIngrediente(objeto);
}

const ETIQUETAS: Record<TipoIngrediente, Partial<Record<Ingrediente['estado'], string>>> = {
  carne: { crudo: 'Carne cruda', cocinado: 'Carne a la plancha', quemado: 'Carne quemada' },
  tomate: { crudo: 'Tomate entero', cortado: 'Tomate cortado' },
  lechuga: { crudo: 'Lechuga entera', cortado: 'Lechuga cortada' },
  pan: { crudo: 'Pan' },
};

export function nombreIngrediente(ingrediente: Ingrediente): string {
  return ETIQUETAS[ingrediente.tipo][ingrediente.estado] ?? ingrediente.tipo;
}
