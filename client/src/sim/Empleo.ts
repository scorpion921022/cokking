import empleoJson from '../config/empleo.json';

/**
 * Fase 5 · Economía entre jugadores (GDD secciones 8, 13 y 16): reglas puras de
 * los contratos entre jugadores. Sin red ni disco: las usan la sala del
 * restaurante (sueldos al cierre) y el servidor (ofertas, tablón).
 */

export type RolJugador = 'cocinero' | 'camarero' | 'ayudante' | 'friegaplatos' | 'bartender';

export type ConfigEmpleo = {
  roles: RolJugador[];
  salarioMinimo: Record<RolJugador, number>;
  salarioMaximo: number;
  presenciaMinima: number;
  maxEmpleadosPorRestaurante: number;
  maxOfertasPublicas: number;
  horasOferta: number;
  horasInvitacion: number;
  diasValoracion: number;
};

export const EMPLEO = empleoJson as unknown as ConfigEmpleo;

export const NOMBRE_ROL: Record<RolJugador, string> = {
  cocinero: 'Cocinero',
  camarero: 'Camarero',
  ayudante: 'Ayudante de cocina',
  friegaplatos: 'Friegaplatos',
  bartender: 'Bartender',
};

/** Un jugador contratado en el restaurante de otro. */
export type Contrato = {
  cuenta: string;
  nombre: string;
  rol: RolJugador;
  /** Euros por día trabajado, pagados de la caja al cierre. */
  salario: number;
  desde: string;
  /** Días cobrados en este restaurante. */
  dias: number;
};

/** Lo que se paga (o no) a un empleado jugador al cerrar el día. */
export type PagoSueldo = { cuenta: string; nombre: string; rol: RolJugador; importe: number; presente: boolean; presencia: number };

export function esRolJugador(rol: unknown, cfg: ConfigEmpleo = EMPLEO): rol is RolJugador {
  return typeof rol === 'string' && (cfg.roles as string[]).includes(rol);
}

/** ¿Es válida una oferta? Devuelve el motivo si no (antiabuso: salario mínimo). */
export function motivoOferta(rol: unknown, salario: unknown, cfg: ConfigEmpleo = EMPLEO): string | null {
  if (!esRolJugador(rol, cfg)) return 'Elige un puesto';
  const s = Number(salario);
  if (!Number.isFinite(s) || Math.round(s) !== s) return 'El sueldo tiene que ser un número entero de euros';
  const min = cfg.salarioMinimo[rol];
  if (s < min) return `El sueldo mínimo de ${NOMBRE_ROL[rol].toLowerCase()} es ${min} € al día`;
  if (s > cfg.salarioMaximo) return `Como mucho ${cfg.salarioMaximo} € al día`;
  return null;
}

/**
 * Sueldos del día: cobra quien estuvo dentro al menos `presenciaMinima` del
 * servicio. `presencia` son segundos dentro del local durante el servicio y
 * `servicio` los segundos que duró.
 */
export function sueldosDelDia(contratos: Contrato[], presencia: ReadonlyMap<string, number>, servicio: number, cfg: ConfigEmpleo = EMPLEO): PagoSueldo[] {
  return contratos.map((c) => {
    const ratio = servicio > 0 ? Math.min(1, (presencia.get(c.cuenta.toLowerCase()) ?? 0) / servicio) : 0;
    const presente = ratio >= cfg.presenciaMinima;
    return { cuenta: c.cuenta, nombre: c.nombre, rol: c.rol, importe: presente ? c.salario : 0, presente, presencia: Math.round(ratio * 100) / 100 };
  });
}

/** Media de valoraciones (1–5) con una decimal, o null si no hay. */
export function media(valoraciones: number[] | undefined): number | null {
  if (!valoraciones?.length) return null;
  return Math.round((valoraciones.reduce((s, v) => s + v, 0) / valoraciones.length) * 10) / 10;
}

/** ¿Es una valoración válida? */
export function estrellasValidas(estrellas: unknown): estrellas is number {
  return Number.isInteger(estrellas) && (estrellas as number) >= 1 && (estrellas as number) <= 5;
}
