import {
  esCortable,
  nuevoIngrediente,
  nuevoPlato,
  puedeEmplatar,
  recetaDelPlato,
} from './items';
import type {
  Balance,
  Cliente,
  Estacion,
  EventoJuego,
  Ingrediente,
  Layout,
  Mesa,
  Objeto,
  Receta,
  Resena,
  TipoEstacion,
  TipoIngrediente,
} from './types';

export type Estadisticas = {
  atendidos: number;
  perdidos: number;
  ingresos: number;
  propinas: number;
  platosQuemados: number;
  incendios: number;
};

const COLORES_CAMISA = [0x3f7fbf, 0xc44d58, 0x5a9e6f, 0xe0a13a, 0x8a5bb5, 0x2f9c9c, 0xd16b9e, 0x6b6b6b];

/**
 * Simulación de una jornada en un restaurante. Determinista dado el mismo RNG y
 * la misma secuencia de llamadas: la capa visual solo lee el estado y envía
 * intenciones (interactuar, usar).
 */
export class Restaurant {
  readonly estaciones: Estacion[];
  readonly mesas: Mesa[];
  readonly clientes: Cliente[] = [];
  readonly recetas: Receta[];
  readonly resenas: Resena[] = [];
  readonly stats: Estadisticas = {
    atendidos: 0,
    perdidos: 0,
    ingresos: 0,
    propinas: 0,
    platosQuemados: 0,
    incendios: 0,
  };

  enMano: Objeto | null = null;
  dinero = 0;
  tiempo = 0;
  terminada = false;

  private eventos: EventoJuego[] = [];
  private siguienteCliente: number;
  private siguienteId = 1;

  constructor(
    readonly balance: Balance,
    readonly layout: Layout,
    private rng: () => number,
  ) {
    this.recetas = balance.recetas as Receta[];
    this.estaciones = layout.estaciones.map((e) => ({
      id: e.id,
      tipo: e.tipo as TipoEstacion,
      x: e.x,
      z: e.z,
      ingrediente: (e as { ingrediente?: TipoIngrediente }).ingrediente,
      objeto: null,
      pila: e.tipo === 'platos' ? balance.estaciones.platosLimpiosIniciales : 0,
      progreso: 0,
      segundosQuemado: 0,
      enLlamas: false,
      extincion: 0,
      tieneExtintor: e.tipo === 'extintor',
    }));
    this.mesas = layout.mesas.map((m) => ({ id: m.id, x: m.x, z: m.z, objeto: null, clienteId: null }));
    this.siguienteCliente = balance.jornada.primerClienteSegundos;
  }

  get duracion(): number {
    return this.balance.jornada.duracionSegundos;
  }

  get reputacion(): number {
    if (this.resenas.length === 0) return 0;
    // Las reseñas recientes pesan más (GDD sección 6).
    let suma = 0;
    let pesos = 0;
    this.resenas.forEach((r, i) => {
      const peso = 1 + i / this.resenas.length;
      suma += r.estrellas * peso;
      pesos += peso;
    });
    return suma / pesos;
  }

  estacion(id: string): Estacion | undefined {
    return this.estaciones.find((e) => e.id === id);
  }

  mesa(id: string): Mesa | undefined {
    return this.mesas.find((m) => m.id === id);
  }

  cliente(id: number | null): Cliente | undefined {
    return id === null ? undefined : this.clientes.find((c) => c.id === id);
  }

  sacarEventos(): EventoJuego[] {
    const salida = this.eventos;
    this.eventos = [];
    return salida;
  }

  // ---------------------------------------------------------------------------
  // Intenciones del jugador

  /** Tecla E: coger, soltar, combinar, tomar pedido, servir o cobrar. */
  interactuar(id: string): void {
    if (this.terminada) return;
    const estacion = this.estacion(id);
    if (estacion) {
      this.interactuarEstacion(estacion);
      return;
    }
    const mesa = this.mesa(id);
    if (mesa) this.interactuarMesa(mesa);
  }

