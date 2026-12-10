import { describe, expect, it } from 'vitest';
import balanceJson from '../config/balance.json';
import layoutJson from '../config/layout.json';
import { aplicarJornada, aplicarPartida } from './Espejo';
import { Partida } from './Partida';
import { EMPLEO, media, motivoOferta, sueldosDelDia, type Contrato, type PagoSueldo } from './Empleo';
import { Sala } from './Sala';
import type { Balance, Layout } from './types';

const balance = balanceJson as Balance;
const layout = layoutJson as Layout;

function sala(): Sala {
  const b: Balance = structuredClone(balance);
  b.jornada.primerClienteSegundos = 9999;
  return new Sala(Partida.nueva(b, layout, 5));
}

function avanzar(s: Sala, segundos: number) {
  const eventos = [];
  for (let t = 0; t < segundos; t += 0.05) eventos.push(...s.tick(0.05));
  return eventos;
}

/** Pone a un socio delante de una estación o mesa. */
function ir(s: Sala, id: string, a: string) {
  const r = s.jornada;
  const o = r.estacion(a) ?? r.mesa(a)!;
  s.intencion(id, { t: 'mover', x: o.x, z: o.z + (o.z < -1.5 ? 0.95 : -0.95), rumbo: 0, andando: false });
}

describe('Ciudad viva – salir a la calle sin dejar el restaurante', () => {
  it('el socio sale por la puerta, no actúa desde fuera y vuelve a entrar por ella', () => {
    const s = sala();
    s.entrar('a', 'ana', 'Ana');
    // Con algo en las manos no se sale.
    ir(s, 'a', 'nevera-verduras');
    s.intencion('a', { t: 'tomarDe', id: 'nevera-verduras', indice: 0 });
    s.intencion('a', { t: 'calle', fuera: true });
    expect(s.jugadores.get('a')!.fuera).toBe(false);
    ir(s, 'a', 'basura');
    s.intencion('a', { t: 'interactuar', id: 'basura' });
    expect(s.jugadores.get('a')!.actor.mano).toBeNull();
    s.intencion('a', { t: 'calle', fuera: true });
    const ana = s.jugadores.get('a')!;
    expect(ana.fuera).toBe(true);
    expect(s.completa().jugadores![0].fuera).toBe(true);
    // Desde la calle no coge nada, pero el restaurante sigue (y puede abrirse).
    ir(s, 'a', 'nevera-verduras');
    s.intencion('a', { t: 'tomarDe', id: 'nevera-verduras', indice: 0 });
    expect(ana.actor.mano).toBeNull();
    s.intencion('a', { t: 'abrir' });
    expect(s.jornada.fase).toBe('servicio');
    s.tick(0.05);
    expect(s.jornada.jugadores).toHaveLength(0);
    // Vuelve: aparece en la puerta del local.
    s.intencion('a', { t: 'calle', fuera: false });
    expect(ana.fuera).toBe(false);
    expect(ana.x).toBe(layout.puerta.x);
    s.tick(0.05);
    expect(s.jornada.jugadores).toHaveLength(1);
  });
});

