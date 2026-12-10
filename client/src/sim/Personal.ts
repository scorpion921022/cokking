import { procesoDeCorte, recetaDelPlato } from './items';
import { recetaDelCoctel } from './Bar';
import type { Actor, Restaurant } from './Restaurant';
import type { Empleado, Estacion, Mesa, Objeto, Plato, Proceso, Receta, RolEmpleado } from './types';

export type Punto = { x: number; z: number };

/** Distancia a la que un empleado se para si tiene a alguien delante. */
const DISTANCIA_PASO = 0.7;
const ANCHO_PASO = 0.5;
/** Segundos que espera antes de pasar igualmente (nadie se queda atascado). */
const ESPERA_MAXIMA = 2;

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
  /** Mesas, estaciones o tareas que este bot se ha reservado. */
  reservas: string[];
  espera: number;
  /** Segundos parado porque alguien le cierra el paso. */
  bloqueo: number;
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
        reservas: [],
        espera: 0,
        bloqueo: 0,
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
      b.reservas = [];
      b.texto = '';
    }
  }

  private abortar(b: Bot): void {
    b.plan = [];
    b.reservas = [];
    b.texto = '';
  }

  private empezar(b: Bot, plan: Paso[], reserva: string | string[] | null): void {
    b.plan = plan;
    b.reservas = reserva === null ? [] : Array.isArray(reserva) ? reserva : [reserva];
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

  /**
   * ¿Hay alguien justo delante? Cede el paso a los jugadores y a los empleados
   * anteriores de la lista (así dos bots nunca se esperan el uno al otro).
   * Si lleva demasiado rato parado, pasa igualmente para no atascarse.
   */
  private cerrado(b: Bot, dx: number, dz: number): boolean {
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) return false;
    const ux = dx / dist;
    const uz = dz / dist;
    const otros = [...this.r.jugadores, ...this.bots.slice(0, this.bots.indexOf(b)).filter((o) => o.andando || o.plan.length)];
    for (const o of otros) {
      const ox = o.x - b.x;
      const oz = o.z - b.z;
      const delante = ox * ux + oz * uz;
      if (delante <= 0 || delante > DISTANCIA_PASO) continue;
      const lateral = Math.abs(ox * uz - oz * ux);
      if (lateral < ANCHO_PASO) return true;
    }
    return false;
  }

  private andar(b: Bot, dt: number): void {
    const d0 = b.ruta[0];
    if (d0 && this.cerrado(b, d0.x - b.x, d0.z - b.z)) {
      b.bloqueo += dt;
      if (b.bloqueo < ESPERA_MAXIMA) {
        b.andando = false;
        return;
      }
    } else {
      b.bloqueo = 0;
    }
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

  /** Dónde se pone para atender una mesa. En la barra, el bartender va por detrás y el camarero por delante. */
  frenteMesa(m: Mesa, detrasDeLaBarra = false): Punto {
    if (m.barra) return detrasDeLaBarra ? { x: m.x, z: m.z - 0.9 } : { x: m.x + 0.75, z: m.z + 0.8 };
    return { x: m.x + 0.9, z: m.z };
  }

  /** ¿Hay un bartender en plantilla? Entonces la barra es cosa suya. */
  private get hayBartender(): boolean {
    return this.bots.some((o) => o.empleado.rol === 'bartender');
  }

  private descanso(rol: RolEmpleado, i: number): Punto {
    const d = (this.r.layout.nav.descansos as Record<string, Punto>)[rol] ?? this.r.layout.inicioJugador;
    return { x: d.x + (i % 2) * 0.6, z: d.z };
  }

  // ---------------------------------------------------------------------------
  // Decisiones

  private reservado(id: string, b: Bot): boolean {
    return this.bots.some((o) => o !== b && o.reservas.includes(id));
  }

  private planificar(b: Bot): void {
    if (b.mano) {
      this.deshacerse(b);
      return;
    }
    const plan =
      b.empleado.rol === 'camarero'
        ? this.planCamarero(b)
        : b.empleado.rol === 'cocinero'
          ? (this.planCocinar(b) ?? this.planCortar(b))
          : b.empleado.rol === 'ayudante'
          ? (this.planCortar(b) ?? this.planFregar(b))
          : b.empleado.rol === 'bartender'
            ? this.planBartender(b)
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
    else if (o.clase === 'coctel') destino = r.estaciones.find((e) => e.tipo === (o.pasos.length ? 'basura' : 'copas'));
    else destino = r.estaciones.find((e) => (e.tipo === 'pase' || e.tipo === 'encimera') && !e.objeto && !this.reservado(e.id, b));
    if (!destino) destino = r.estaciones.find((e) => e.tipo === 'basura');
    if (!destino) return;
    const lado = b.empleado.rol === 'camarero' ? 'comedor' : 'cocina';
    const id = destino.id;
    if (o.clase === 'coctel' && o.pasos.length) {
      // Se tira el cóctel y la copa vacía vuelve a su sitio en la siguiente decisión.
      this.empezar(b, [{ destino: this.frenteEstacion(destino, lado), texto: 'Tirando un cóctel', hacer: () => (r.interactuar(id), true) }], id);
      return;
    }
    this.empezar(b, [{ destino: this.frenteEstacion(destino, lado), texto: 'Recogiendo', hacer: () => (r.interactuar(id), b.mano === null) }], id);
  }

  private planCamarero(b: Bot): boolean {
    const r = this.r;
    const mesaDe = (id: string | null) => (id ? r.mesa(id) : undefined);
    // Con bartender, la barra no es cosa del camarero.
    const suya = (id: string | null) => !!id && !(this.hayBartender && mesaDe(id)?.barra);

    // 1. Cobrar y 2. tomar pedidos.
    for (const fase of ['esperandoCuenta', 'pidiendo'] as const) {
      const c = r.clientes.find((x) => x.fase === fase && suya(x.mesaId) && !this.reservado(x.mesaId!, b));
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
        (x) => x.fase === 'esperandoComida' && suya(x.mesaId) && !this.reservado(x.mesaId!, b) && r.pendientes(x).includes(receta.id),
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
    const bebidas = r.bebidasMaquina;
    if (maquina && bebidas.length) {
      for (const c of r.clientes) {
        if (c.fase !== 'esperandoComida' || !suya(c.mesaId)) continue;
        const ya = this.bots.filter((o) => o !== b && o.reservas.includes(`bebida-${c.id}`)).length;
        // Los cócteles no salen de la máquina.
        const pendiente = r
          .pendientes(c)
          .map((id) => r.receta(id))
          .filter((x) => x.bebida && !x.coctel)[ya];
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

  // ---------------------------------------------------------------------------
  // Bartender (fase 6)

  /**
   * Bartender: atiende la barra (nota, bebidas y cobro) y prepara los cócteles
   * pedidos en cualquier mesa con el mismo minijuego que el jugador: los
   * ingredientes en orden y agitar hasta el punto justo.
   */
  private planBartender(b: Bot): boolean {
    const r = this.r;
    const mesaDe = (id: string | null) => (id ? r.mesa(id) : undefined);

    // 1. Cobrar y tomar nota en la barra.
    for (const fase of ['esperandoCuenta', 'pidiendo'] as const) {
      const c = r.clientes.find((x) => x.fase === fase && mesaDe(x.mesaId)?.barra && !this.reservado(x.mesaId!, b));
      if (!c) continue;
      const mesa = mesaDe(c.mesaId)!;
      const texto = fase === 'pidiendo' ? 'Tomando nota en la barra' : 'Cobrando en la barra';
      this.empezar(b, [{ destino: this.frenteMesa(mesa, true), texto, hacer: () => (r.interactuar(mesa.id), true) }], mesa.id);
      return true;
    }

    // 2. Bebidas y cócteles pedidos: primero la barra, luego las mesas.
    const esperando = r.clientes
      .filter((c) => c.fase === 'esperandoComida' && c.mesaId)
      .sort((x, y) => Number(!!mesaDe(y.mesaId)?.barra) - Number(!!mesaDe(x.mesaId)?.barra));
    for (const c of esperando) {
      const mesa = mesaDe(c.mesaId)!;
      const ya = this.bots.filter((o) => o !== b && o.reservas.includes(`bar-${c.id}`)).length;
      // En la barra pone también lo de la máquina; en las mesas, solo los cócteles.
      const pendiente = r
        .pendientes(c)
        .map((id) => r.receta(id))
        .filter((x) => x.coctel || (mesa.barra && x.bebida))[ya];
      if (!pendiente) continue;
      const plan = pendiente.coctel ? this.pasosCoctel(b, pendiente) : this.pasosMaquina(b, pendiente);
      if (!plan) continue;
      const servir: Paso = {
        destino: this.frenteMesa(mesa, true),
        texto: `Sirviendo ${pendiente.nombre.toLowerCase()}`,
        hacer: () => (r.interactuar(mesa.id), b.mano === null),
      };
      this.empezar(b, [...plan.pasos, servir], [`bar-${c.id}`, ...plan.reservas]);
      return true;
    }
    return false;
  }

  private pasosMaquina(b: Bot, receta: Receta): { pasos: Paso[]; reservas: string[] } | null {
    const r = this.r;
    const maquina = r.estaciones.find((e) => e.tipo === 'bebidas');
    const indice = r.bebidasMaquina.indexOf(receta);
    if (!maquina || indice < 0) return null;
    const texto = `Sirviendo ${receta.nombre.toLowerCase()}`;
    return {
      pasos: [{ destino: this.frenteEstacion(maquina, 'cocina'), texto, hacer: () => (r.tomarDe(maquina.id, indice), b.mano?.clase === 'bebida') }],
      reservas: [],
    };
  }

  /** Copa, ingredientes en su orden y, si hace falta, coctelera o licuadora. */
  private pasosCoctel(b: Bot, receta: Receta): { pasos: Paso[]; reservas: string[] } | null {
    const r = this.r;
    const coctel = receta.coctel!;
    const copas = r.estaciones.find((e) => e.tipo === 'copas');
    if (!copas) return null;
    const texto = `Preparando ${receta.nombre.toLowerCase()}`;
    const pasos: Paso[] = [{ destino: this.frenteEstacion(copas, 'cocina'), texto, hacer: () => (r.interactuar(copas.id), b.mano?.clase === 'coctel') }];
    for (const ingrediente of coctel.pasos) {
      const echado = () => b.mano?.clase === 'coctel' && b.mano.pasos.includes(ingrediente);
      if (ingrediente === 'hielo') {
        const hielo = r.estaciones.find((e) => e.tipo === 'hielo');
        if (!hielo) return null;
        pasos.push({ destino: this.frenteEstacion(hielo, 'cocina'), texto, hacer: () => (r.interactuar(hielo.id), echado()) });
        continue;
      }
      const botellero = r.estaciones.find((e) => e.tipo === 'botellero' && e.botellas.includes(ingrediente));
      if (!botellero) return null;
      const indice = botellero.botellas.indexOf(ingrediente);
      pasos.push({ destino: this.frenteEstacion(botellero, 'cocina'), texto, hacer: () => (r.tomarDe(botellero.id, indice), echado()) });
    }
    const reservas: string[] = [];
    if (coctel.metodo !== 'directo') {
      const tipo = coctel.metodo === 'agitar' ? 'coctelera' : 'licuadora';
      const e = r.estaciones.find((x) => x.tipo === tipo && !x.objeto && !this.reservado(x.id, b));
      if (!e) return null;
      reservas.push(e.id);
      const donde = this.frenteEstacion(e, 'cocina');
      const objetivo = coctel.metodo === 'agitar' ? (r.cfgBar.agitadoIdeal[0] + r.cfgBar.agitadoIdeal[1]) / 2 : 1.05;
      pasos.push({ destino: donde, texto, hacer: () => (r.interactuar(e.id), b.mano === null && e.objeto?.clase === 'coctel') });
      pasos.push({
        destino: donde,
        texto: coctel.metodo === 'agitar' ? 'Agitando' : texto,
        mantener: (dt) => {
          const o = e.objeto;
          if (o?.clase !== 'coctel') return false;
          if (coctel.metodo === 'agitar') return o.agitado < objetivo && r.usar(e.id, dt);
          return o.licuado < objetivo;
        },
      });
      pasos.push({ destino: donde, texto, hacer: () => (r.interactuar(e.id), b.mano?.clase === 'coctel') });
    }
    pasos.push({
      destino: pasos[pasos.length - 1].destino,
      texto,
      hacer: () => b.mano?.clase === 'coctel' && recetaDelCoctel(b.mano, r.recetas)?.id === receta.id,
    });
    return { pasos, reservas };
  }

  /** Platos que faltan por preparar: pedidos pendientes menos lo que ya está hecho o en marcha. */
  porPreparar(b: Bot): string[] {
    const r = this.r;
    const faltan: string[] = [];
    for (const c of r.clientes) {
      if (c.fase !== 'esperandoComida') continue;
      for (const id of r.pendientes(c)) if (!r.receta(id).bebida) faltan.push(id);
    }
    const quitar = (id: string | undefined) => {
      const i = id ? faltan.indexOf(id) : -1;
      if (i >= 0) faltan.splice(i, 1);
    };
    const platos: Plato[] = [];
    for (const e of r.estaciones) if (e.objeto?.clase === 'plato') platos.push(e.objeto);
    for (const a of [r.jugador, ...r.otrosActores]) if (a.mano?.clase === 'plato') platos.push(a.mano);
    for (const o of this.bots) if (o.mano?.clase === 'plato') platos.push(o.mano);
    for (const p of platos) quitar(recetaDelPlato(p, r.recetas)?.id);
    for (const o of this.bots) {
      if (o === b) continue;
      for (const res of o.reservas) if (res.startsWith('cocina:')) quitar(res.slice(7));
    }
    return faltan;
  }

  /** Procesos para llevar un ingrediente de crudo al estado pedido (p. ej. papa: cortar y freír). */
  private cadena(tipo: string, estado: string): Proceso[] | null {
    const r = this.r;
    const camino: Proceso[] = [];
    let actual = estado;
    for (let i = 0; i < 4 && actual !== 'crudo'; i += 1) {
      const p = r.procesos.find((x) => x.tipo === tipo && x.a === actual);
      if (!p) return null;
      camino.unshift(p);
      actual = p.de;
    }
    return actual === 'crudo' ? camino : null;
  }

  /** Cocinero: prepara entero un plato pedido y lo deja en el pase. */
  private planCocinar(b: Bot): boolean {
    const r = this.r;
    const libre = (e: Estacion) => !e.objeto && !e.enLlamas && !this.reservado(e.id, b);
    const platos = r.estaciones.find((e) => e.tipo === 'platos');
    const pase = r.estaciones.find((e) => e.tipo === 'pase' && libre(e));
    if (!platos || platos.pila <= 0 || !pase) return false;

    for (const recetaId of this.porPreparar(b)) {
      const receta = r.receta(recetaId);
      // ¿Hay stock y estaciones para todo?
      const necesita = new Map<string, number>();
      for (const c of receta.componentes) necesita.set(c.tipo, (necesita.get(c.tipo) ?? 0) + 1);
      if ([...necesita].some(([tipo, n]) => r.ctx.inventario.cantidad(tipo as never) < n)) continue;
      const cadenas = receta.componentes.map((c) => this.cadena(c.tipo, c.estado));
      if (cadenas.some((x) => x === null)) continue;
      const estaciones = new Map<string, Estacion>();
      let falta = false;
      for (const p of cadenas.flat() as Proceso[]) {
        if (estaciones.has(p.estacion)) continue;
        const e = r.estaciones.find((x) => x.tipo === p.estacion && libre(x));
        if (!e) {
          falta = true;
          break;
        }
        estaciones.set(p.estacion, e);
      }
      if (falta) continue;

      const nombre = receta.nombre.toLowerCase();
      const texto = `Cocinando ${nombre}`;
      const plan: Paso[] = [
        { destino: this.frenteEstacion(platos, 'cocina'), texto, hacer: () => (r.interactuar(platos.id), b.mano?.clase === 'plato') },
        { destino: this.frenteEstacion(pase, 'cocina'), texto, hacer: () => (r.interactuar(pase.id), b.mano === null) },
      ];
      // Primero lo que tarda más en el fuego.
      const orden = receta.componentes
        .map((c, i) => ({ c, cadena: cadenas[i]! }))
        .sort((x, y) => y.cadena.reduce((t, p) => t + p.segundos, 0) - x.cadena.reduce((t, p) => t + p.segundos, 0));
      for (const { c, cadena } of orden) {
        const dispensador = r.estaciones.find((e) => e.tipo === 'dispensador' && e.ingredientes.includes(c.tipo as never));
        if (!dispensador) {
          falta = true;
          break;
        }
        const indice = dispensador.ingredientes.indexOf(c.tipo as never);
        plan.push({
          destino: this.frenteEstacion(dispensador, 'cocina'),
          texto,
          hacer: () => (r.tomarDe(dispensador.id, indice), b.mano?.clase === 'ingrediente' && b.mano.tipo === c.tipo),
        });
        for (const p of cadena) {
          const e = estaciones.get(p.estacion)!;
          const donde = this.frenteEstacion(e, 'cocina');
          plan.push({ destino: donde, texto, hacer: () => (r.interactuar(e.id), b.mano === null && e.objeto !== null) });
          if (p.manual) {
            plan.push({ destino: donde, texto: `Cortando ${c.tipo}`, mantener: (dt) => r.usar(e.id, dt) });
          } else {
            plan.push({
              destino: donde,
              texto,
              mantener: () => e.objeto?.clase === 'ingrediente' && e.objeto.estado === p.de && !e.enLlamas,
            });
          }
          plan.push({
            destino: donde,
            texto,
            hacer: () => (r.interactuar(e.id), b.mano?.clase === 'ingrediente' && b.mano.estado === p.a),
          });
        }
        plan.push({ destino: this.frenteEstacion(pase, 'cocina'), texto, hacer: () => (r.interactuar(pase.id), b.mano === null) });
      }
      if (falta) continue;
      this.empezar(b, plan, [`cocina:${recetaId}`, pase.id, ...[...estaciones.values()].map((e) => e.id)]);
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