  /** Tecla Espacio mantenida: cortar, fregar o apagar fuego. Devuelve si hubo progreso. */
  usar(id: string, dt: number): boolean {
    if (this.terminada) return false;
    const e = this.estacion(id);
    if (!e) return false;
    const cfg = this.balance.estaciones;

    if (e.enLlamas) {
      if (this.enMano?.clase !== 'extintor') return false;
      e.extincion += dt / cfg.segundosApagarFuego;
      if (e.extincion >= 1) {
        e.enLlamas = false;
        e.extincion = 0;
        e.objeto = null;
        e.segundosQuemado = 0;
        this.emitir({ tipo: 'apagado', estacionId: e.id });
      }
      return true;
    }

    if (e.tipo === 'tabla' && esCortable(e.objeto)) {
      const ing = e.objeto;
      ing.corte = Math.min(1, ing.corte + dt / cfg.segundosCortar);
      this.emitir({ tipo: 'cortando' });
      if (ing.corte >= 1) {
        ing.estado = 'cortado';
        this.emitir({ tipo: 'cortado', estacionId: e.id });
      }
      return true;
    }

    if (e.tipo === 'fregadero' && e.pila > 0 && this.enMano === null) {
      e.progreso += dt / cfg.segundosFregar;
      this.emitir({ tipo: 'fregando' });
      if (e.progreso >= 1) {
        e.progreso = 0;
        e.pila -= 1;
        const rack = this.estaciones.find((s) => s.tipo === 'platos');
        if (rack) rack.pila += 1;
        this.emitir({ tipo: 'fregado' });
      }
      return true;
    }
    return false;
  }

