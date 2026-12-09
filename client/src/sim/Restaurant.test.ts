import { describe, expect, it } from 'vitest';
import balance from '../config/balance.json';
import layout from '../config/layout.json';
import { Inventario } from './Inventario';
import { Partida } from './Partida';
import type { Restaurant } from './Restaurant';
import type { Balance, Empleado, TipoIngrediente } from './types';
import { TIPOS_INGREDIENTE } from './types';

type Opciones = {
  ajustes?: (b: Balance) => void;
  dia?: number;
  reputacion?: number;
  stock?: number;
  menu?: string[];
  decoracion?: string[];
  personal?: Empleado[];
};

function partida(op: Opciones = {}): Partida {
  const b: Balance = structuredClone(balance);
  // Sin llegadas automáticas: cada prueba crea sus clientes.
  b.jornada.primerClienteSegundos = 9999;
  op.ajustes?.(b);
  const p = Partida.nueva(b, layout, 7);
  p.estado.inventario.length = 0;
  for (const tipo of TIPOS_INGREDIENTE) p.inventario.meter(tipo, op.stock ?? 20, 99);
  if (op.dia) p.estado.dia = op.dia;
  if (op.reputacion !== undefined) {
    for (let i = 0; i < 40; i += 1) p.estado.resenas.push({ clienteId: 0, dia: 0, estrellas: op.reputacion, motivo: '' });
  }
  if (op.menu) p.estado.menu = op.menu.map((recetaId) => ({ recetaId, factor: 1 }));
  if (op.decoracion) p.estado.decoracion = op.decoracion;
  if (op.personal) p.estado.personal = op.personal;
  return p;
}

function jornada(op: Opciones = {}): Restaurant {
  const r = partida(op).empezarDia();
  r.abrir();
  return r;
}

function avanzar(r: Restaurant, segundos: number, paso = 0.1): void {
  for (let t = 0; t < segundos; t += paso) r.update(paso);
}

const DISPENSADOR: Record<TipoIngrediente, [string, number]> = {
  carne: ['nevera-carnes', 0],
  queso: ['nevera-carnes', 1],
  tomate: ['nevera-verduras', 0],
  lechuga: ['nevera-verduras', 1],
  papa: ['cajon-viandas', 0],
  platano: ['cajon-viandas', 1],
  pan: ['despensa', 0],
  pasta: ['despensa', 1],
  arroz: ['despensa', 2],
  frijoles: ['despensa', 3],
};

function coger(r: Restaurant, tipo: TipoIngrediente): void {
  const [id, i] = DISPENSADOR[tipo];
  r.tomarDe(id, i);
}

function cortarEn(r: Restaurant, tabla: string, tipo: TipoIngrediente): void {
  coger(r, tipo);
  r.interactuar(tabla);
  for (let i = 0; i < 30; i += 1) r.usar(tabla, 0.1);
}

function sentarYPedir(r: Restaurant, recetas: string[], tipo = 'normal') {
  const c = r.crearCliente(recetas, tipo);
  avanzar(r, 10);
  expect(c.fase).toBe('pidiendo');
  r.interactuar(c.mesaId!);
  expect(c.fase).toBe('esperandoComida');
  return c;
}

function hacerEnsalada(r: Restaurant): void {
  cortarEn(r, 'tabla-1', 'lechuga');
  cortarEn(r, 'tabla-2', 'tomate');
  r.interactuar('platos');
  r.interactuar('tabla-1');
  r.interactuar('tabla-2');
}

