// Tipos de la simulación. Este módulo no depende de Three.js para que el
// servidor autoritativo (fase 3) pueda reutilizar las mismas reglas.

export type TipoIngrediente = 'carne' | 'tomate' | 'lechuga' | 'pan';
export type EstadoIngrediente = 'crudo' | 'cortado' | 'cocinado' | 'quemado';

export type Ingrediente = {
  clase: 'ingrediente';
  tipo: TipoIngrediente;
  estado: EstadoIngrediente;
  /** 0..1 progreso de corte (solo tomate/lechuga). */
  corte: number;
  /** Segundos acumulados en la plancha (solo carne). */
  coccion: number;
};

export type Plato = {
  clase: 'plato';
  sucio: boolean;
  contenido: Ingrediente[];
};

export type Extintor = { clase: 'extintor' };

export type Objeto = Ingrediente | Plato | Extintor;

export type TipoEstacion =
  | 'dispensador'
  | 'encimera'
  | 'tabla'
  | 'plancha'
  | 'fregadero'
  | 'platos'
  | 'extintor'
  | 'pase'
  | 'basura';

export type Estacion = {
  id: string;
  tipo: TipoEstacion;
  x: number;
  z: number;
  ingrediente?: TipoIngrediente;
  objeto: Objeto | null;
  /** Platos apilados (fregadero: sucios, platos: limpios). */
  pila: number;
  /** 0..1 progreso de la acción "usar" (fregar). */
  progreso: number;
  /** Plancha: segundos con la carne quemada; incendio cuando supera el límite. */
  segundosQuemado: number;
  enLlamas: boolean;
  /** 0..1 cuánto se ha apagado el fuego. */
  extincion: number;
  /** Extintor: si el armario lo tiene colgado. */
  tieneExtintor: boolean;
};

export type Mesa = {
  id: string;
  x: number;
  z: number;
  objeto: Plato | null;
  clienteId: number | null;
};

export type FaseCliente =
  | 'entrando'
  | 'cola'
  | 'yendoAMesa'
  | 'pidiendo'
  | 'esperandoComida'
  | 'comiendo'
  | 'esperandoCuenta'
  | 'saliendo'
  | 'fuera';

export type Cliente = {
  id: number;
  fase: FaseCliente;
  mesaId: string | null;
  x: number;
  z: number;
  ruta: { x: number; z: number }[];
  paciencia: number;
  pacienciaMax: number;
  recetaId: string;
  colorCamisa: number;
  pedidoEn: number;
  servidoEn: number;
  calidad: number;
  enfadado: boolean;
  comiendoRestante: number;
  platoQuemado: boolean;
};

export type Resena = {
  clienteId: number;
  estrellas: number;
  motivo: string;
};

export type EventoJuego =
  | { tipo: 'coger'; objeto: Objeto }
  | { tipo: 'soltar'; objeto: Objeto }
  | { tipo: 'emplatar'; objeto: Ingrediente }
  | { tipo: 'cortando' }
  | { tipo: 'cortado'; estacionId: string }
  | { tipo: 'fregando' }
  | { tipo: 'fregado' }
  | { tipo: 'cocinado'; estacionId: string }
  | { tipo: 'quemado'; estacionId: string }
  | { tipo: 'fuego'; estacionId: string }
  | { tipo: 'apagado'; estacionId: string }
  | { tipo: 'clienteLlega'; clienteId: number }
  | { tipo: 'pedidoTomado'; clienteId: number; recetaId: string }
  | { tipo: 'servido'; clienteId: number; calidad: number }
  | { tipo: 'platoEquivocado'; clienteId: number }
  | { tipo: 'cobrado'; clienteId: number; total: number; propina: number }
  | { tipo: 'enfadado'; clienteId: number }
  | { tipo: 'resena'; resena: Resena }
  | { tipo: 'invalido'; motivo: string }
  | { tipo: 'finJornada' };

export type Receta = {
  id: string;
  nombre: string;
  precio: number;
  componentes: { tipo: TipoIngrediente; estado: EstadoIngrediente }[];
};

export type Balance = typeof import('../config/balance.json');
export type Layout = typeof import('../config/layout.json');
