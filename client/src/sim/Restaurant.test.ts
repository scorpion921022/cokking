import { describe, expect, it } from 'vitest';
import balance from '../config/balance.json';
import layout from '../config/layout.json';
import { createSeededRandom } from '../utils/random';
import { Restaurant } from './Restaurant';
import type { Balance } from './types';

function nuevo(ajustes?: (b: Balance) => void): Restaurant {
  const b: Balance = structuredClone(balance);
  // Sin llegadas automáticas: cada prueba crea sus clientes.
  b.jornada.primerClienteSegundos = 9999;
  ajustes?.(b);
  return new Restaurant(b, layout, createSeededRandom(7));
}

function avanzar(r: Restaurant, segundos: number, paso = 0.1): void {
  for (let t = 0; t < segundos; t += paso) r.update(paso);
}

function cortarEn(r: Restaurant, tabla: string, dispensador: string): void {
  r.interactuar(dispensador);
  r.interactuar(tabla);
  for (let i = 0; i < 30; i += 1) r.usar(tabla, 0.1);
}

describe('Restaurante – fase 0', () => {
  it('prepara una ensalada, la sirve y cobra con propina y reseña', () => {
    const r = nuevo();
    const cliente = r.crearCliente('ensalada');
    avanzar(r, 10);
    expect(cliente.fase).toBe('pidiendo');

    r.interactuar(cliente.mesaId!);
    expect(cliente.fase).toBe('esperandoComida');

    cortarEn(r, 'tabla-1', 'nevera-lechuga');
    cortarEn(r, 'tabla-2', 'nevera-tomate');
    expect(r.estacion('tabla-1')!.objeto).toMatchObject({ tipo: 'lechuga', estado: 'cortado' });

    r.interactuar('platos');
    r.interactuar('tabla-1');
    r.interactuar('tabla-2');
    expect(r.enMano).toMatchObject({ clase: 'plato', contenido: [{ tipo: 'lechuga' }, { tipo: 'tomate' }] });

    r.interactuar(cliente.mesaId!);
    expect(cliente.fase).toBe('comiendo');
    expect(cliente.calidad).toBe(100);
    expect(r.enMano).toBeNull();

    avanzar(r, balance.clientes.segundosComiendo + 0.2);
    expect(cliente.fase).toBe('esperandoCuenta');
    r.interactuar(cliente.mesaId!);

    expect(r.dinero).toBeGreaterThan(8);
    expect(r.stats.atendidos).toBe(1);
    expect(r.resenas.at(-1)?.estrellas).toBe(5);
    // Deja un plato sucio: la mesa no admite cliente nuevo hasta recogerlo.
    expect(r.mesa(cliente.mesaId!)!.objeto).toMatchObject({ sucio: true });
  });

  it('rechaza el plato equivocado sin quitárselo al jugador', () => {
    const r = nuevo();
    const cliente = r.crearCliente('hamburguesa');
    avanzar(r, 10);
    r.interactuar(cliente.mesaId!);
    cortarEn(r, 'tabla-1', 'nevera-lechuga');
    cortarEn(r, 'tabla-2', 'nevera-tomate');
    r.interactuar('platos');
    r.interactuar('tabla-1');
    r.interactuar('tabla-2');
    r.interactuar(cliente.mesaId!);
    expect(cliente.fase).toBe('esperandoComida');
    expect(r.enMano?.clase).toBe('plato');
    expect(r.sacarEventos().some((e) => e.tipo === 'platoEquivocado')).toBe(true);
  });

  it('la carne se cocina, se quema y acaba en incendio que se apaga con el extintor', () => {
    const r = nuevo();
    const cfg = balance.estaciones;
    r.interactuar('nevera-carne');
    r.interactuar('plancha-1');
    avanzar(r, cfg.segundosCoccion + 0.2);
    expect(r.estacion('plancha-1')!.objeto).toMatchObject({ estado: 'cocinado' });

    avanzar(r, cfg.segundosHastaQuemar);
    expect(r.estacion('plancha-1')!.objeto).toMatchObject({ estado: 'quemado' });

    avanzar(r, cfg.segundosHastaFuego + 0.2);
    const plancha = r.estacion('plancha-1')!;
    expect(plancha.enLlamas).toBe(true);
    expect(r.stats.incendios).toBe(1);

    // Sin extintor no se puede apagar ni coger.
    expect(r.usar('plancha-1', 1)).toBe(false);
    r.interactuar('extintor');
    expect(r.enMano?.clase).toBe('extintor');
    for (let i = 0; i < 30; i += 1) r.usar('plancha-1', 0.1);
    expect(plancha.enLlamas).toBe(false);
    expect(plancha.objeto).toBeNull();
  });

  it('una hamburguesa con carne quemada baja la calidad y la reseña lo dice', () => {
    const r = nuevo();
    const cliente = r.crearCliente('hamburguesa');
    avanzar(r, 10);
    r.interactuar(cliente.mesaId!);
    r.interactuar('nevera-carne');
    r.interactuar('plancha-1');
    avanzar(r, balance.estaciones.segundosCoccion + balance.estaciones.segundosHastaQuemar + 0.2);
    cortarEn(r, 'tabla-1', 'nevera-lechuga');
    r.interactuar('platos');
    r.interactuar('plancha-1');
    r.interactuar('despensa-pan');
    r.interactuar('tabla-1');
    r.interactuar(cliente.mesaId!);
    expect(cliente.fase).toBe('comiendo');
    expect(cliente.calidad).toBeLessThanOrEqual(55);
    avanzar(r, balance.clientes.segundosComiendo + 0.2);
    r.interactuar(cliente.mesaId!);
    expect(r.resenas.at(-1)).toMatchObject({ motivo: 'La comida estaba quemada' });
    expect(r.stats.platosQuemados).toBe(1);
  });

  it('un cliente sin atender se va enfadado, no paga y deja 1 estrella', () => {
    const r = nuevo();
    const cliente = r.crearCliente('ensalada');
    avanzar(r, 10 + balance.clientes.paciencia.pedir);
    expect(cliente.enfadado).toBe(true);
    expect(r.stats.perdidos).toBe(1);
    expect(r.dinero).toBe(0);
    expect(r.resenas.at(-1)).toMatchObject({ estrellas: 1, motivo: 'Nadie me tomó el pedido' });
  });

  it('sin mesas libres el cliente espera en la cola y se sienta cuando se recoge la mesa', () => {
    const r = nuevo((b) => {
      b.clientes.paciencia.cola = 999;
    });
    const sentados = layout.mesas.map(() => r.crearCliente('ensalada'));
    const enCola = r.crearCliente('ensalada');
    expect(enCola.fase).toBe('cola');

    // El primero se va enfadado sin dejar plato: la mesa queda libre.
    avanzar(r, 10 + balance.clientes.paciencia.pedir + 0.5);
    expect(sentados.every((c) => c.enfadado)).toBe(true);
    expect(enCola.fase === 'yendoAMesa' || enCola.fase === 'pidiendo').toBe(true);
  });

  it('el ciclo de platos: sin limpios no se puede servir hasta fregar', () => {
    const r = nuevo();
    const rack = r.estacion('platos')!;
    const fregadero = r.estacion('fregadero')!;
    for (let i = 0; i < balance.estaciones.platosLimpiosIniciales; i += 1) {
      r.interactuar('platos');
      r.interactuar(`encimera-${i + 4}`);
    }
    expect(rack.pila).toBe(0);
    r.interactuar('platos');
    expect(r.enMano).toBeNull();

    // Un plato sucio va al fregadero y vuelve limpio a la pila.
    r.enMano = { clase: 'plato', sucio: true, contenido: [] };
    r.interactuar('fregadero');
    expect(fregadero.pila).toBe(1);
    for (let i = 0; i < 30; i += 1) r.usar('fregadero', 0.1);
    expect(fregadero.pila).toBe(0);
    expect(rack.pila).toBe(1);
  });

  it('la jornada termina a la hora y deja de aceptar acciones', () => {
    const r = nuevo();
    avanzar(r, balance.jornada.duracionSegundos + 0.5, 0.5);
    expect(r.terminada).toBe(true);
    r.interactuar('nevera-carne');
    expect(r.enMano).toBeNull();
  });

  it('es determinista con la misma semilla', () => {
    const correr = () => {
      const r = new Restaurant(structuredClone(balance), layout, createSeededRandom(42));
      avanzar(r, 120, 0.25);
      return r.resenas.map((x) => x.clienteId + ':' + x.estrellas).join(',') + '|' + r.stats.perdidos;
    };
    expect(correr()).toBe(correr());
  });
});
