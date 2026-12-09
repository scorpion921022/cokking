import { procesoDeCorte, recetaDelPlato } from './items';
import type { Actor, Restaurant } from './Restaurant';
import type { Empleado, Estacion, Mesa, Objeto, RolEmpleado } from './types';

export type Punto = { x: number; z: number };

/** Un paso de un plan: ir a un sitio y hacer algo allí. */
type Paso = {
  destino: Punto;
  /** Qué hace al llegar; devuelve false si no pudo (se aborta el plan). */
  hacer?: () => boolean;
  /** Acción continua (cortar, fregar): se repite mientras devuelva true. */
  mantener?: (dt: number) => boolean;
  /** Lo que el bot está haciendo, para mostrarlo. */
  texto: string;
};

/** Empleado en el local durante la jornada. */
export type Bot = Actor & {
  bot: true;
  empleado: Empleado;
  x: number;
  z: number;
  rumbo: number;
  ruta: Punto[];
  plan: Paso[];
  /** Mesa, estación o plato que este bot se ha reservado. */
  reserva: string | null;
  espera: number;
  trabajando: boolean;
  andando: boolean;
  texto: string;
};

/**
 * Personal bot (GDD sección 8). Cada empleado decide su siguiente tarea cuando
 * termina la anterior y actúa con las mismas reglas que el jugador
 * (Restaurant.como), así que no puede hacer nada que el jugador no pueda.
 */
export class Plantilla {
  readonly bots: Bot[] = [];

  constructor(private readonly r: Restaurant) {
    this.sincronizar();
  }

  /** Crea o retira bots según la lista de empleados de la partida. */
  sincronizar(): void {
    const personal = this.r.ctx.personal ?? [];
    for (let i = this.bots.length - 1; i >= 0; i -= 1) {
      if (!personal.some((e) => e.id === this.bots[i].empleado.id)) this.bots.splice(i, 1);
    }
    for (const empleado of personal) {
      if (this.bots.some((b) => b.empleado.id === empleado.id)) continue;
      const inicio = this.descanso(empleado.rol, this.bots.length);
      this.bots.push({
        bot: true,
        mano: null,
        empleado,
        x: inicio.x,
        z: inicio.z,
        rumbo: 0,
        ruta: [],
        plan: [],
        reserva: null,
        espera: 0,
        trabajando: false,
        andando: false,
        texto: '',
      });
    }
  }

  update(dt: number): void {
    if (this.r.terminada) return;
    for (const b of this.bots) this.actualizar(b, dt);
  }

  private actualizar(b: Bot, dt: number): void {
    b.trabajando = false;
    b.andando = false;
    if (b.ruta.length) {
      b.andando = true;
      this.andar(b, dt);
      if (!b.ruta.length && b.plan.length) this.mirar(b);
      return;
    }
    const paso = b.plan[0];
    if (!paso) {
      this.planificar(b);
      return;
    }
    if (b.espera > 0) {
      b.espera -= dt;
      return;
    }
    const destreza = b.empleado.destreza;
    if (paso.mantener) {
      const sigue = this.r.como(b, () => paso.mantener!(dt * destreza));
      b.trabajando = sigue;
      if (!sigue) this.siguiente(b);
      return;
    }
    const ok = paso.hacer ? this.r.como(b, paso.hacer) : true;
    if (!ok) {
      this.abortar(b);
      return;
    }
    this.siguiente(b);
  }

  private siguiente(b: Bot): void {
    b.plan.shift();
    const otro = b.plan[0];
    if (otro) this.ir(b, otro);
    else {
      b.reserva = null;
      b.texto = '';
    }
  }

  private abortar(b: Bot): void {
    b.plan = [];
    b.reserva = null;
    b.texto = '';
  }

  private empezar(b: Bot, plan: Paso[], reserva: string | null): void {
    b.plan = plan;
    b.reserva = reserva;
    this.ir(b, plan[0]);
  }

  private ir(b: Bot, paso: Paso): void {
    b.texto = paso.texto;
    b.ruta = this.ruta({ x: b.x, z: b.z }, paso.destino);
    b.espera = this.r.balance.personal.segundosAccion / b.empleado.destreza;
  }

  /** Al llegar, se gira hacia la estación o mesa más cercana. */
  private mirar(b: Bot): void {
    let mejor: Punto | null = null;
    let d = 1.4;
    for (const o of [...this.r.estaciones, ...this.r.mesas]) {
      const dist = Math.hypot(o.x - b.x, o.z - b.z);
      if (dist < d) {
        d = dist;
        mejor = o;
      }
    }
    if (mejor) b.rumbo = Math.atan2(mejor.x - b.x, mejor.z - b.z);
  }