describe('Jornada – cocina', () => {
  it('prepara una ensalada, la sirve y cobra con propina y reseña', () => {
    const r = jornada();
    const cajaInicial = r.ctx.cuenta.caja;
    const c = sentarYPedir(r, ['ensalada']);
    hacerEnsalada(r);
    expect(r.enMano).toMatchObject({ clase: 'plato', contenido: [{ tipo: 'lechuga' }, { tipo: 'tomate' }] });

    r.interactuar(c.mesaId!);
    expect(c.fase).toBe('comiendo');
    expect(c.calidad).toBe(100);
    avanzar(r, balance.clientes.segundosComiendo + 0.2);
    expect(c.fase).toBe('esperandoCuenta');
    r.interactuar(c.mesaId!);

    expect(r.ctx.cuenta.caja - cajaInicial).toBeGreaterThan(8);
    expect(r.stats.atendidos).toBe(1);
    expect(r.resenas.at(-1)?.estrellas).toBe(5);
    expect(r.mesa(c.mesaId!)!.platos).toMatchObject([{ sucio: true }]);
  });

  it('consume stock al coger y avisa cuando se acaba', () => {
    const r = jornada({ stock: 1 });
    expect(r.ctx.inventario.cantidad('tomate')).toBe(1);
    coger(r, 'tomate');
    expect(r.enMano).toMatchObject({ tipo: 'tomate', estado: 'crudo' });
    expect(r.ctx.inventario.cantidad('tomate')).toBe(0);
    // Devolverlo crudo al dispensador lo reintegra al stock.
    coger(r, 'tomate');
    expect(r.enMano).toBeNull();
    expect(r.ctx.inventario.cantidad('tomate')).toBe(1);
    coger(r, 'tomate');
    r.interactuar('encimera-1');
    r.sacarEventos();
    coger(r, 'tomate');
    expect(r.enMano).toBeNull();
    expect(r.sacarEventos().some((e) => e.tipo === 'sinStock')).toBe(true);
  });

  it('la tecla E en un dispensador repite el último ingrediente elegido', () => {
    const r = jornada();
    r.tomarDe('despensa', 2);
    expect(r.enMano).toMatchObject({ tipo: 'arroz' });
    r.interactuar('encimera-1');
    r.interactuar('despensa');
    expect(r.enMano).toMatchObject({ tipo: 'arroz' });
  });

  it('rechaza el plato equivocado sin quitárselo al jugador', () => {
    const r = jornada();
    const c = sentarYPedir(r, ['hamburguesa']);
    hacerEnsalada(r);
    r.interactuar(c.mesaId!);
    expect(c.fase).toBe('esperandoComida');
    expect(r.enMano?.clase).toBe('plato');
    expect(r.sacarEventos().some((e) => e.tipo === 'platoEquivocado')).toBe(true);
  });

  it('las papas se cortan, se fríen, se queman y acaban ardiendo', () => {
    const r = jornada();
    coger(r, 'papa');
    r.interactuar('freidora');
    expect(r.estacion('freidora')!.objeto).toBeNull(); // cruda no: hay que cortarla
    expect(r.sacarEventos().some((e) => e.tipo === 'invalido' && e.motivo.includes('Córtalo'))).toBe(true);
    r.interactuar('tabla-1');
    for (let i = 0; i < 30; i += 1) r.usar('tabla-1', 0.1);
    r.interactuar('tabla-1');
    expect(r.enMano).toMatchObject({ tipo: 'papa', estado: 'cortado' });
    r.interactuar('freidora');
    const proceso = balance.procesos.find((p) => p.estacion === 'freidora' && p.tipo === 'papa')!;
    avanzar(r, proceso.segundos + 0.2);
    expect(r.estacion('freidora')!.objeto).toMatchObject({ estado: 'frito' });
    avanzar(r, proceso.quemaTras! + 0.2);
    expect(r.estacion('freidora')!.objeto).toMatchObject({ estado: 'quemado' });
    avanzar(r, balance.estaciones.segundosHastaFuego + 0.2);
    expect(r.estacion('freidora')!.enLlamas).toBe(true);

    r.interactuar('extintor');
    for (let i = 0; i < 40; i += 1) r.usar('freidora', 0.1);
    expect(r.estacion('freidora')!.enLlamas).toBe(false);
    expect(r.stats.incendios).toBe(1);
  });

  it('la olla cuece la pasta y salen unos espaguetis', () => {
    const r = jornada({ menu: ['espaguetis'] });
    const c = sentarYPedir(r, ['espaguetis']);
    coger(r, 'pasta');
    r.interactuar('olla');
    avanzar(r, 9.3);
    cortarEn(r, 'tabla-1', 'tomate');
    r.interactuar('platos');
    r.interactuar('olla');
    r.interactuar('tabla-1');
    expect(r.enMano).toMatchObject({ contenido: [{ tipo: 'pasta', estado: 'hervido' }, { tipo: 'tomate' }] });
    r.interactuar(c.mesaId!);
    expect(c.fase).toBe('comiendo');
  });

  it('el pan va directo del dispensador al plato', () => {
    const r = jornada();
    r.interactuar('platos');
    r.tomarDe('despensa', 0);
    expect(r.enMano).toMatchObject({ clase: 'plato', contenido: [{ tipo: 'pan', estado: 'crudo' }] });
  });

  it('no deja emplatar algo que no lleva ninguna receta', () => {
    const r = jornada();
    r.interactuar('platos');
    coger(r, 'lechuga');
    expect(r.enMano).toMatchObject({ clase: 'plato', contenido: [] });
  });
});