describe('Fase 3 – sala de equipo', () => {
  it('dos socios cocinan juntos una ensalada y comparten la caja', () => {
    const s = sala();
    s.entrar('a', 'ana', 'Ana');
    s.entrar('b', 'beto', 'Beto');
    s.intencion('a', { t: 'abrir' });
    const r = s.jornada;
    const c = r.crearCliente(['ensalada'], 'normal');
    avanzar(s, 10);
    ir(s, 'a', c.mesaId!);
    s.intencion('a', { t: 'interactuar', id: c.mesaId! });
    expect(c.fase).toBe('esperandoComida');

    // Ana corta la lechuga y Beto el tomate, a la vez.
    ir(s, 'a', 'nevera-verduras');
    s.intencion('a', { t: 'tomarDe', id: 'nevera-verduras', indice: 1 });
    ir(s, 'b', 'nevera-verduras');
    s.intencion('b', { t: 'tomarDe', id: 'nevera-verduras', indice: 0 });
    expect(s.jugadores.get('a')!.actor.mano).toMatchObject({ tipo: 'lechuga' });
    expect(s.jugadores.get('b')!.actor.mano).toMatchObject({ tipo: 'tomate' });
    ir(s, 'a', 'tabla-1');
    s.intencion('a', { t: 'interactuar', id: 'tabla-1' });
    ir(s, 'b', 'tabla-2');
    s.intencion('b', { t: 'interactuar', id: 'tabla-2' });
    s.intencion('a', { t: 'usar', id: 'tabla-1' });
    s.intencion('b', { t: 'usar', id: 'tabla-2' });
    avanzar(s, 3);
    expect(r.estacion('tabla-1')!.objeto).toMatchObject({ estado: 'cortado' });
    expect(r.estacion('tabla-2')!.objeto).toMatchObject({ estado: 'cortado' });

    // Beto emplata y sirve.
    ir(s, 'b', 'platos');
    s.intencion('b', { t: 'interactuar', id: 'platos' });
    ir(s, 'b', 'tabla-1');
    s.intencion('b', { t: 'interactuar', id: 'tabla-1' });
    ir(s, 'b', 'tabla-2');
    s.intencion('b', { t: 'interactuar', id: 'tabla-2' });
    ir(s, 'b', c.mesaId!);
    s.intencion('b', { t: 'interactuar', id: c.mesaId! });
    expect(c.fase).toBe('comiendo');
    const caja = s.partida.caja;
    avanzar(s, 8);
    ir(s, 'a', c.mesaId!);
    s.intencion('a', { t: 'interactuar', id: c.mesaId! });
    expect(s.partida.caja).toBeGreaterThan(caja);
  });

  it('no se puede interactuar de lejos y los avisos van a quien actúa', () => {
    const s = sala();
    s.entrar('a', 'ana', 'Ana');
    s.entrar('b', 'beto', 'Beto');
    s.intencion('a', { t: 'mover', x: 5, z: 3, rumbo: 0, andando: false });
    s.intencion('a', { t: 'interactuar', id: 'platos' });
    expect(s.jugadores.get('a')!.actor.mano).toBeNull();
    ir(s, 'b', 'tabla-1');
    s.intencion('b', { t: 'interactuar', id: 'tabla-1' }); // manos vacías y tabla vacía: nada
    ir(s, 'b', 'fregadero');
    s.intencion('b', { t: 'interactuar', id: 'fregadero' });
    const eventos = s.tick(0.05);
    expect(eventos).toContainEqual({ tipo: 'invalido', motivo: 'Acércate más', de: 'a' });
    expect(eventos).toContainEqual(expect.objectContaining({ tipo: 'invalido', de: 'b' }));
  });

  it('la gestión pasa por el servidor y el dinero es uno solo', () => {
    const s = sala();
    s.entrar('a', 'ana', 'Ana');
    s.entrar('b', 'beto', 'Beto');
    const caja = s.partida.caja;
    expect(s.intencion('a', { t: 'gestion', accion: 'licencia', valor: 'refrescos' })).toEqual({ ok: true, mensaje: 'Licencia comprada' });
    expect(s.intencion('b', { t: 'gestion', accion: 'licencia', valor: 'refrescos' })).toMatchObject({ ok: false });
    expect(s.partida.caja).toBe(caja - 30);
    expect(s.intencion('b', { t: 'gestion', accion: 'trampa', valor: '' })).toEqual({ ok: false, motivo: 'Acción desconocida' });
  });

  it('al reconectar con otra sesión recupera su chef y lo que llevaba', () => {
    const s = sala();
    s.entrar('a', 'ana', 'Ana');
    ir(s, 'a', 'platos');
    s.intencion('a', { t: 'interactuar', id: 'platos' });
    s.desconectar('a');
    expect(s.conectados).toBe(0);
    const j = s.entrar('a2', 'ana', 'Ana');
    expect(j.actor.mano).toMatchObject({ clase: 'plato' });
    expect(s.jugadores.size).toBe(1);
    expect(s.conectados).toBe(1);
  });

  it('cierre del día y paso al siguiente para todo el equipo', () => {
    const s = sala();
    s.entrar('a', 'ana', 'Ana');
    s.intencion('a', { t: 'abrir' });
    s.jornada.tiempo = s.jornada.duracion;
    avanzar(s, 2);
    expect(s.fase).toBe('resumen');
    expect(s.resumen!.dia).toBe(1);
    s.intencion('a', { t: 'siguienteDia' });
    expect(s.fase).toBe('jugando');
    expect(s.partida.dia).toBe(2);
    expect(s.jornada.fase).toBe('preparacion');
  });

  it('instantáneas: solo viajan las secciones que cambian y el espejo reproduce la jornada', () => {
    const s = sala();
    s.entrar('a', 'ana', 'Ana');
    s.entrar('b', 'beto', 'Beto');
    expect(Object.keys(s.cambios()!)).toContain('estaciones');
    expect(s.cambios()).toBeNull();
    ir(s, 'b', 'platos');
    s.intencion('b', { t: 'interactuar', id: 'platos' });
    const delta = s.cambios()!;
    expect(Object.keys(delta).sort()).toEqual(['estaciones', 'jugadores']);

    // El espejo de Ana ve el plato en las manos de Beto, no en las suyas.
    const espejo = Partida.cargar(balance, layout, JSON.stringify(s.completa().partida))!;
    const r = espejo.empezarDia();
    const todo = s.completa();
    aplicarPartida(espejo, todo.partida!);
    aplicarJornada(r, todo, 'a');
    expect(r.jugador.mano).toBeNull();
    expect(r.otrosActores[0].mano).toMatchObject({ clase: 'plato' });
    expect(r.estacion('platos')!.pila).toBe(s.jornada.estacion('platos')!.pila);
    // La compra hecha en el servidor llega al espejo (misma caja y stock).
    s.intencion('a', { t: 'gestion', accion: 'comprar', valor: 'papa' });
    aplicarPartida(espejo, s.cambios()!.partida!);
    expect(espejo.caja).toBe(s.partida.caja);
    expect(espejo.inventario.cantidad('papa')).toBe(s.partida.inventario.cantidad('papa'));
  });
});