  private andar(b: Bot, dt: number): void {
    let paso = this.r.balance.personal.velocidadAndar * b.empleado.velocidad * dt;
    while (b.ruta.length > 0 && paso > 0) {
      const d = b.ruta[0];
      const dx = d.x - b.x;
      const dz = d.z - b.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-6) b.rumbo = Math.atan2(dx, dz);
      if (dist <= paso) {
        b.x = d.x;
        b.z = d.z;
        paso -= dist;
        b.ruta.shift();
      } else {
        b.x += (dx / dist) * paso;
        b.z += (dz / dist) * paso;
        paso = 0;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Navegación: pasillo de cocina, pasillo del comedor y dos pasos entre ellos.

  private enCocina(p: Punto): boolean {
    const nav = this.r.layout.nav;
    return p.z < nav.limiteCocinaZ && p.x > this.r.layout.sala.minX;
  }

  ruta(desde: Punto, hasta: Punto): Punto[] {
    const nav = this.r.layout.nav;
    const a = this.enCocina(desde);
    const b = this.enCocina(hasta);
    const z1 = a ? nav.pasilloCocinaZ : nav.pasilloComedorZ;
    const z2 = b ? nav.pasilloCocinaZ : nav.pasilloComedorZ;
    const puntos: Punto[] = [{ x: desde.x, z: z1 }];
    if (a !== b) {
      const media = (desde.x + hasta.x) / 2;
      const paso = nav.pasos.reduce((m, x) => (Math.abs(x - media) < Math.abs(m - media) ? x : m), nav.pasos[0]);
      puntos.push({ x: paso, z: z1 }, { x: paso, z: z2 });
    }
    puntos.push({ x: hasta.x, z: z2 }, hasta);
    // Quita puntos repetidos para no girar en el sitio.
    return puntos.filter((p, i) => i === 0 ? Math.hypot(p.x - desde.x, p.z - desde.z) > 0.01 : Math.hypot(p.x - puntos[i - 1].x, p.z - puntos[i - 1].z) > 0.01);
  }

  /** Dónde se pone un empleado para usar una estación. */
  frenteEstacion(e: Estacion, lado: 'cocina' | 'comedor'): Punto {
    const nav = this.r.layout.nav;
    if (e.z < nav.limiteCocinaZ - 1) return { x: e.x, z: e.z + 0.95 };
    return lado === 'comedor' ? { x: e.x, z: e.z + 0.95 } : { x: e.x, z: e.z - 0.9 };
  }

  frenteMesa(m: Mesa): Punto {
    return { x: m.x + 0.9, z: m.z };
  }

  private descanso(rol: RolEmpleado, i: number): Punto {
    const d = (this.r.layout.nav.descansos as Record<string, Punto>)[rol];
    return { x: d.x + (i % 2) * 0.6, z: d.z };
  }

  // ---------------------------------------------------------------------------
  // Decisiones

  private reservado(id: string, b: Bot): boolean {
    return this.bots.some((o) => o !== b && o.reserva === id);
  }

  private planificar(b: Bot): void {
    if (b.mano) {
      this.deshacerse(b);
      return;
    }
    const plan =
      b.empleado.rol === 'camarero'
        ? this.planCamarero(b)
        : b.empleado.rol === 'ayudante'
          ? (this.planCortar(b) ?? this.planFregar(b))
          : this.planFregar(b);
    if (plan) return;
    // Nada que hacer: volver a su sitio de descanso.
    const casa = this.descanso(b.empleado.rol, this.bots.indexOf(b));
    if (Math.hypot(casa.x - b.x, casa.z - b.z) > 0.2) this.empezar(b, [{ destino: casa, texto: '' }], null);
  }

  /** Si se quedó con algo en las manos (p. ej. el cliente se fue), lo deja en su sitio. */
  private deshacerse(b: Bot): void {
    const o = b.mano!;
    const r = this.r;
    let destino: Estacion | undefined;
    if (o.clase === 'plato' && o.sucio) destino = r.estaciones.find((e) => e.tipo === 'fregadero');
    else if (o.clase === 'bebida') destino = r.estaciones.find((e) => e.tipo === 'bebidas');
    else destino = r.estaciones.find((e) => (e.tipo === 'pase' || e.tipo === 'encimera') && !e.objeto && !this.reservado(e.id, b));
    if (!destino) destino = r.estaciones.find((e) => e.tipo === 'basura');
    if (!destino) return;
    const lado = b.empleado.rol === 'camarero' ? 'comedor' : 'cocina';
    const id = destino.id;
    this.empezar(b, [{ destino: this.frenteEstacion(destino, lado), texto: 'Recogiendo', hacer: () => (r.interactuar(id), b.mano === null) }], id);
  }

  private planCamarero(b: Bot): boolean {
    const r = this.r;
    const mesaDe = (id: string | null) => (id ? r.mesa(id) : undefined);

    // 1. Cobrar y 2. tomar pedidos.
    for (const fase of ['esperandoCuenta', 'pidiendo'] as const) {
      const c = r.clientes.find((x) => x.fase === fase && x.mesaId && !this.reservado(x.mesaId, b));
      if (!c) continue;
      const mesa = mesaDe(c.mesaId)!;
      const texto = fase === 'pidiendo' ? 'Tomando nota' : 'Cobrando';
      this.empezar(b, [{ destino: this.frenteMesa(mesa), texto, hacer: () => (r.interactuar(mesa.id), true) }], mesa.id);
      return true;
    }

    // 3. Llevar a la mesa los platos listos del pase.
    for (const pase of r.estaciones.filter((e) => e.tipo === 'pase')) {
      if (pase.objeto?.clase !== 'plato' || this.reservado(pase.id, b)) continue;
      const receta = recetaDelPlato(pase.objeto, r.recetas);
      if (!receta) continue;
      const c = r.clientes.find(
        (x) => x.fase === 'esperandoComida' && x.mesaId && !this.reservado(x.mesaId, b) && r.pendientes(x).includes(receta.id),
      );
      if (!c) continue;
      const mesa = mesaDe(c.mesaId)!;
      this.empezar(
        b,
        [
          {
            destino: this.frenteEstacion(pase, 'comedor'),
            texto: `Llevando ${receta.nombre.toLowerCase()}`,
            hacer: () => {
              r.interactuar(pase.id);
              return b.mano?.clase === 'plato' && recetaDelPlato(b.mano, r.recetas)?.id === receta.id;
            },
          },
          { destino: this.frenteMesa(mesa), texto: `Sirviendo ${receta.nombre.toLowerCase()}`, hacer: () => (r.interactuar(mesa.id), b.mano === null) },
        ],
        pase.id,
      );
      return true;
    }

    // 4. Bebidas pedidas.
    const maquina = r.estaciones.find((e) => e.tipo === 'bebidas');
    const bebidas = r.bebidasMenu;
    if (maquina && bebidas.length) {
      for (const c of r.clientes) {
        if (c.fase !== 'esperandoComida' || !c.mesaId) continue;
        const ya = this.bots.filter((o) => o !== b && o.reserva === `bebida-${c.id}`).length;
        const pendiente = r
          .pendientes(c)
          .map((id) => r.receta(id))
          .filter((x) => x.bebida)[ya];
        if (!pendiente) continue;
        const mesa = mesaDe(c.mesaId)!;
        const indice = bebidas.indexOf(pendiente);
        this.empezar(
          b,
          [
            {
              destino: this.frenteEstacion(maquina, 'comedor'),
              texto: `Sirviendo ${pendiente.nombre.toLowerCase()}`,
              hacer: () => (r.tomarDe(maquina.id, indice), b.mano?.clase === 'bebida'),
            },
            { destino: this.frenteMesa(mesa), texto: `Sirviendo ${pendiente.nombre.toLowerCase()}`, hacer: () => (r.interactuar(mesa.id), b.mano === null) },
          ],
          `bebida-${c.id}`,
        );
        return true;
      }
    }

    // 5. Recoger platos sucios de mesas libres y llevarlos al fregadero.
    const fregadero = r.estaciones.find((e) => e.tipo === 'fregadero');
    const sucia = r.mesas.find((m) => m.clienteId === null && m.platos.length > 0 && !this.reservado(m.id, b));
    if (sucia && fregadero) {
      this.empezar(
        b,
        [
          { destino: this.frenteMesa(sucia), texto: 'Recogiendo la mesa', hacer: () => (r.interactuar(sucia.id), b.mano !== null) },
          { destino: this.frenteEstacion(fregadero, 'cocina'), texto: 'Al fregadero', hacer: () => (r.interactuar(fregadero.id), b.mano === null) },
        ],
        sucia.id,
      );
      return true;
    }
    return false;
  }

  private planCortar(b: Bot): boolean {
    const r = this.r;
    const tabla = r.estaciones.find((e) => e.tipo === 'tabla' && procesoDeCorte(e.objeto, r.procesos) && !this.reservado(e.id, b));
    if (!tabla) return false;
    const nombre = (tabla.objeto as Objeto & { tipo: string }).tipo;
    this.empezar(
      b,
      [{ destino: this.frenteEstacion(tabla, 'cocina'), texto: `Cortando ${nombre}`, mantener: (dt) => r.usar(tabla.id, dt) }],
      tabla.id,
    );
    return true;
  }

  private planFregar(b: Bot): boolean {
    const r = this.r;
    const f = r.estaciones.find((e) => e.tipo === 'fregadero');
    if (!f || f.pila <= 0 || this.reservado(f.id, b)) return false;
    this.empezar(b, [{ destino: this.frenteEstacion(f, 'cocina'), texto: 'Fregando', mantener: (dt) => r.usar(f.id, dt) }], f.id);
    return true;
  }
}