describe('Jornada – clientes', () => {
  it('una pareja pide dos platos y no come hasta tenerlos los dos', () => {
    const r = jornada({ dia: 3 });
    const c = sentarYPedir(r, ['ensalada', 'ensalada'], 'pareja');
    hacerEnsalada(r);
    r.interactuar(c.mesaId!);
    expect(c.fase).toBe('esperandoComida');
    expect(r.pendientes(c)).toEqual(['ensalada']);
    hacerEnsalada(r);
    r.interactuar(c.mesaId!);
    expect(c.fase).toBe('comiendo');
    expect(r.mesa(c.mesaId!)!.platos).toHaveLength(2);
  });

  it('el gourmet no da más de 2★ si la calidad no llega al mínimo', () => {
    const r = jornada({ dia: 5, reputacion: 4, decoracion: ['lamparas'] });
    const c = sentarYPedir(r, ['ensalada'], 'gourmet');
    avanzar(r, 60); // tarda: la calidad baja de 80
    hacerEnsalada(r);
    r.interactuar(c.mesaId!);
    expect(c.calidad).toBeLessThan(80);
    avanzar(r, balance.clientes.segundosComiendo + 0.2);
    r.interactuar(c.mesaId!);
    expect(r.resenas.at(-1)!.estrellas).toBeLessThanOrEqual(2);
  });

  it('los tipos de cliente se desbloquean por día y reputación', () => {
    expect(jornada({ dia: 1 }).tiposDisponibles().map((t) => t.id)).toEqual(['normal']);
    expect(jornada({ dia: 3 }).tiposDisponibles().map((t) => t.id)).toEqual(['normal', 'prisa', 'pareja']);
    expect(jornada({ dia: 4, reputacion: 3 }).tiposDisponibles().map((t) => t.id)).not.toContain('gourmet');
    expect(jornada({ dia: 4, reputacion: 4 }).tiposDisponibles().map((t) => t.id)).not.toContain('gourmet');
    // El gourmet además exige ambiente (decoración).
    expect(jornada({ dia: 4, reputacion: 4, decoracion: ['lamparas'] }).tiposDisponibles().map((t) => t.id)).toContain('gourmet');
  });

  it('más reputación trae más clientes y con los días son menos pacientes', () => {
    expect(jornada({ reputacion: 5 }).afluencia).toBeGreaterThan(jornada({ reputacion: 2 }).afluencia);
    expect(jornada({ dia: 8 }).factorPacienciaDia).toBeLessThan(1);
    expect(jornada({ dia: 50 }).factorPacienciaDia).toBe(balance.progresion.pacienciaMinima);
  });

  it('un precio caro hace que la misma comida reciba menos estrellas', () => {
    const estrellas = (factor: number) => {
      const p = partida();
      p.estado.menu = [{ recetaId: 'ensalada', factor }];
      const r = p.empezarDia();
      r.abrir();
      const c = sentarYPedir(r, ['ensalada']);
      avanzar(r, 20);
      hacerEnsalada(r);
      r.interactuar(c.mesaId!);
      avanzar(r, balance.clientes.segundosComiendo + 0.2);
      r.interactuar(c.mesaId!);
      return r.resenas.at(-1)!.estrellas;
    };
    expect(estrellas(1.3)).toBeLessThan(estrellas(1));
  });

  it('si nadie atiende, el cliente se enfada y deja 1★', () => {
    const r = jornada();
    const c = r.crearCliente(['ensalada'], 'normal');
    avanzar(r, 60);
    expect(c.enfadado).toBe(true);
    expect(r.resenas.at(-1)!.estrellas).toBe(1);
    expect(r.stats.perdidos).toBe(1);
  });
});

describe('Jornada – fases del día', () => {
  it('la preparación no trae clientes y se puede abrir antes', () => {
    const p = partida({ ajustes: (b) => (b.jornada.primerClienteSegundos = 1) });
    const r = p.empezarDia();
    expect(r.fase).toBe('preparacion');
    avanzar(r, 30);
    expect(r.clientes).toHaveLength(0);
    r.abrir();
    expect(r.fase).toBe('servicio');
    avanzar(r, 2);
    expect(r.clientes.length).toBeGreaterThan(0);
  });

  it('al acabar el servicio quien no ha pedido se va sin reseña y quien come paga al cerrar', () => {
    const r = jornada();
    const comiendo = sentarYPedir(r, ['ensalada']);
    hacerEnsalada(r);
    r.interactuar(comiendo.mesaId!);
    const sinPedir = r.crearCliente(['ensalada'], 'normal');
    avanzar(r, 3);
    r.tiempo = r.duracion;
    r.update(0.1);
    expect(r.fase).toBe('ultimos');
    expect(sinPedir.fase).toBe('saliendo');
    avanzar(r, balance.jornada.segundosGraciaCierre + 1);
    expect(r.terminada).toBe(true);
    expect(r.stats.atendidos).toBe(1);
    expect(r.resenas).toHaveLength(1);
  });
});

