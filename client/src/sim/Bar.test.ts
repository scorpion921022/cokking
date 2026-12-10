import { describe, expect, it } from 'vitest';
import balance from '../config/balance.json';
import layout from '../config/layout.json';
import { motivoNoListo, penalizacionCoctel, recetaDelCoctel } from './Bar';
import { aplicarGestion } from './Gestion';
import { Partida } from './Partida';
import type { Restaurant } from './Restaurant';
import type { Balance, Coctel, Empleado } from './types';
import { TIPOS_INGREDIENTE } from './types';

type Opciones = { menu?: string[]; personal?: Empleado[]; barra?: boolean; llegadas?: boolean };

function partida(op: Opciones = {}): Partida {
  const b: Balance = structuredClone(balance);
  if (!op.llegadas) b.jornada.primerClienteSegundos = 9999;
  const p = Partida.nueva(b, layout, 11);
  p.estado.inventario.length = 0;
  for (const tipo of TIPOS_INGREDIENTE) p.inventario.meter(tipo, 30, 99);
  p.estado.caja = 2000;
  p.estado.local = 'mediano';
  p.estado.barra = op.barra ?? true;
  p.estado.menu = (op.menu ?? ['ensalada', 'cerveza', 'cubaLibre', 'mojito', 'pinaColada']).map((recetaId) => ({ recetaId, factor: 1 }));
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

function empleado(rol: Empleado['rol']): Empleado {
  return { id: `e-${rol}`, nombre: 'Prueba', rol, velocidad: 1, destreza: 1, salario: 30, dias: 0, color: 0x333333 };
}

/** Echa en la copa de la mano los ingredientes en ese orden. */
function echar(r: Restaurant, pasos: string[]): void {
  for (const p of pasos) {
    if (p === 'hielo') {
      r.interactuar('hielo');
      continue;
    }
    const e = r.estaciones.find((x) => x.tipo === 'botellero' && x.botellas.includes(p))!;
    r.tomarDe(e.id, e.botellas.indexOf(p));
  }
}

function pedirEnBarra(r: Restaurant, recetas: string[]) {
  const c = r.crearCliente(recetas, 'bar');
  avanzar(r, 12);
  expect(c.fase).toBe('pidiendo');
  r.interactuar(c.mesaId!);
  return c;
}

const copa = (pasos: string[], agitado = 0, licuado = 0): Coctel => ({ clase: 'coctel', pasos, agitado, licuado });

describe('Fase 6 – barra de bar', () => {
  it('la barra necesita el local mediano y añade estaciones y taburetes', () => {
    const p = partida({ barra: false });
    p.estado.local = 'pequeno';
    p.empezarDia();
    expect(aplicarGestion(p, 'barra', '')).toEqual({ ok: false, motivo: 'Necesitas el local mediano' });
    p.estado.local = 'mediano';
    const caja = p.caja;
    expect(aplicarGestion(p, 'barra', '').ok).toBe(true);
    expect(p.caja).toBe(caja - balance.bar.precio);
    const r = p.jornada!;
    expect(r.estaciones.map((e) => e.tipo)).toEqual(expect.arrayContaining(['copas', 'botellero', 'hielo', 'licuadora', 'coctelera']));
    expect(r.mesas.filter((m) => m.barra)).toHaveLength(4);
    expect(aplicarGestion(p, 'barra', '')).toEqual({ ok: false, motivo: 'Ya tienes la barra' });
  });

  it('la coctelería pide cerveza y vino y la barra; la de autor, 4★', () => {
    const p = Partida.nueva(balance, layout, 3);
    p.estado.caja = 5000;
    for (let i = 0; i < 40; i += 1) p.estado.resenas.push({ clienteId: 0, dia: 0, estrellas: 5, motivo: '' });
    expect(p.motivoLicencia('cocteleria')).toBe('Antes necesitas la licencia de cerveza y vino');
    expect(p.comprarLicencia('cervezaVino').ok).toBe(true);
    expect(p.motivoLicencia('cocteleria')).toBe('Necesitas la barra de bar (pestaña Local)');
    p.estado.local = 'mediano';
    expect(p.comprarBarra().ok).toBe(true);
    expect(p.comprarLicencia('cocteleria').ok).toBe(true);
    expect(p.recetaConLicencia('mojito')).toBe(true);
    expect(p.motivoLicencia('cocteleriaAutor')).toBeNull();
  });

  it('el bartender solo se presenta con barra y no cambia los candidatos de siempre', () => {
    const sin = partida({ barra: false });
    const antes = Partida.nueva(balance, layout, 11).candidatos();
    expect(sin.candidatos().map((c) => c.rol)).toEqual(antes.map((c) => c.rol));
    const roles = new Set<string>();
    const con = partida();
    for (let d = 1; d < 30; d += 1) {
      con.estado.dia = d;
      for (const c of con.candidatos()) roles.add(c.rol);
    }
    expect(roles.has('bartender')).toBe(true);
  });

  it('al reabrir tras una quiebra se pierde la barra con el local', () => {
    const p = partida();
    p.estado.quebrado = true;
    p.reabrir(40, 2.5);
    expect(p.tieneBarra).toBe(false);
  });
});

describe('Fase 6 – cócteles', () => {
  it('una cuba libre se monta directa en la copa y se paga cada ingrediente', () => {
    const r = jornada();
    const c = pedirEnBarra(r, ['cubaLibre']);
    const caja = r.ctx.cuenta.caja;
    r.interactuar('copas');
    expect(r.enMano).toEqual(copa([]));
    echar(r, ['hielo', 'ron', 'cola', 'lima']);
    expect(r.ctx.cuenta.caja).toBeCloseTo(caja - 1.2 - 0.3 - 0.2);
    r.interactuar(c.mesaId!);
    expect(r.enMano).toBeNull();
    expect(c.fase).toBe('comiendo');
    expect(c.servidos[0].calidad).toBeGreaterThanOrEqual(95);
    expect(r.mesa(c.mesaId!)!.bebidas).toEqual(['cubaLibre']);
    expect(r.stats.cocteles).toBe(1);
  });

  it('sin copa no se echa nada y no se repite ingrediente', () => {
    const r = jornada();
    const ev = () => r.sacarEventos().filter((e) => e.tipo === 'invalido').map((e) => (e as { motivo: string }).motivo);
    r.sacarEventos();
    r.interactuar('hielo');
    expect(ev()).toEqual(['Coge primero una copa']);
    r.interactuar('copas');
    echar(r, ['ron', 'ron']);
    expect(ev()).toEqual(['Ya lleva ron']);
    expect((r.enMano as Coctel).pasos).toEqual(['ron']);
    // A la basura: se vacía y la copa vuelve a estar lista.
    r.interactuar('basura');
    expect(r.enMano).toEqual(copa([]));
    r.interactuar('copas');
    expect(r.enMano).toBeNull();
  });

  it('el mojito hay que agitarlo: soltar en el punto justo da la mejor calidad', () => {
    const calidadCon = (agitar: number) => {
      const r = jornada();
      const c = pedirEnBarra(r, ['mojito']);
      r.interactuar('copas');
      echar(r, ['menta', 'azucar', 'lima', 'ron', 'hielo']);
      r.sacarEventos();
      r.interactuar(c.mesaId!);
      expect(r.sacarEventos().some((e) => e.tipo === 'invalido' && e.motivo === 'Falta agitarlo en la coctelera')).toBe(true);
      r.interactuar('coctelera');
      expect(r.estacion('coctelera')!.objeto?.clase).toBe('coctel');
      for (let t = 0; t < agitar - 1e-9; t += 0.1) r.usar('coctelera', 0.1);
      r.interactuar('coctelera');
      r.interactuar(c.mesaId!);
      expect(c.fase).toBe('comiendo');
      return c.servidos[0].calidad;
    };
    const justo = calidadCon(2.0); // agitado ≈ 0,91
    const poco = calidadCon(0.8); // ≈ 0,36
    const mucho = calidadCon(4); // aguado
    expect(justo).toBeGreaterThanOrEqual(95);
    expect(poco).toBeLessThan(justo - 20);
    expect(mucho).toBeLessThan(justo - 20);
  });

  it('el orden de los ingredientes cuenta', () => {
    const cfg = balance.bar;
    const mojito = balance.recetas.find((r) => r.id === 'mojito')! as never;
    const bien = copa(['menta', 'azucar', 'lima', 'ron', 'hielo'], 0.9);
    const mal = copa(['ron', 'menta', 'azucar', 'lima', 'hielo'], 0.9);
    expect(recetaDelCoctel(mal, balance.recetas as never)?.id).toBe('mojito');
    expect(penalizacionCoctel(cfg, bien, mojito).puntos).toBe(0);
    const p = penalizacionCoctel(cfg, mal, mojito);
    expect(p.puntos).toBe(cfg.penalizacionOrdenMax);
    expect(p.motivo).toBe('Ingredientes en otro orden');
  });

  it('la piña colada se licúa sola y se agua si se deja demasiado', () => {
    const r = jornada();
    const c = pedirEnBarra(r, ['pinaColada']);
    r.interactuar('copas');
    echar(r, ['ron', 'pina', 'coco', 'hielo']);
    r.interactuar('licuadora');
    avanzar(r, 1);
    r.interactuar('licuadora');
    expect(motivoNoListo(balance.bar, r.enMano as Coctel, r.recetas)).toBe('Falta pasarlo por la licuadora');
    r.interactuar('licuadora');
    avanzar(r, 2.5);
    r.interactuar('licuadora');
    r.interactuar(c.mesaId!);
    expect(c.servidos[0].calidad).toBeGreaterThanOrEqual(90);

    const aguado = copa(['ron', 'pina', 'coco', 'hielo'], 0, 4);
    const receta = balance.recetas.find((x) => x.id === 'pinaColada')! as never;
    expect(penalizacionCoctel(balance.bar, aguado, receta).motivo).toBe('Demasiada licuadora: aguado');
  });
});

describe('Fase 6 – turno de noche', () => {
  it('tras el servicio abre el bar: solo vienen clientes de bar y se sientan en la barra', () => {
    const p = partida({ llegadas: true });
    const r = p.empezarDia();
    r.abrir();
    avanzar(r, 60);
    expect(r.clientes.every((c) => !c.tipo.deNoche)).toBe(true);
    expect(r.clientes.every((c) => !c.mesaId || !r.mesa(c.mesaId)!.barra)).toBe(true);
    r.tiempo = r.duracion;
    avanzar(r, balance.jornada.segundosGraciaCierre + 1);
    expect(r.fase).toBe('noche');
    expect(r.turnoNoche).toBe(true);
    avanzar(r, 30);
    const deNoche = r.clientes.filter((c) => c.tipo.deNoche);
    expect(deNoche.length).toBeGreaterThan(0);
    expect(r.clientes.every((c) => c.tipo.deNoche)).toBe(true);
    // Lo que piden son bebidas de bar del menú.
    const bar = r.bebidasBar.map((x) => x.id);
    expect(deNoche.every((c) => c.pedido.every((x) => bar.includes(x)))).toBe(true);
    expect(r.mesa(deNoche[0].mesaId!)!.barra).toBe(true);
    avanzar(r, balance.bar.duracionNoche + balance.jornada.segundosGraciaCierre + 2);
    expect(r.terminada).toBe(true);
    const resumen = p.cerrarDia();
    const base = balance.gastos.electricidadBase + balance.gastos.electricidadPorFuego * 3;
    expect(resumen.electricidad).toBeCloseTo(base + balance.bar.luzNoche);
    expect(resumen.avisos.some((a) => a.startsWith('El bar abrió de noche') || a.startsWith('Bar de noche'))).toBe(true);
  });

  it('sin bebidas de bar en el menú el bar no abre', () => {
    const p = partida({ menu: ['ensalada', 'refresco'] });
    const r = p.empezarDia();
    r.abrir();
    r.tiempo = r.duracion;
    avanzar(r, 1);
    expect(r.terminada).toBe(true);
    expect(p.cerrarDia().avisos).toContain('El bar no abrió de noche: pon cerveza, vino o cócteles en el menú');
  });

  it('un cliente de bar cobra en la noche y cuenta como venta del bar', () => {
    const r = jornada();
    r.tiempo = r.duracion;
    avanzar(r, 1);
    expect(r.fase).toBe('noche');
    const c = pedirEnBarra(r, ['cerveza']);
    r.tomarDe('bebidas', r.bebidasMaquina.findIndex((x) => x.id === 'cerveza'));
    r.interactuar(c.mesaId!);
    avanzar(r, balance.clientes.segundosComiendo + 0.5);
    r.interactuar(c.mesaId!);
    expect(r.stats.clientesBar).toBe(1);
    expect(r.stats.ventasBar).toBeGreaterThan(0);
  });
});

describe('Fase 6 – bartender', () => {
  it('atiende la barra entera: nota, cóctel agitado en su punto, servir y cobrar', () => {
    const r = jornada({ menu: ['ensalada', 'mojito'], personal: [empleado('bartender')] });
    const c = r.crearCliente(['mojito'], 'bar');
    avanzar(r, 90);
    expect(c.servidos).toHaveLength(1);
    expect(c.servidos[0].calidad).toBeGreaterThanOrEqual(80);
    avanzar(r, 40);
    expect(r.stats.atendidos).toBe(1);
    expect(r.stats.cocteles).toBe(1);
  });

  it('prepara los cócteles de las mesas y el camarero le deja la barra', () => {
    const r = jornada({ menu: ['ensalada', 'cubaLibre', 'pinaColada', 'refresco'], personal: [empleado('bartender'), empleado('camarero')] });
    const mesa = r.crearCliente(['ensalada', 'pinaColada'], 'normal');
    const barra = r.crearCliente(['refresco'], 'bar');
    avanzar(r, 100);
    expect(mesa.servidos.map((s) => s.recetaId)).toEqual(['pinaColada']);
    expect(barra.servidos.map((s) => s.recetaId)).toEqual(['refresco']);
    // El camarero solo trabajó en las mesas del comedor.
    const camarero = r.plantilla.bots.find((b) => b.empleado.rol === 'camarero')!;
    expect(camarero.z).toBeGreaterThan(-1.5);
  });
});
