/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  frame: number;
  elapsed: number;
  score: number;
  targetScore: number;
  complete: boolean;
  player: {
    position: { x: number; y: number; z: number };
    speed: number;
  };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
  juego?: {
    fase: string;
    objetivo: string | null;
    enMano: string | null;
    dinero: number;
    dia: number;
    jornada: string;
    reputacion: number;
    panel: string | null;
    social?: string | null;
    stock: Record<string, number>;
    menu: { recetaId: string; precio: number }[];
    resumen: { dia: number; beneficio: number; cajaFinal: number; quiebra: boolean } | null;
    clientes: { id: number; fase: string; mesa: string | null; tipo: string; pedido: string[] }[];
    stats: Record<string, number>;
    resenas: number[];
    estaciones: Record<string, string | null>;
    zoom: number;
    licencias: string[];
    mejoras: Record<string, number>;
    decoracion: string[];
    ampliado: boolean;
    personal: { id: string; rol: string; x: number; z: number; texto: string; mano: string | null }[];
    mesas: number;
    editando: boolean;
    trabajo: { restaurante: string; rol: string; salario: number } | null;
    ciudad: {
      yo: string;
      cartera: number | null;
      objetivo: string | null;
      ficha: string | null;
      x: number;
      z: number;
      parcelas: { id: string; nombre: string; estado: string; parcela: number }[];
      paseantes: string[];
    } | null;
    red: {
      rol: string;
      visita: { terminado: boolean; pagado: number; pendiente: number | null; fase: string | null } | null;
      pago: { sueldo: number; atendidos: number } | null;
      yo: string;
      restaurante: string;
      codigo: string;
      fase: string;
      caido: boolean;
      socios: { nombre: string; fuera: boolean; x: number; z: number; mano: string | null; conectado: boolean }[];
    } | null;
    piezas: { id: string; x: number; z: number; movible: boolean }[];
  };
}

interface ThreeGameTestHooks {
  /** Re-seed the game RNG; all gameplay randomness must flow through it. */
  seed(value: number): void | Promise<void>;
  /** Acknowledge after setup/assets are ready; throw for unknown states. */
  setState(name: string): { state: string } | Promise<{ state: string }>;
  /** Stop simulation/state transitions immediately; keep rendering. Await optional synchronization. */
  setPausedForScreenshot(paused: boolean): void | Promise<void>;
  /** Stabilize ambient/idle visuals without requiring an unpaused simulation tick. */
  setReducedMotion(enabled: boolean): void | Promise<void>;
  /** Hide debug UI (lil-gui) before capturing. */
  hideDebugUi(hidden: boolean): void | Promise<void>;
  /** Solo pruebas: coloca al chef frente a una estación o mesa. */
  teleportFrente?(id: string): void;
  /** Solo pruebas: en la ciudad, ir a la puerta de un edificio (id de restaurante o trabajo:id). */
  ciudadIr?(id: string): void;
  aLaPuerta?(): void;
  /** Solo pruebas: hace entrar a un cliente con una receta concreta. */
  crearCliente?(recetas: string | string[], tipo?: string): { id: number; mesaId: string | null };
  /** Solo pruebas: termina el servicio y la gracia y muestra el cierre. */
  terminarDia?(): void;
  avisar?(texto: string, tipo: "urgente" | "info" | "logro", guardar?: boolean): void;
  pantalla?(x: number, z: number): { x: number; y: number };
  /** Solo pruebas: avanza la simulación sin esperar tiempo real. */
  avanzar?(segundos: number): void;
  /** Solo pruebas: desactiva las llegadas automáticas de clientes. */
  pararLlegadas?(): void;
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
}