describe('Fase 5 – jugadores contratados', () => {
  const beto: Contrato = { cuenta: 'Beto', nombre: 'Beto', rol: 'cocinero', salario: 35, desde: '', dias: 0 };
  const carla: Contrato = { cuenta: 'Carla', nombre: 'Carla', rol: 'camarero', salario: 26, desde: '', dias: 0 };

  function salaConEmpleados(contratos: Contrato[], pagos: PagoSueldo[]): Sala {
    const b: Balance = structuredClone(balance);
    b.jornada.primerClienteSegundos = 9999;
    return new Sala(Partida.nueva(b, layout, 5), () => {}, { contratos: () => contratos, alSueldo: (p) => pagos.push(p) });
  }

  it('el contratado cocina y abre, pero no toca la caja ni las compras', () => {
    const s = salaConEmpleados([beto], []);
    s.entrar('b', 'Beto', 'Beto', 1, 'contratado');
    const caja = s.partida.caja;
    const r = s.intencion('b', { t: 'gestion', accion: 'comprar', valor: 'papa' });
    expect(r).toMatchObject({ ok: false });
    expect(r && !r.ok && r.motivo).toMatch(/socios/);
    expect(s.partida.caja).toBe(caja);
    ir(s, 'b', 'nevera-verduras');
    s.intencion('b', { t: 'tomarDe', id: 'nevera-verduras', indice: 0 });
    expect(s.jugadores.get('b')!.actor.mano).not.toBeNull();
    s.intencion('b', { t: 'abrir' });
    expect(s.jornada.fase).toBe('servicio');
    expect(s.completa().jugadores![0].rol).toBe('contratado');
  });

  it('al cierre cobra quien estuvo dentro; el ausente no; sale de la caja', () => {
    const pagos: PagoSueldo[] = [];
    const s = salaConEmpleados([beto, carla], pagos);
    s.entrar('a', 'Ana', 'Ana');
    s.entrar('b', 'Beto', 'Beto', 1, 'contratado');
    s.entrar('c', 'Carla', 'Carla', 1, 'contratado');
    s.intencion('a', { t: 'abrir' });
    // Carla sale a la calle casi todo el servicio: no llega al mínimo.
    avanzar(s, 2);
    s.intencion('c', { t: 'calle', fuera: true });
    avanzar(s, 8);
    expect(s.presencia.get('beto')).toBeGreaterThan(9);
    const caja = s.partida.caja;
    s.jornada.tiempo = s.jornada.duracion;
    avanzar(s, 30);
    expect(s.fase).toBe('resumen');
    expect(pagos).toEqual([expect.objectContaining({ cuenta: 'Beto', importe: 35, presente: true })]);
    expect(s.sueldos!.find((p) => p.cuenta === 'Carla')).toMatchObject({ presente: false, importe: 0 });
    expect(s.resumen!.salarios).toBe(35);
    expect(s.resumen!.cajaFinal).toBeLessThanOrEqual(caja - 35);
    expect(s.resumen!.avisos.join(' ')).toMatch(/Beto cobró 35/);
    expect(s.resumen!.avisos.join(' ')).toMatch(/Carla no vino/);
    // El día siguiente empieza de cero.
    s.intencion('a', { t: 'siguienteDia' });
    expect(s.presencia.size).toBe(0);
    expect(s.servicioHoy).toBe(0);
  });

  it('despedir a mitad de día paga el día si ya trabajó y lo saca del local', () => {
    const pagos: PagoSueldo[] = [];
    const s = salaConEmpleados([beto], pagos);
    s.entrar('a', 'Ana', 'Ana');
    s.entrar('b', 'Beto', 'Beto', 1, 'contratado');
    s.intencion('a', { t: 'abrir' });
    avanzar(s, 3);
    const caja = s.partida.caja;
    expect(s.despedirJugador(beto)).toBe(35);
    expect(s.jugadores.has('b')).toBe(false);
    expect(s.partida.caja).toBeCloseTo(caja - 35, 2);
    expect(pagos).toHaveLength(1);
    // Sin haber trabajado hoy no se paga nada.
    s.entrar('c', 'Carla', 'Carla', 1, 'contratado');
    expect(s.despedirJugador(carla)).toBe(0);
  });
});

