import type { Partida } from './Partida';
import type { TipoIngrediente } from './types';

/** Resultado de una acción de gestión: con mensaje de éxito para mostrar o con el motivo del fallo. */
export type ResultadoGestion = { ok: true; mensaje?: string } | { ok: false; motivo: string };

/** Acciones del panel de gestión y del modo edición que cambian la partida. */
export const ACCIONES_GESTION = [
  'comprar',
  'menu',
  'subir',
  'bajar',
  'licencia',
  'mejora',
  'decoracion',
  'ampliar',
  'barra',
  'contratar',
  'despedir',
  'mover',
  'restablecer',
] as const;

export type AccionGestion = (typeof ACCIONES_GESTION)[number];

export function esAccionGestion(a: string): a is AccionGestion {
  return (ACCIONES_GESTION as readonly string[]).includes(a);
}

function compra(r: { ok: true } | { ok: false; motivo: string }, mensaje?: string): ResultadoGestion {
  return r.ok ? { ok: true, mensaje } : { ok: false, motivo: r.motivo };
}

/**
 * Aplica una acción de gestión a la partida. Es la única puerta: la usan el
 * panel en una partida en solitario y el servidor en una partida en equipo.
 */
export function aplicarGestion(p: Partida, accion: string, valor: string): ResultadoGestion {
  switch (accion) {
    case 'comprar':
      return compra(p.comprar(valor as TipoIngrediente, 1));
    case 'menu':
      return p.alternarReceta(valor)
        ? { ok: true }
        : { ok: false, motivo: p.menuEditable ? 'El menú necesita al menos un plato' : 'El menú solo se cambia antes de abrir' };
    case 'subir':
    case 'bajar':
      return p.cambiarPrecio(valor, accion === 'subir' ? 1 : -1)
        ? { ok: true }
        : { ok: false, motivo: p.menuEditable ? 'Ese precio está en el límite' : 'Los precios solo se cambian antes de abrir' };
    case 'licencia':
      return compra(p.comprarLicencia(valor), 'Licencia comprada');
    case 'mejora':
      return compra(p.comprarMejora(valor), 'Mejora instalada');
    case 'decoracion':
      return compra(p.comprarDecoracion(valor), 'Decoración colocada');
    case 'ampliar':
      return compra(p.ampliar(), '¡Local ampliado!');
    case 'barra':
      return compra(p.comprarBarra(), '¡Barra de bar instalada! Esta noche abre el bar');
    case 'contratar':
      return compra(p.contratar(valor), 'Contratado: empieza ya');
    case 'despedir':
      return compra(p.despedir(valor), 'Despedido (se le paga el día)');
    case 'mover': {
      const [id, x, z] = valor.split('|');
      return compra(p.moverPieza(id, Number(x), Number(z)));
    }
    case 'restablecer':
      if (!p.gestionAbierta) return { ok: false, motivo: 'Los muebles se mueven durante la preparación' };
      p.restablecerColocacion();
      return { ok: true };
    default:
      return { ok: false, motivo: 'Acción desconocida' };
  }
}