  private interactuarEstacion(e: Estacion): void {
    const mano = this.enMano;

    if (e.enLlamas) {
      this.invalido('¡Está ardiendo! Usa el extintor');
      return;
    }

    switch (e.tipo) {
      case 'dispensador': {
        const tipo = e.ingrediente!;
        if (mano === null) {
          this.tomar(nuevoIngrediente(tipo));
        } else if (mano.clase === 'ingrediente' && mano.tipo === tipo && mano.estado === 'crudo') {
          this.enMano = null; // devolverlo a la nevera
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else if (mano.clase === 'plato') {
          this.emplatar(mano, nuevoIngrediente(tipo));
        } else {
          this.invalido('Tienes las manos ocupadas');
        }
        return;
      }

      case 'platos': {
        if (mano === null) {
          if (e.pila <= 0) {
            this.invalido('No quedan platos limpios: friega');
            return;
          }
          e.pila -= 1;
          this.tomar(nuevoPlato());
        } else if (mano.clase === 'plato' && !mano.sucio && mano.contenido.length === 0) {
          e.pila += 1;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else {
          this.invalido('Aquí solo van platos limpios vacíos');
        }
        return;
      }

      case 'fregadero': {
        if (mano?.clase === 'plato' && mano.sucio) {
          e.pila += 1;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else if (mano === null) {
          this.invalido(e.pila > 0 ? 'Mantén Espacio para fregar' : 'No hay platos sucios');
        } else {
          this.invalido('En el fregadero solo van platos sucios');
        }
        return;
      }

      case 'extintor': {
        if (mano === null && e.tieneExtintor) {
          e.tieneExtintor = false;
          this.tomar({ clase: 'extintor' });
        } else if (mano?.clase === 'extintor') {
          e.tieneExtintor = true;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else {
          this.invalido('Tienes las manos ocupadas');
        }
        return;
      }

      case 'basura': {
        if (mano === null) return;
        if (mano.clase === 'ingrediente') {
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else if (mano.clase === 'plato' && !mano.sucio && mano.contenido.length > 0) {
          mano.contenido = [];
          this.emitir({ tipo: 'soltar', objeto: mano });
        } else {
          this.invalido('Eso no va a la basura');
        }
        return;
      }

      case 'plancha': {
        if (mano?.clase === 'ingrediente') {
          if (mano.tipo !== 'carne') {
            this.invalido('En la plancha solo va la carne');
            return;
          }
          if (e.objeto) {
            this.invalido('La plancha está ocupada');
            return;
          }
          e.objeto = mano;
          this.enMano = null;
          this.emitir({ tipo: 'soltar', objeto: mano });
          return;
        }
        // Sin carne en mano se comporta como una superficie más (coger / emplatar).
        this.superficie(e);
        return;
      }

      case 'encimera':
      case 'tabla':
      case 'pase':
        this.superficie(e);
        return;
    }
  }

  /** Reglas comunes de dejar, coger y combinar sobre una superficie. */
  private superficie(e: Estacion): void {
    const mano = this.enMano;
    const sobre = e.objeto;

    if (mano === null) {
      if (!sobre) return;
      e.objeto = null;
      this.tomar(sobre);
      return;
    }

    if (sobre === null) {
      if (mano.clase === 'extintor') {
        this.invalido('Devuelve el extintor a su armario');
        return;
      }
      e.objeto = mano;
      this.enMano = null;
      this.emitir({ tipo: 'soltar', objeto: mano });
      return;
    }

    // Combinar: plato en mano + ingrediente sobre la estación, o al revés.
    if (mano.clase === 'plato' && sobre.clase === 'ingrediente') {
      if (this.emplatar(mano, sobre)) e.objeto = null;
      return;
    }
    if (mano.clase === 'ingrediente' && sobre.clase === 'plato') {
      if (this.emplatar(sobre, mano)) this.enMano = null;
      return;
    }
    this.invalido('Ahí ya hay algo');
  }

  private emplatar(plato: Extract<Objeto, { clase: 'plato' }>, ing: Ingrediente): boolean {
    const motivo = puedeEmplatar(plato, ing);
    if (motivo) {
      this.invalido(motivo);
      return false;
    }
    plato.contenido.push(ing);
    this.emitir({ tipo: 'emplatar', objeto: ing });
    return true;
  }

  private interactuarMesa(mesa: Mesa): void {
    const cliente = this.cliente(mesa.clienteId);
    const mano = this.enMano;

    if (!cliente) {
      // Mesa vacía: recoger el plato sucio que dejó el cliente anterior.
      if (mesa.objeto && mano === null) {
        this.tomar(mesa.objeto);
        mesa.objeto = null;
      } else if (mesa.objeto) {
        this.invalido('Tienes las manos ocupadas');
      }
      return;
    }

    switch (cliente.fase) {
      case 'pidiendo':
        cliente.fase = 'esperandoComida';
        cliente.pacienciaMax = this.balance.clientes.paciencia.comida;
        cliente.paciencia = cliente.pacienciaMax;
        cliente.pedidoEn = this.tiempo;
        this.emitir({ tipo: 'pedidoTomado', clienteId: cliente.id, recetaId: cliente.recetaId });
        return;

      case 'esperandoComida': {
        if (mano?.clase !== 'plato') {
          this.invalido('Trae el plato que ha pedido');
          return;
        }
        const receta = recetaDelPlato(mano, this.recetas);
        if (!receta || receta.id !== cliente.recetaId) {
          this.emitir({ tipo: 'platoEquivocado', clienteId: cliente.id });
          this.invalido('Ese no es el plato que pidió');
          return;
        }
        cliente.calidad = this.calcularCalidad(receta, mano, this.tiempo - cliente.pedidoEn);
        cliente.servidoEn = this.tiempo;
        cliente.platoQuemado = mano.contenido.some((c) => c.estado === 'quemado');
        cliente.fase = 'comiendo';
        cliente.comiendoRestante = this.balance.clientes.segundosComiendo;
        mesa.objeto = mano;
        this.enMano = null;
        if (mano.contenido.some((c) => c.estado === 'quemado')) this.stats.platosQuemados += 1;
        this.emitir({ tipo: 'servido', clienteId: cliente.id, calidad: cliente.calidad });
        return;
      }

      case 'esperandoCuenta': {
        const receta = this.receta(cliente.recetaId);
        const rapidez = cliente.paciencia / cliente.pacienciaMax;
        const propina = Math.round(
          receta.precio * this.balance.clientes.propinaMaxima * (cliente.calidad / 100) * (0.5 + rapidez / 2),
        );
        const total = receta.precio + propina;
        this.dinero += total;
        this.stats.ingresos += total;
        this.stats.propinas += propina;
        this.stats.atendidos += 1;
        this.emitir({ tipo: 'cobrado', clienteId: cliente.id, total, propina });
        this.resenar(cliente, this.estrellasPorCalidad(cliente.calidad), this.motivo(cliente));
        this.irse(cliente);
        return;
      }

      default:
        if (mesa.objeto === null && mano === null) return;
        this.invalido('El cliente está comiendo');
    }
  }

  // ---------------------------------------------------------------------------
  // Simulación

  update(dt: number): void {
    if (this.terminada) return;
    this.tiempo += dt;

    this.actualizarPlanchas(dt);
    this.actualizarLlegadas(dt);
    this.actualizarClientes(dt);

    if (this.tiempo >= this.duracion) {
      this.terminada = true;
      this.emitir({ tipo: 'finJornada' });
    }
  }

  private actualizarPlanchas(dt: number): void {
    const cfg = this.balance.estaciones;
    for (const e of this.estaciones) {
      if (e.tipo !== 'plancha' || e.enLlamas) continue;
      const carne = e.objeto;
      if (carne?.clase !== 'ingrediente' || carne.tipo !== 'carne') continue;
      carne.coccion += dt;
      if (carne.estado === 'crudo' && carne.coccion >= cfg.segundosCoccion) {
        carne.estado = 'cocinado';
        this.emitir({ tipo: 'cocinado', estacionId: e.id });
      } else if (carne.estado === 'cocinado' && carne.coccion >= cfg.segundosCoccion + cfg.segundosHastaQuemar) {
        carne.estado = 'quemado';
        this.emitir({ tipo: 'quemado', estacionId: e.id });
      } else if (carne.estado === 'quemado') {
        e.segundosQuemado += dt;
        if (e.segundosQuemado >= cfg.segundosHastaFuego) {
          e.enLlamas = true;
          e.extincion = 0;
          this.stats.incendios += 1;
          this.emitir({ tipo: 'fuego', estacionId: e.id });
        }
      }
    }
  }

  private actualizarLlegadas(dt: number): void {
    void dt;
    if (this.tiempo >= this.siguienteCliente) {
      this.crearCliente();
      const j = this.balance.jornada;
      const avance = Math.min(1, this.tiempo / this.duracion);
      const base = j.intervaloClienteInicial + (j.intervaloClienteFinal - j.intervaloClienteInicial) * avance;
      const variacion = 1 + (this.rng() * 2 - 1) * j.variacionIntervalo;
      this.siguienteCliente = this.tiempo + base * variacion;
    }
  }

  /** Crea un cliente en la puerta. Expuesto para pruebas deterministas. */
  crearCliente(recetaId?: string): Cliente {
    const receta = recetaId
      ? this.receta(recetaId)
      : this.recetas[Math.floor(this.rng() * this.recetas.length)];
    const puerta = this.layout.puerta;
    const cola = this.clientes.filter((c) => c.fase === 'cola' || c.fase === 'entrando').length;
    const cliente: Cliente = {
      id: this.siguienteId++,
      fase: 'cola',
      mesaId: null,
      x: puerta.x,
      z: puerta.z + cola * 0.7,
      ruta: [],
      paciencia: this.balance.clientes.paciencia.cola,
      pacienciaMax: this.balance.clientes.paciencia.cola,
      recetaId: receta.id,
      colorCamisa: COLORES_CAMISA[Math.floor(this.rng() * COLORES_CAMISA.length)],
      pedidoEn: 0,
      servidoEn: 0,
      calidad: 0,
      enfadado: false,
      comiendoRestante: 0,
      platoQuemado: false,
    };
    this.clientes.push(cliente);
    this.emitir({ tipo: 'clienteLlega', clienteId: cliente.id });
    this.sentarSiHayMesa(cliente);
    return cliente;
  }

  private sentarSiHayMesa(cliente: Cliente): boolean {
    const mesa = this.mesas.find((m) => m.clienteId === null && m.objeto === null);
    if (!mesa) return false;
    mesa.clienteId = cliente.id;
    cliente.mesaId = mesa.id;
    cliente.fase = 'yendoAMesa';
    const pasillo = this.layout.pasilloClientesZ;
    const puerta = this.layout.puerta;
    cliente.ruta = [
      { x: puerta.x, z: pasillo },
      { x: mesa.x, z: pasillo },
      { x: mesa.x, z: mesa.z + 0.75 },
    ];
    return true;
  }

  private actualizarClientes(dt: number): void {
    const cfg = this.balance.clientes;

    for (const c of this.clientes) {
      switch (c.fase) {
        case 'cola':
          if (!this.sentarSiHayMesa(c)) this.gastarPaciencia(c, dt);
          break;
        case 'yendoAMesa':
          if (this.andar(c, dt)) {
            c.fase = 'pidiendo';
            c.pacienciaMax = cfg.paciencia.pedir;
            c.paciencia = c.pacienciaMax;
          }
          break;
        case 'pidiendo':
        case 'esperandoComida':
        case 'esperandoCuenta':
          this.gastarPaciencia(c, dt);
          break;
        case 'comiendo':
          c.comiendoRestante -= dt;
          if (c.comiendoRestante <= 0) {
            c.fase = 'esperandoCuenta';
            c.pacienciaMax = cfg.paciencia.cuenta;
            c.paciencia = c.pacienciaMax;
            const mesa = this.mesa(c.mesaId!);
            if (mesa?.objeto) {
              mesa.objeto = nuevoPlato(true);
            }
          }
          break;
        case 'saliendo':
          if (this.andar(c, dt)) c.fase = 'fuera';
          break;
        default:
          break;
      }
    }

    // Reordenar la cola en la puerta y retirar a los que ya salieron.
    let posicion = 0;
    for (const c of this.clientes) {
      if (c.fase === 'cola') {
        c.x = this.layout.puerta.x;
        c.z = this.layout.puerta.z + posicion * 0.7;
        posicion += 1;
      }
    }
    for (let i = this.clientes.length - 1; i >= 0; i -= 1) {
      if (this.clientes[i].fase === 'fuera') this.clientes.splice(i, 1);
    }
  }

  private gastarPaciencia(c: Cliente, dt: number): void {
    c.paciencia -= dt;
    if (c.paciencia > 0) return;
    c.paciencia = 0;
    c.enfadado = true;
    this.stats.perdidos += 1;
    this.emitir({ tipo: 'enfadado', clienteId: c.id });
    const motivos: Record<string, string> = {
      cola: 'No había mesa libre',
      pidiendo: 'Nadie me tomó el pedido',
      esperandoComida: 'La comida nunca llegó',
      esperandoCuenta: 'Tardaron mucho en cobrarme',
    };
    this.resenar(c, 1, motivos[c.fase] ?? 'Mala experiencia');
    this.irse(c);
  }

  private irse(c: Cliente): void {
    const mesa = this.mesa(c.mesaId ?? '');
    const puerta = this.layout.puerta;
    const pasillo = this.layout.pasilloClientesZ;
    c.fase = 'saliendo';
    if (mesa) {
      mesa.clienteId = null;
      c.ruta = [
        { x: mesa.x, z: pasillo },
        { x: puerta.x, z: pasillo },
        { x: puerta.x, z: puerta.z + 0.8 },
      ];
    } else {
      c.ruta = [{ x: puerta.x, z: puerta.z + 2 }];
    }
  }

  /** Avanza por la ruta. Devuelve true al llegar al último punto. */
  private andar(c: Cliente, dt: number): boolean {
    let paso = this.balance.clientes.velocidadAndar * dt;
    while (c.ruta.length > 0 && paso > 0) {
      const destino = c.ruta[0];
      const dx = destino.x - c.x;
      const dz = destino.z - c.z;
      const distancia = Math.hypot(dx, dz);
      if (distancia <= paso) {
        c.x = destino.x;
        c.z = destino.z;
        paso -= distancia;
        c.ruta.shift();
      } else {
        c.x += (dx / distancia) * paso;
        c.z += (dz / distancia) * paso;
        paso = 0;
      }
    }
    return c.ruta.length === 0;
  }

  // ---------------------------------------------------------------------------
  // Calidad y reseñas (GDD sección 5 y 6)

  calcularCalidad(receta: Receta, plato: Extract<Objeto, { clase: 'plato' }>, espera: number): number {
    const cfg = this.balance.calidad;
    let calidad = 100;
    if (plato.contenido.some((c) => c.estado === 'quemado')) calidad -= cfg.penalizacionQuemado;
    const objetivo = receta.componentes.length * cfg.segundosObjetivoPorPaso;
    const tarde = Math.max(0, espera - objetivo);
    calidad -= Math.min(cfg.penalizacionTardeMaxima, tarde * cfg.penalizacionPorSegundoTarde);
    return Math.max(0, Math.round(calidad));
  }

  private estrellasPorCalidad(calidad: number): number {
    if (calidad >= 85) return 5;
    if (calidad >= 70) return 4;
    if (calidad >= 50) return 3;
    if (calidad >= 30) return 2;
    return 1;
  }

  private motivo(c: Cliente): string {
    if (c.platoQuemado) return 'La comida estaba quemada';
    if (c.calidad >= 85) return '¡Rápido y delicioso!';
    if (c.calidad >= 60) return 'Correcto, pero algo lento';
    return 'Tardaron mucho en servirme';
  }

  private resenar(c: Cliente, estrellas: number, motivo: string): void {
    const resena = { clienteId: c.id, estrellas, motivo };
    this.resenas.push(resena);
    this.emitir({ tipo: 'resena', resena });
  }

  receta(id: string): Receta {
    const receta = this.recetas.find((r) => r.id === id);
    if (!receta) throw new Error(`Receta desconocida: ${id}`);
    return receta;
  }

  // ---------------------------------------------------------------------------

  private tomar(objeto: Objeto): void {
    this.enMano = objeto;
    this.emitir({ tipo: 'coger', objeto });
  }

  private invalido(motivo: string): void {
    this.emitir({ tipo: 'invalido', motivo });
  }

  private emitir(evento: EventoJuego): void {
    this.eventos.push(evento);
  }
}