describe('Fase 5 – reglas de empleo', () => {
  it('salario mínimo por puesto y sueldos por presencia', () => {
    expect(motivoOferta('cocinero', EMPLEO.salarioMinimo.cocinero - 1)).toMatch(/mínimo/);
    expect(motivoOferta('cocinero', EMPLEO.salarioMinimo.cocinero)).toBeNull();
    expect(motivoOferta('sumiller' as never, 50)).toMatch(/puesto/);
    expect(motivoOferta('camarero', 25.5)).toMatch(/entero/);
    expect(motivoOferta('camarero', EMPLEO.salarioMaximo + 1)).toMatch(/Como mucho/);
    const c: Contrato = { cuenta: 'Eva', nombre: 'Eva', rol: 'ayudante', salario: 22, desde: '', dias: 0 };
    const justo = new Map([['eva', 100 * EMPLEO.presenciaMinima]]);
    expect(sueldosDelDia([c], justo, 100)[0]).toMatchObject({ presente: true, importe: 22 });
    expect(sueldosDelDia([c], new Map([['eva', 10]]), 100)[0]).toMatchObject({ presente: false, importe: 0 });
    expect(media([5, 4, 4])).toBe(4.3);
    expect(media([])).toBeNull();
  });
});

describe('Fase 6 – bar en equipo', () => {
  function salaConBar(): Sala {
    const s = sala();
    const e = s.partida.estado;
    e.local = 'mediano';
    e.caja = 2000;
    e.menu.push({ recetaId: 'cerveza', factor: 1 }, { recetaId: 'mojito', factor: 1 });
    expect(s.partida.comprarBarra().ok).toBe(true);
    return s;
  }

  it('el socio entra en la sala del bar, el espejo la ve y la instantánea lleva la noche', () => {
    const s = salaConBar();
    s.entrar('a', 'ana', 'Ana');
    s.intencion('a', { t: 'mover', x: 12.5, z: -3, rumbo: 0, andando: false });
    expect(s.jugadores.get('a')!.x).toBe(12.5);
    s.intencion('a', { t: 'mover', x: 7.5, z: -3.1, rumbo: 0, andando: false });
    s.intencion('a', { t: 'interactuar', id: 'copas' });
    expect(s.jugadores.get('a')!.actor.mano?.clase).toBe('coctel');

    s.intencion('a', { t: 'abrir' });
    s.jornada.tiempo = s.jornada.duracion;
    avanzar(s, 1);
    expect(s.jornada.fase).toBe('noche');
    const foto = s.completa();
    expect(foto.jornada!.noche).toBe(true);

    // Un cliente en equipo reconstruye la sala del bar a partir de la instantánea.
    const espejo = Partida.nueva(balance, layout, 5);
    aplicarPartida(espejo, foto.partida!);
    const r = espejo.empezarDia();
    aplicarJornada(r, foto, 'a');
    expect(r.fase).toBe('noche');
    expect(r.turnoNoche).toBe(true);
    expect(r.estacion('coctelera')).toBeDefined();
    expect(r.mesas.filter((m) => m.barra)).toHaveLength(4);
    expect(r.jugador.mano?.clase).toBe('coctel');
  });

  it('de noche otro jugador puede venir a tomar algo, pero no a comer', () => {
    const s = salaConBar();
    s.entrar('a', 'ana', 'Ana');
    s.intencion('a', { t: 'abrir' });
    expect(s.motivoNoComer('pepe', ['cerveza'])).toBe('Pide un plato y, si quieres, una bebida');
    s.jornada.tiempo = s.jornada.duracion;
    avanzar(s, 1);
    expect(s.jornada.fase).toBe('noche');
    expect(s.motivoNoComer('pepe', ['ensalada'])).toBe('De noche solo hay bar: pide una o dos bebidas de bar');
    const v = s.entrarCliente('p', 'pepe', 'Pepe', ['mojito', 'cerveza']);
    expect(typeof v).toBe('object');
    const c = s.jornada.cliente((v as { clienteId: number }).clienteId)!;
    expect(c.tipo.deNoche).toBe(true);
    avanzar(s, 12);
    expect(s.jornada.mesa(c.mesaId!)!.barra).toBe(true);
  });
});