describe('Partida – economía', () => {
  it('cierra el día con alquiler desde el día 4 y luz con los fuegos', () => {
    const p = partida();
    const r = p.empezarDia();
    r.abrir();
    r.tiempo = r.duracion;
    avanzar(r, 1);
    const caja = p.caja;
    const resumen = p.cerrarDia();
    const luz = balance.gastos.electricidadBase + balance.gastos.electricidadPorFuego * 3;
    expect(resumen.alquiler).toBe(0);
    expect(resumen.electricidad).toBeCloseTo(luz);
    expect(p.caja).toBeCloseTo(caja - luz);
    expect(p.dia).toBe(2);

    p.estado.dia = 4;
    const r4 = p.empezarDia();
    r4.abrir();
    r4.tiempo = r4.duracion;
    avanzar(r4, 1);
    expect(p.cerrarDia().alquiler).toBe(balance.locales[0].alquiler);
  });

  it('compra paquetes, cobra recargo urgente en servicio y no gasta lo que no hay', () => {
    const p = partida();
    const antes = p.inventario.cantidad('carne');
    const precio = p.precioPaquete('carne');
    expect(p.comprar('carne', 2)).toEqual({ ok: true, coste: precio * 2 });
    expect(p.inventario.cantidad('carne')).toBe(antes + 10);
    p.empezarDia().abrir();
    expect(p.compraUrgente).toBe(true);
    expect(p.precioPaquete('carne', true)).toBeGreaterThan(precio);
    p.estado.caja = 1;
    expect(p.comprar('carne').ok).toBe(false);
  });

  it('los precios del mercado varían por día de forma determinista', () => {
    const a = partida();
    const b = partida();
    const precios = (p: Partida) => TIPOS_INGREDIENTE.map((t) => p.precioPaquete(t));
    expect(precios(a)).toEqual(precios(b));
    const hoy = precios(a);
    const dias = [2, 3, 4, 5, 6].map((d) => ((a.estado.dia = d), precios(a)));
    expect(dias.some((d) => d.join() !== hoy.join())).toBe(true);
    for (const t of TIPOS_INGREDIENTE) {
      const base = Partida.infoMercado(balance, t).precioPaquete;
      expect(a.precioPaquete(t)).toBeLessThanOrEqual(Math.round(base * 1.15) + 0.5);
    }
  });

  it('el stock caduca y se tira al cerrar', () => {
    const p = partida();
    p.estado.inventario.length = 0;
    p.inventario.meter('carne', 5, 1);
    p.inventario.meter('pasta', 5, 20);
    const r = p.empezarDia();
    r.abrir();
    r.tiempo = r.duracion;
    avanzar(r, 1);
    const resumen = p.cerrarDia();
    expect(resumen.caducados).toBe(5);
    expect(p.inventario.cantidad('carne')).toBe(0);
    expect(p.inventario.cantidad('pasta')).toBe(5);
  });

  it('lo comprado hoy dura los días de caducidad del ingrediente', () => {
    const p = partida();
    p.estado.inventario.length = 0;
    p.comprar('carne'); // caduca en 2 días: se usa hoy y mañana
    expect(p.estado.inventario[0].caduca).toBe(2);
  });

  it('quiebra tras tres cierres seguidos con la caja en negativo', () => {
    const p = partida();
    p.estado.alquilerPrepagadoHasta = 0;
    p.estado.caja = -10;
    let resumen;
    for (let i = 0; i < 3; i += 1) {
      const r = p.empezarDia();
      r.abrir();
      r.tiempo = r.duracion;
      avanzar(r, 1);
      resumen = p.cerrarDia();
    }
    expect(resumen!.quiebra).toBe(true);
    expect(p.estado.quebrado).toBe(true);
    expect(() => p.empezarDia()).toThrow();
  });

  it('quiebra si la reputación se hunde', () => {
    const p = partida({ reputacion: 1 });
    const r = p.empezarDia();
    r.abrir();
    r.tiempo = r.duracion;
    avanzar(r, 1);
    expect(p.cerrarDia().motivoQuiebra).toMatch(/reputación/);
  });

  it('la reputación parte de 3★ y pesa las últimas reseñas', () => {
    const p = partida();
    expect(p.reputacion).toBe(3);
    p.estado.resenas.push({ clienteId: 1, dia: 1, estrellas: 5, motivo: '' });
    expect(p.reputacion).toBe(3.5);
    for (let i = 0; i < 30; i += 1) p.estado.resenas.push({ clienteId: 1, dia: 1, estrellas: 5, motivo: '' });
    expect(p.reputacion).toBeCloseTo((5 * 20 + 9) / 23, 2);
  });

  it('el menú y los precios solo se cambian en preparación', () => {
    const p = partida();
    expect(p.cambiarPrecio('ensalada', 1)).toBe(true);
    expect(p.precioMenu('ensalada')).toBe(Math.round(8 * 1.1));
    expect(p.cambiarPrecio('ensalada', 10)).toBe(false);
    expect(p.alternarReceta('tostones')).toBe(false); // sin licencia
    p.estado.licencias.push('criolla');
    expect(p.alternarReceta('tostones')).toBe(true);
    expect(p.estado.menu.map((m) => m.recetaId)).toContain('tostones');
    p.empezarDia().abrir();
    expect(p.alternarReceta('espaguetis')).toBe(false);
    expect(p.cambiarPrecio('ensalada', -1)).toBe(false);
  });

  it('se guarda y se carga sin perder nada', () => {
    const p = partida();
    p.comprar('queso');
    const copia = Partida.cargar(balance, layout, p.serializar())!;
    expect(copia.estado).toEqual(p.estado);
    expect(copia.inventario.cantidad('queso')).toBe(p.inventario.cantidad('queso'));
    expect(Partida.cargar(balance, layout, '{roto')).toBeNull();
    expect(Partida.cargar(balance, layout, '{"version":9}')).toBeNull();
  });
});

