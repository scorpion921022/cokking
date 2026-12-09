// Tipos de la simulación. Este módulo no depende de Three.js para que el
// servidor autoritativo (fase 3) pueda reutilizar las mismas reglas.

export type TipoIngrediente =
  | 'carne'
  | 'tomate'
  | 'lechuga'
  | 'pan'
  | 'queso'
  | 'papa'
  | 'platano'
  | 'pasta'
  | 'arroz'
  | 'frijoles';

export type EstadoIngrediente = 'crudo' | 'cortado' | 'cocinado' | 'frito' | 'hervido' | 'quemado';

export const TIPOS_INGREDIENTE: TipoIngrediente[] = [
  'carne',
  'tomate',
  'lechuga',
  'pan',
  'queso',
  'papa',
  'platano',
  'pasta',
  'arroz',
  'frijoles',
];

export type Ingrediente = {
  clase: 'ingrediente';
  tipo: TipoIngrediente;
  estado: EstadoIngrediente;
  /** 0..1 progreso de corte. */
  corte: number;
  /** Segundos acumulados en la estación de cocción actual. */
  coccion: number;
  /** Último día en que se puede usar (para devolverlo al stock). */
  caduca?: number;
};

export type Plato = {
  clase: 'plato';
  sucio: boolean;
  contenido: Ingrediente[];
};

export type Extintor = { clase: 'extintor' };

/** Vaso o taza servido directamente desde la máquina de bebidas. */
export type Bebida = { clase: 'bebida'; tipo: string };

export type Objeto = Ingrediente | Plato | Extintor | Bebida;

export type TipoEstacion =
  | 'dispensador'
  | 'encimera'
  | 'tabla'
  | 'plancha'
  | 'freidora'
  | 'olla'
  | 'fregadero'
  | 'platos'
  | 'extintor'
  | 'pase'
  | 'basura'
  | 'bebidas';

export const ESTACIONES_COCCION: TipoEstacion[] = ['plancha', 'freidora', 'olla'];

export type Estacion = {
  id: string;
  tipo: TipoEstacion;
  nombre?: string;
  x: number;
  z: number;
  /** Dispensador: ingredientes que ofrece. */
  ingredientes: TipoIngrediente[];
  /** Dispensador: último ingrediente elegido (lo repite la tecla E). */
  seleccion: number;
  objeto: Objeto | null;
  /** Platos apilados (fregadero: sucios, platos: limpios). */
  pila: number;
  /** 0..1 progreso de la acción "usar" (fregar). */
  progreso: number;
  /** Estación de cocción: segundos con la comida quemada; incendio cuando supera el límite. */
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
  /** Platos sobre la mesa (servidos o sucios). */
  platos: Plato[];
  /** Bebidas servidas que siguen en la mesa. */
  bebidas: string[];
  clienteId: number | null;
  /** Puntos de paso de los clientes antes de llegar a la silla (mesas del fondo). */
  acceso: { x: number; z: number }[];
};

export type FaseCliente =
  | 'cola'
  | 'yendoAMesa'
  | 'pidiendo'
  | 'esperandoComida'
  | 'comiendo'
  | 'esperandoCuenta'
  | 'saliendo'
  | 'fuera';

export type TipoCliente = {
  id: string;
  nombre: string;
  peso: number;
  paciencia: number;
  pago: number;
  propina: number;
  comensales: number;
  desdeDia: number;
  reputacionMinima: number;
  calidadMinima: number;
  soloPrimeraParte: number;
  ambienteMinimo: number;
};

export type Cliente = {
  id: number;
  tipo: TipoCliente;
  fase: FaseCliente;
  mesaId: string | null;
  x: number;
  z: number;
  ruta: { x: number; z: number }[];
  paciencia: number;
  pacienciaMax: number;
  /** Multiplicador de paciencia del cliente (tipo y día). */
  factorPaciencia: number;
  /** Una receta por comensal. */
  pedido: string[];
  /** Calidad de cada plato servido, en el orden en que se sirvieron. */
  servidos: { recetaId: string; calidad: number; quemado: boolean }[];
  colorCamisa: number;
  colorPareja: number;
  pedidoEn: number;
  calidad: number;
  enfadado: boolean;
  comiendoRestante: number;
  /** Fase 4: nombre del jugador que come aquí como cliente (si lo es). */
  jugador?: string;
  /** Segundo de servicio en que se sentó (para las evidencias de su reseña). */
  sentadoEn?: number;
  /** Segundo en que tuvo todo lo pedido. */
  servidoEn?: number;
  /** Le llevaron algo que no había pedido. */
  equivocado?: boolean;
};

export type Resena = {
  clienteId: number;
  dia: number;
  estrellas: number;
  motivo: string;
  /** Fase 4: reseña de un jugador (su nombre) y las pruebas que la justifican. */
  jugador?: string;
  evidencias?: string[];
};

/** Lo que pasa en la jornada. `de` es la sesión del jugador en línea que lo provocó. */
export type EventoJuego = EventoBase & { de?: string };

type EventoBase =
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
  | { tipo: 'pedidoTomado'; clienteId: number; recetas: string[] }
  | { tipo: 'servido'; clienteId: number; calidad: number }
  | { tipo: 'platoEquivocado'; clienteId: number }
  | { tipo: 'cobrado'; clienteId: number; total: number; propina: number }
  | { tipo: 'enfadado'; clienteId: number }
  | { tipo: 'resena'; resena: Resena }
  | { tipo: 'resenaPendiente'; clienteId: number; jugador: string; estrellas: number; motivo: string; evidencias: string[]; minimo: number }
  | { tipo: 'sinStock'; ingrediente: TipoIngrediente }
  | { tipo: 'invalido'; motivo: string }
  | { tipo: 'abierto' }
  | { tipo: 'ultimosClientes' }
  | { tipo: 'finJornada' }
  | { tipo: 'trabajo'; empleadoId: string; accion: string };

export type Componente = { tipo: TipoIngrediente; estado: EstadoIngrediente };

export type Receta = {
  id: string;
  nombre: string;
  precio: number;
  componentes: Componente[];
  /** Si es una bebida: tipo de vaso que da la máquina. */
  bebida?: string;
  /** Coste por unidad de la bebida (se paga al servirla). */
  coste?: number;
};

export type RolEmpleado = 'camarero' | 'cocinero' | 'ayudante' | 'friegaplatos';

/** Empleado bot contratado (se guarda en la partida). */
export type Empleado = {
  id: string;
  nombre: string;
  rol: RolEmpleado;
  /** Multiplicador de velocidad al andar (≈0,75–1,25). */
  velocidad: number;
  /** Multiplicador de rapidez al trabajar (≈0,75–1,25). */
  destreza: number;
  salario: number;
  dias: number;
  /** Color de la ropa, para reconocerlo. */
  color: number;
};

export type Proceso = {
  estacion: string;
  tipo: TipoIngrediente;
  de: EstadoIngrediente;
  a: EstadoIngrediente;
  segundos: number;
  manual?: boolean;
  quemaTras?: number;
};

export type Balance = typeof import('../config/balance.json');
export type Layout = typeof import('../config/layout.json');

/** Un plato del menú del día con su precio final. */
export type PlatoMenu = { recetaId: string; factor: number };

/** Lote de stock: misma fecha de caducidad. */
export type Lote = { tipo: TipoIngrediente; cantidad: number; caduca: number };