describe('Inventario', () => {
  it('saca primero lo que caduca antes', () => {
    const inv = new Inventario([]);
    inv.meter('tomate', 2, 5);
    inv.meter('tomate', 1, 3);
    expect(inv.sacar('tomate')).toBe(3);
    expect(inv.sacar('tomate')).toBe(5);
    expect(inv.cantidad('tomate')).toBe(1);
    expect(inv.sacar('carne')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Fase 2: gestión

function empleado(rol: Empleado['rol'], extra: Partial<Empleado> = {}): Empleado {
  return { id: `e-${rol}`, nombre: 'Prueba', rol, velocidad: 1, destreza: 1, salario: 20, dias: 0, color: 0x333333, ...extra };
}

function cerrarJornada(p: Partida) {
  const r = p.jornada ?? p.empezarDia();
  if (r.fase === 'preparacion') r.abrir();
  r.tiempo = r.duracion;
  avanzar(r, 1);
  return p.cerrarDia();
}

describe('Fase 2 – licencias y bebidas', () => {
  it('empieza con los platos básicos y compra licencias con reputación y dinero', () => {
    const p = Partida.nueva(balance, layout, 3);
    expect(p.estado.menu.map((m) => m.recetaId)).toEqual(['ensalada', 'sandwich']);
    expect(p.alternarReceta('hamburguesa')).toBe(false);
    p.estado.caja = 1000;
    expect(p.comprarLicencia('rapida').ok).toBe(true);
    expect(p.alternarReceta('hamburguesa')).toBe(true);
    // La comida criolla pide 3★: con mala reputación no se vende.
    for (let i = 0; i < 20; i += 1) p.estado.resenas.push({ clienteId: 0, dia: 1, estrellas: 2, motivo: '' });
    expect(p.comprarLicencia('criolla')).toEqual({ ok: false, motivo: 'Necesitas 3★ de reputación' });
  });

  it('las licencias no se compran con el restaurante abierto', () => {
    const p = partida();
    p.empezarDia().abrir();
    expect(p.comprarLicencia('refrescos').ok).toBe(false);
  });

  it('la máquina da la bebida, se cobra su coste y se sirve a quien la pidió', () => {
    const r = jornada({ menu: ['ensalada', 'refresco', 'jugo'] });
    const caja = r.ctx.cuenta.caja;
    const c = sentarYPedir(r, ['ensalada', 'jugo']);
    r.tomarDe('bebidas', 0);
    expect(r.enMano).toEqual({ clase: 'bebida', tipo: 'refresco' });
    r.interactuar(c.mesaId!);
    expect(r.enMano).not.toBeNull(); // no pidió refresco
    r.interactuar('bebidas'); // devolverlo recupera el coste
    expect(r.ctx.cuenta.caja).toBeCloseTo(caja);
    r.tomarDe('bebidas', 1);
    r.interactuar(c.mesaId!);
    expect(r.mesa(c.mesaId!)!.bebidas).toEqual(['jugo']);
    expect(c.fase).toBe('esperandoComida');
    hacerEnsalada(r);
    r.interactuar(c.mesaId!);
    expect(c.fase).toBe('comiendo');
    expect(r.stats.costeBebidas).toBe(1);
  });

  it('con bebidas en el menú algunos clientes piden una', () => {
    const r = jornada({ menu: ['ensalada', 'refresco'] });
    const pedidos = Array.from({ length: 12 }, () => r.crearCliente(undefined, 'normal').pedido);
    expect(pedidos.some((p) => p.includes('refresco'))).toBe(true);
    expect(pedidos.every((p) => p.includes('ensalada'))).toBe(true);
  });
});

describe('Fase 2 – personal', () => {
  it('el camarero toma nota, sirve lo que hay en el pase, cobra y recoge la mesa', () => {
    const r = jornada({ personal: [empleado('camarero')] });
    expect(r.plantilla.bots).toHaveLength(1);
    const c = r.crearCliente(['ensalada'], 'normal');
    avanzar(r, 20);
    expect(c.fase).toBe('esperandoComida');

    hacerEnsalada(r);
    r.interactuar('pase-1');
    expect(r.enMano).toBeNull();
    avanzar(r, 25);
    expect(c.servidos).toHaveLength(1);
    avanzar(r, 40);
    expect(r.stats.atendidos).toBe(1);
    // Al final lleva el plato sucio al fregadero.
    avanzar(r, 20);
    expect(r.mesa(c.mesaId!)!.platos).toHaveLength(0);
    expect(r.estacion('fregadero')!.pila).toBe(1);
  });

  it('el camarero sirve las bebidas pedidas', () => {
    const r = jornada({ menu: ['ensalada', 'refresco'], personal: [empleado('camarero')] });
    const c = r.crearCliente(['ensalada', 'refresco'], 'normal');
    avanzar(r, 40);
    expect(r.mesa(c.mesaId!)!.bebidas).toEqual(['refresco']);
  });

  it('el cocinero prepara solo los platos pedidos y el camarero los sirve', () => {
    const r = jornada({
      menu: ['ensalada', 'hamburguesa', 'papasFritas'],
      personal: [empleado('cocinero'), empleado('camarero', { id: 'c' })],
    });
    const c = r.crearCliente(['hamburguesa', 'papasFritas'], 'pareja');
    const d = r.crearCliente(['ensalada'], 'normal');
    const carne = r.ctx.inventario.cantidad('carne');
    avanzar(r, 150);
    expect(c.servidos.map((x) => x.recetaId).sort()).toEqual(['hamburguesa', 'papasFritas']);
    expect(d.servidos.map((x) => x.recetaId)).toEqual(['ensalada']);
    expect(r.ctx.inventario.cantidad('carne')).toBe(carne - 1);
    expect(r.stats.platosQuemados).toBe(0);
  });

  it('el cocinero no repite lo que ya está en el pase ni cocina sin stock', () => {
    const r = jornada({ personal: [empleado('cocinero')] });
    const c = sentarYPedir(r, ['ensalada']);
    hacerEnsalada(r);
    r.interactuar('pase-1');
    const bot = r.plantilla.bots[0];
    expect(r.plantilla.porPreparar(bot)).toEqual([]);
    r.interactuar('pase-1'); // el jugador vuelve a coger el plato
    r.interactuar(c.mesaId!);
    const e = sentarYPedir(r, ['sandwich']);
    while (r.ctx.inventario.cantidad('queso') > 0) r.ctx.inventario.sacar('queso');
    avanzar(r, 30);
    expect(e.servidos).toEqual([]);
    expect(bot.plan).toHaveLength(0);
  });

  it('los empleados ceden el paso al jugador y no se quedan atascados', () => {
    const r = jornada({ personal: [empleado('friegaplatos')] });
    r.estacion('fregadero')!.pila = 1;
    const bot = r.plantilla.bots[0];
    bot.x = 0;
    bot.z = -2.5;
    avanzar(r, 0.2);
    // El jugador se planta en el pasillo, justo delante.
    const destino = bot.ruta[bot.ruta.length - 1];
    const dir = Math.sign(destino.x - bot.x);
    r.jugadores = [{ x: bot.x + dir * 0.5, z: bot.z }];
    const x = bot.x;
    avanzar(r, 1);
    expect(bot.x).toBeCloseTo(x, 5);
    expect(bot.andando).toBe(false);
    // Si el jugador no se aparta, al rato pasa igualmente.
    avanzar(r, 15);
    expect(r.estacion('fregadero')!.pila).toBe(0);
  });

  it('el ayudante corta lo que hay en las tablas y el friegaplatos friega', () => {
    const r = jornada({ personal: [empleado('ayudante'), empleado('friegaplatos', { id: 'f' })] });
    coger(r, 'tomate');
    r.interactuar('tabla-1');
    r.estacion('fregadero')!.pila = 2;
    avanzar(r, 20);
    expect(r.estacion('tabla-1')!.objeto).toMatchObject({ tipo: 'tomate', estado: 'cortado' });
    expect(r.estacion('fregadero')!.pila).toBe(0);
  });

  it('los bots no ensucian los avisos del jugador', () => {
    const r = jornada({ personal: [empleado('camarero')] });
    r.crearCliente(['ensalada'], 'normal');
    r.sacarEventos();
    avanzar(r, 15);
    expect(r.sacarEventos().some((e) => e.tipo === 'coger' || e.tipo === 'invalido')).toBe(false);
  });

  it('contratar y despedir: salarios en el cierre y límite del local', () => {
    const p = partida();
    const candidatos = p.candidatos();
    expect(candidatos.length).toBe(balance.personal.maxCandidatos);
    expect(p.contratar(candidatos[0].id).ok).toBe(true);
    expect(p.contratar(candidatos[1].id).ok).toBe(true);
    expect(p.contratar(candidatos[2].id)).toMatchObject({ ok: false });
    expect(p.candidatos().map((c) => c.id)).not.toContain(candidatos[0].id);
    const r = p.empezarDia();
    expect(r.plantilla.bots).toHaveLength(2);
    expect(p.despedir(candidatos[1].id).ok).toBe(true);
    expect(r.plantilla.bots).toHaveLength(1);
    const resumen = cerrarJornada(p);
    expect(resumen.salarios).toBe(candidatos[0].salario + candidatos[1].salario);
    expect(p.estado.personal[0].dias).toBe(1);
  });

  it('el salario sigue a las cualidades del candidato', () => {
    const p = partida();
    for (const c of p.candidatos()) {
      const base = balance.personal.roles.find((x) => x.id === c.rol)!.salarioBase;
      expect(c.salario).toBe(Math.round((base * (c.velocidad + c.destreza)) / 2));
    }
  });
});

describe('Fase 2 – mejoras, ambiente y ampliación', () => {
  it('los cuchillos cortan más rápido y los fogones cocinan antes sin quemar antes', () => {
    const lenta = jornada();
    const p = partida();
    p.estado.caja = 1000;
    p.comprarMejora('cuchillos');
    p.comprarMejora('fogones');
    const rapida = p.empezarDia();
    for (const r of [lenta, rapida]) {
      coger(r, 'tomate');
      r.interactuar('tabla-1');
      r.usar('tabla-1', 1);
    }
    expect((rapida.estacion('tabla-1')!.objeto as { corte: number }).corte).toBeGreaterThan((lenta.estacion('tabla-1')!.objeto as { corte: number }).corte);

    coger(rapida, 'carne');
    rapida.interactuar('plancha');
    const proceso = balance.procesos.find((x) => x.estacion === 'plancha')!;
    avanzar(rapida, proceso.segundos / 1.25 + 0.3);
    expect(rapida.estacion('plancha')!.objeto).toMatchObject({ estado: 'cocinado' });
    avanzar(rapida, proceso.quemaTras! - 1);
    expect(rapida.estacion('plancha')!.objeto).toMatchObject({ estado: 'cocinado' });
  });

  it('las mejoras suben de nivel y no pasan del máximo', () => {
    const p = partida();
    p.estado.caja = 1000;
    expect(p.comprarMejora('fregadero').ok).toBe(true);
    expect(p.comprarMejora('fregadero').ok).toBe(true);
    expect(p.comprarMejora('fregadero').ok).toBe(false);
    expect(p.modificadores.lavavajillas).toBe(true);
    const r = p.empezarDia();
    r.estacion('fregadero')!.pila = 1;
    avanzar(r, 5);
    expect(r.estacion('fregadero')!.pila).toBe(0);
  });

  it('las neveras mejoradas alargan la caducidad de los frescos', () => {
    const p = partida();
    p.estado.caja = 1000;
    p.estado.inventario.length = 0;
    p.comprarMejora('nevera');
    p.comprar('carne');
    p.comprar('pasta');
    const carne = p.estado.inventario.find((l) => l.tipo === 'carne')!;
    const pasta = p.estado.inventario.find((l) => l.tipo === 'pasta')!;
    expect(carne.caduca).toBe(3);
    expect(pasta.caduca).toBe(20);
  });

  it('el ambiente y el mobiliario hacen a los clientes más pacientes', () => {
    const normal = jornada().crearCliente(['ensalada'], 'normal');
    const p = partida({ decoracion: ['plantas', 'lamparas'] });
    p.estado.mejoras.mobiliario = 2;
    const comodo = p.empezarDia().crearCliente(['ensalada'], 'normal');
    expect(comodo.factorPaciencia).toBeCloseTo(normal.factorPaciencia * (1 + 0.1 + 3 * balance.ambiente.pacienciaPorPunto));
  });

  it('la decoración con luz sube la factura eléctrica', () => {
    const base = cerrarJornada(partida()).electricidad;
    const p = partida({ decoracion: ['lamparas'] });
    expect(cerrarJornada(p).electricidad).toBeCloseTo(base + 2);
  });

  it('ampliar el local añade mesas, más plazas de personal y más alquiler', () => {
    const p = partida();
    p.estado.caja = 1000;
    const r = p.empezarDia();
    expect(r.mesas).toHaveLength(3);
    expect(p.ampliar().ok).toBe(true);
    expect(r.mesas).toHaveLength(3 + layout.ampliacion.mesas.length);
    expect(p.local.maxPersonal).toBe(4);
    p.estado.dia = 5;
    expect(cerrarJornada(p).alquiler).toBe(balance.locales[1].alquiler);
  });

  it('los clientes llegan a las mesas del fondo por su pasillo', () => {
    const p = partida();
    p.estado.local = 'mediano';
    const r = p.empezarDia();
    r.abrir();
    for (const m of r.mesas.slice(0, 6)) m.clienteId = 999;
    const c = r.crearCliente(['ensalada'], 'normal');
    expect(c.mesaId).toBe('mesa-7');
    avanzar(r, 30);
    expect(c.fase).toBe('pidiendo');
    const mesa = r.mesa('mesa-7')!;
    expect(c.x).toBeCloseTo(mesa.x);
    expect(c.z).toBeCloseTo(mesa.z + 0.75);
  });

  it('las partidas de la fase 1 se migran con licencias para su menú', () => {
    const v1 = { ...partida().estado, version: 1, menu: [{ recetaId: 'hamburguesa', factor: 1 }] } as Record<string, unknown>;
    for (const k of ['licencias', 'mejoras', 'decoracion', 'local', 'personal']) delete v1[k];
    const p = Partida.cargar(balance, layout, JSON.stringify(v1))!;
    expect(p.estado.version).toBe(2);
    expect(p.tieneLicencia('rapida')).toBe(true);
    expect(p.tieneLicencia('basicos')).toBe(true);
    expect(p.tieneLicencia('criolla')).toBe(false);
  });
});

describe('Fase 2 – modo edición del local', () => {
  it('mueve una mesa dentro del comedor y la jornada la usa', () => {
    const p = partida();
    const r = p.empezarDia();
    expect(p.moverPieza('mesa-1', -5.1, 2.1)).toEqual({ ok: true, coste: 0 });
    expect(r.mesa('mesa-1')).toMatchObject({ x: -5, z: 2 });
    // Los clientes van a su nueva silla.
    r.abrir();
    const c = r.crearCliente(['ensalada'], 'normal');
    expect(c.mesaId).toBe('mesa-1');
    expect(c.ruta[c.ruta.length - 1]).toEqual({ x: -5, z: 2.75 });
    // Se guarda en la partida.
    expect(Partida.cargar(balance, layout, p.serializar())!.estado.colocacion).toEqual({ 'mesa-1': { x: -5, z: 2 } });
  });

  it('no deja mesas pegadas, fuera del comedor ni con el local abierto', () => {
    const p = partida();
    p.empezarDia();
    expect(p.moverPieza('mesa-1', -2.5, 2.5)).toEqual({ ok: false, motivo: 'Demasiado cerca de otra mesa' });
    expect(p.moverPieza('mesa-1', -4.5, -2)).toEqual({ ok: false, motivo: 'Las mesas van en la fila del comedor' });
    expect(p.moverPieza('mesa-3', 5, 2.5)).toMatchObject({ ok: false });
    p.jornada!.abrir();
    expect(p.moverPieza('mesa-1', -5, 2.5)).toMatchObject({ ok: false, motivo: 'Los muebles se mueven durante la preparación' });
  });

  it('mueve plantas compradas y respeta mesas y puerta', () => {
    const p = partida({ decoracion: ['plantas'] });
    p.empezarDia();
    expect(p.piezas().filter((x) => x.tipo === 'planta')).toHaveLength(3);
    expect(p.moverPieza('plantas-0', -4.5, 2.5)).toEqual({ ok: false, motivo: 'Choca con una mesa' });
    expect(p.moverPieza('plantas-0', 5.4, 4)).toEqual({ ok: false, motivo: 'Taparía la puerta' });
    expect(p.moverPieza('plantas-0', 3.5, 1.5).ok).toBe(true);
    expect(p.moverPieza('musica-0', 2, 2)).toMatchObject({ ok: false }); // no comprada
    p.restablecerColocacion();
    expect(p.estado.colocacion).toEqual({});
  });
});
