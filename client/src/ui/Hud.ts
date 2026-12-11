import { NOMBRE_BEBIDA, NOMBRE_INGREDIENTE, nombreBotellaItem, nombreObjeto } from '../sim/items';
import type { Partida, ResumenDia } from '../sim/Partida';
import type { Restaurant } from '../sim/Restaurant';
import type { Cliente, Estacion, Receta, TipoIngrediente } from '../sim/types';
import { Bandeja } from './Bandeja';
import { barra, colorPaciencia } from './WorldOverlay';

export const COLOR_INGREDIENTE: Record<TipoIngrediente, string> = {
  carne: '#7a4527',
  tomate: '#e0402f',
  lechuga: '#6fbf4a',
  pan: '#e1a85a',
  queso: '#f4c542',
  papa: '#c9a26b',
  platano: '#6f9e34',
  pasta: '#e9cf86',
  arroz: '#efe9d8',
  frijoles: '#4b2620',
};

const ESTADO_CORTO: Record<string, string> = {
  cortado: 'cortado',
  cocinado: 'a la plancha',
  frito: 'frito',
  hervido: 'hervido',
};

export const COLOR_BEBIDA: Record<string, string> = {
  refresco: '#c8352b',
  jugo: '#f29a2e',
  cafe: '#5b3a26',
  cerveza: '#e8b23a',
  vino: '#7b1e3a',
  cubaLibre: '#5a2a17',
  mojito: '#7fc46a',
  daiquiri: '#e9e4b8',
  pinaColada: '#f4d25a',
  canchanchara: '#e0a326',
  mulata: '#7b4a2c',
};

/** Color de cada ingrediente de bar (fase 6). */
export const COLOR_BOTELLA: Record<string, string> = {
  ron: '#d9a441',
  cola: '#4a2015',
  pina: '#f6d65a',
  coco: '#efe6d2',
  cacao: '#6b3a22',
  lima: '#9bd35a',
  menta: '#4fae5a',
  azucar: '#f5f1e6',
  miel: '#e0a326',
  hielo: '#bfe6ff',
};

const NOMBRE_METODO = { directo: 'directo en el vaso', agitar: 'agitar en la coctelera', licuar: 'licuadora' };

export function chipsReceta(receta: Receta, detalle = false, corto = false): string {
  if (receta.coctel && !corto) {
    // Los cócteles van en orden: se numeran los pasos.
    const pasos = receta.coctel.pasos
      .map((p, i) => `<span class="chip paso"><i>${i + 1}</i><b style="background:${COLOR_BOTELLA[p] ?? '#888'}"></b>${nombreBotellaItem(p)}</span>`)
      .join('');
    return `${pasos}<span class="chip metodo metodo-${receta.coctel.metodo}">${NOMBRE_METODO[receta.coctel.metodo]}</span>`;
  }
  if (receta.bebida) {
    return `<span class="chip bebida"><b style="background:${COLOR_BEBIDA[receta.bebida] ?? '#888'}"></b>${NOMBRE_BEBIDA[receta.bebida] ?? receta.nombre}</span>`;
  }
  return receta.componentes
    .map((c) => {
      const extra = detalle && ESTADO_CORTO[c.estado] ? ` <small>${ESTADO_CORTO[c.estado]}</small>` : '';
      return `<span class="chip"><b style="background:${COLOR_INGREDIENTE[c.tipo as TipoIngrediente]}"></b>${NOMBRE_INGREDIENTE[c.tipo as TipoIngrediente]}${extra}</span>`;
    })
    .join('');
}

export type Aviso = 'urgente' | 'info' | 'logro';

const NOMBRE_FASE = { preparacion: 'Preparación', servicio: 'Servicio', ultimos: 'Últimos clientes', noche: 'Bar de noche', cerrado: 'Cerrado' };

/** "Mesa 2" o "Barra 3" según dónde se haya sentado. */
export function nombreSitio(sim: Restaurant, mesaId: string | null): string {
  const mesa = sim.mesas.find((m) => m.id === mesaId);
  if (!mesa) return '';
  const lista = sim.mesas.filter((m) => !!m.barra === !!mesa.barra);
  return `${mesa.barra ? 'Barra' : 'Mesa'} ${lista.indexOf(mesa) + 1}`;
}

export type AccionesHud = {
  empezar: () => void;
  continuar: () => void;
  siguienteDia: () => void;
  nuevaPartida: () => void;
  abrir: () => void;
  gestion: () => void;
  elegir: (indice: number) => void;
};

export class Hud {
  private readonly faseTexto = this.el('#hud-fase');
  private readonly reloj = this.el('#hud-reloj');
  private readonly relojBarra = this.el('#hud-reloj-barra');
  private readonly caja = this.el('#hud-caja');
  private readonly reputacion = this.el('#hud-reputacion');
  private readonly botonAbrir = this.el('#boton-abrir') as HTMLButtonElement;
  private readonly tickets = this.el('#tickets');
  private readonly mano = this.el('#hud-mano');
  private readonly pista = this.el('#hud-pista');
  private readonly selector = this.el('#selector');
  private readonly avisos = this.el('#avisos');
  private readonly inicio = this.el('#pantalla-inicio');
  private readonly resumen = this.el('#pantalla-resumen');
  private ticketsHtml = '';
  private selectorHtml = '';
  private cabecera = '';

  constructor(acciones: AccionesHud) {
    this.el('#boton-empezar').addEventListener('click', acciones.empezar);
    this.el('#boton-continuar').addEventListener('click', acciones.continuar);
    this.el('#boton-siguiente').addEventListener('click', acciones.siguienteDia);
    this.el('#boton-nueva').addEventListener('click', acciones.nuevaPartida);
    this.botonAbrir.addEventListener('click', acciones.abrir);
    this.el('#boton-gestion').addEventListener('click', acciones.gestion);
    this.selector.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-indice]');
      if (!b) return;
      e.preventDefault();
      acciones.elegir(Number(b.dataset.indice));
    });
  }

  /** Pantalla de inicio: con partida guardada ofrece continuarla. */
  mostrarInicio(visible: boolean, diaGuardado: number | null = null): void {
    this.inicio.hidden = !visible;
    const continuar = this.el('#boton-continuar');
    continuar.hidden = diaGuardado === null;
    continuar.textContent = diaGuardado ? `Continuar · Día ${diaGuardado}` : 'Continuar';
    this.el('#boton-empezar').textContent = diaGuardado ? 'Nueva partida' : 'Abrir el restaurante';
    this.el('#boton-empezar').classList.toggle('boton-secundario', diaGuardado !== null);
  }

  update(sim: Restaurant, partida: Partida, pista: string, objetivo: Estacion | null): void {
    const restante = sim.restante;
    const total =
      sim.fase === 'preparacion'
        ? sim.balance.jornada.segundosPreparacion
        : sim.fase === 'ultimos'
          ? sim.balance.jornada.segundosGraciaCierre
          : sim.fase === 'noche'
            ? sim.balance.bar.duracionNoche
            : sim.duracion;
    const m = Math.floor(restante / 60);
    const s = Math.floor(restante % 60);
    this.reloj.textContent = `${m}:${s.toString().padStart(2, '0')}`;
    this.relojBarra.style.width = `${(restante / total) * 100}%`;
    this.relojBarra.style.background = sim.fase === 'preparacion' ? '#7fc4e8' : sim.fase === 'noche' ? '#9b7bea' : restante < 30 ? '#e5493a' : '#f2c14e';
    const cabecera = `Día ${sim.ctx.dia} · ${NOMBRE_FASE[sim.fase]}`;
    if (cabecera !== this.cabecera) {
      this.cabecera = cabecera;
      this.faseTexto.textContent = cabecera;
    }
    this.botonAbrir.hidden = sim.fase !== 'preparacion';
    const caja = Math.round(partida.caja);
    this.caja.textContent = `${caja} €`;
    this.caja.classList.toggle('malo', caja < 0);
    const rep = partida.reputacion;
    this.reputacion.innerHTML = `${estrellas(rep)} <small>${rep.toFixed(1).replace('.', ',')}</small>`;
    this.mano.textContent = sim.enMano ? nombreObjeto(sim.enMano) : 'Manos libres';
    this.pista.innerHTML = pista;

    // Selector del dispensador que el chef tiene delante.
    let selector = '';
    if (objetivo?.tipo === 'dispensador') {
      selector = objetivo.ingredientes
        .map((t, i) => {
          const n = sim.ctx.inventario.cantidad(t);
          return `<button type="button" data-indice="${i}" class="${i === objetivo.seleccion ? 'activo' : ''} ${n === 0 ? 'agotado' : ''}">
            <kbd>${i + 1}</kbd><b style="background:${COLOR_INGREDIENTE[t]}"></b>${NOMBRE_INGREDIENTE[t]}<small>${n}</small></button>`;
        })
        .join('');
    } else if (objetivo?.tipo === 'bebidas') {
      selector = sim.bebidasMaquina
        .map((r, i) => `<button type="button" data-indice="${i}" class="${i === objetivo.seleccion ? 'activo' : ''}">
            <kbd>${i + 1}</kbd><b style="background:${COLOR_BEBIDA[r.bebida!] ?? '#888'}"></b>${r.nombre}<small>${(r.coste ?? 0).toString().replace('.', ',')} €</small></button>`)
        .join('');
    } else if (objetivo?.tipo === 'botellero') {
      selector = objetivo.botellas
        .map((id, i) => `<button type="button" data-indice="${i}" class="${i === objetivo.seleccion ? 'activo' : ''}">
            <kbd>${i + 1}</kbd><b style="background:${COLOR_BOTELLA[id] ?? '#888'}"></b>${nombreBotellaItem(id)}</button>`)
        .join('');
    }
    if (selector !== this.selectorHtml) {
      this.selectorHtml = selector;
      this.selector.innerHTML = selector;
      this.selector.hidden = selector === '';
    }

    const html = sim.clientes
      .filter((c) => c.mesaId && (c.fase === 'pidiendo' || c.fase === 'esperandoComida' || c.fase === 'comiendo' || c.fase === 'esperandoCuenta'))
      .map((c) => this.ticket(sim, c))
      .join('');
    if (html !== this.ticketsHtml) {
      this.ticketsHtml = html;
      this.tickets.innerHTML = html;
    }
  }

  private ticket(sim: Restaurant, c: Cliente): string {
    const sitio = nombreSitio(sim, c.mesaId);
    const fraccion = c.paciencia / c.pacienciaMax;
    // Se redondea para no reescribir el DOM en cada fotograma.
    const paso = Math.round(fraccion * 40) / 40;
    const tipo = c.tipo.id !== 'normal' ? ` · <em class="tipo-${c.tipo.id}">${c.tipo.id === 'prisa' ? 'Con prisa' : c.tipo.nombre}</em>` : '';
    let cuerpo: string;
    let estado: string;
    switch (c.fase) {
      case 'pidiendo':
        estado = 'Quiere pedir';
        cuerpo = '<span class="ticket-nota">Ve a la mesa y pulsa E</span>';
        break;
      case 'esperandoComida': {
        const pendientes = sim.pendientes(c);
        estado = pendientes.map((r) => sim.receta(r).nombre).join(' + ');
        cuerpo = pendientes.map((r) => `<div class="ticket-plato">${chipsReceta(sim.receta(r))}</div>`).join('');
        break;
      }
      case 'comiendo':
        estado = 'Comiendo';
        cuerpo = `<span class="ticket-nota">${c.pedido.map((r) => sim.receta(r).nombre).join(' + ')}</span>`;
        break;
      default: {
        estado = 'Pide la cuenta';
        const base = c.pedido.reduce((s, r) => s + sim.precio(r), 0);
        cuerpo = `<span class="ticket-nota">Cobrar ${Math.round(base * c.tipo.pago)} € + propina</span>`;
      }
    }
    const pac = c.fase === 'comiendo' ? '' : barra(paso, colorPaciencia(paso), 168);
    return `<article class="ticket ticket-${c.fase}" data-mesa="${sitio}">
      <header><span class="ticket-mesa">${sitio}${tipo}</span><strong>${estado}</strong></header>
      <div class="ticket-cuerpo">${cuerpo}</div>${pac}</article>`;
  }

  /** Fase 7: bandeja (campana) con los avisos importantes. */
  readonly bandeja = new Bandeja(!new URLSearchParams(window.location.search).has('pruebas'));
  /** Se llama con cada aviso (el juego pone el sonido de los urgentes y los logros). */
  alAvisar: ((tipo: Aviso) => void) | null = null;

  /**
   * Aviso emergente. Los urgentes (o con `guardar`, como lo que llega del
   * servidor: logros, ofertas, despidos…) quedan además en la bandeja.
   */
  avisar(texto: string, tipo: Aviso = 'info', guardar = tipo === 'urgente'): void {
    if (guardar) this.bandeja.anotar(texto, tipo);
    this.alAvisar?.(tipo);
    const el = document.createElement('div');
    el.className = `aviso aviso-${tipo}`;
    el.textContent = texto;
    this.avisos.prepend(el);
    while (this.avisos.children.length > 4) this.avisos.lastElementChild?.remove();
    window.setTimeout(() => el.classList.add('saliendo'), 2600);
    window.setTimeout(() => el.remove(), 3100);
  }

  mostrarResumen(r: ResumenDia, partida: Partida, stats: Restaurant['stats']): void {
    const e = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} €`;
    const total = r.atendidos + r.perdidos;
    const ultimas = r.resenas
      .slice(-4)
      .reverse()
      .map((x) => `<li>${estrellas(x.estrellas)} <span>“${x.motivo}”</span></li>`)
      .join('');
    const flecha = r.reputacionDespues > r.reputacionAntes + 0.005 ? '▲' : r.reputacionDespues < r.reputacionAntes - 0.005 ? '▼' : '=';
    this.el('#resumen-sobretitulo').textContent = r.quiebra ? 'Fin de la partida' : `Cierre del día ${r.dia}`;
    this.el('#resumen-titulo').textContent = r.quiebra ? 'El restaurante ha quebrado' : r.beneficio >= 0 ? 'Día con beneficios' : 'Día en pérdidas';
    this.el('#resumen-cuerpo').innerHTML = `
      ${r.quiebra ? `<p class="resumen-quiebra">${r.motivoQuiebra}. Has aguantado ${r.dia} día${r.dia > 1 ? 's' : ''}.</p>` : ''}
      <div class="resumen-columnas">
        <div class="resumen-grid">
          <div><span>Clientes atendidos</span><strong>${r.atendidos}${total ? ` / ${total}` : ''}</strong></div>
          <div><span>Clientes perdidos</span><strong class="${r.perdidos ? 'malo' : ''}">${r.perdidos}</strong></div>
          <div><span>Platos quemados</span><strong class="${stats.platosQuemados ? 'malo' : ''}">${stats.platosQuemados}</strong></div>
          <div><span>Incendios</span><strong class="${stats.incendios ? 'malo' : ''}">${stats.incendios}</strong></div>
          ${stats.cocteles ? `<div><span>Cócteles</span><strong>${stats.cocteles}</strong></div>` : ''}
          ${stats.clientesBar ? `<div><span>Bar de noche</span><strong>${stats.clientesBar} · ${e(stats.ventasBar)}</strong></div>` : ''}
        </div>
        <table class="cuentas">
          <tr><td>Ventas</td><td>+${e(r.ventas)}</td></tr>
          <tr><td>Propinas</td><td>+${e(r.propinas)}</td></tr>
          <tr><td>Compras</td><td>−${e(r.compras)}</td></tr>
          <tr><td>Alquiler</td><td>${r.alquiler ? `−${e(r.alquiler)}` : '<small>prepagado</small>'}</td></tr>
          ${r.cuotas ? `<tr><td>Cuotas de licencias</td><td>−${e(r.cuotas)}</td></tr>` : ''}
          ${r.salarios ? `<tr><td>Salarios</td><td>−${e(r.salarios)}</td></tr>` : ''}
          <tr><td>Luz y gas</td><td>−${e(r.electricidad)}</td></tr>
          ${r.valorPerdido ? `<tr class="nota"><td>Desperdicio (${r.desperdicio + r.caducados} ud.)</td><td>${e(r.valorPerdido)}</td></tr>` : ''}
          <tr class="total ${r.beneficio < 0 ? 'malo' : 'bueno'}"><td>Beneficio</td><td>${r.beneficio >= 0 ? '+' : '−'}${e(Math.abs(r.beneficio))}</td></tr>
          <tr class="caja ${r.cajaFinal < 0 ? 'malo' : ''}"><td>Caja</td><td>${e(r.cajaFinal)}</td></tr>
        </table>
      </div>
      <p class="resumen-rep">Reputación: ${estrellas(r.reputacionDespues)} <b>${r.reputacionDespues.toFixed(1).replace('.', ',')}</b> <span class="flecha">${flecha}</span></p>
      ${r.avisos.length ? `<ul class="resumen-avisos">${r.avisos.map((a) => `<li>${a}</li>`).join('')}</ul>` : ''}
      ${ultimas ? `<h3>Reseñas de hoy</h3><ul class="resenas">${ultimas}</ul>` : ''}`;
    const siguiente = this.el('#boton-siguiente');
    siguiente.hidden = r.quiebra;
    siguiente.textContent = `Preparar el día ${partida.dia}`;
    this.el('#boton-nueva').hidden = !r.quiebra;
    this.resumen.hidden = false;
  }

  limpiarAvisos(): void {
    this.avisos.replaceChildren();
  }

  ocultarResumen(): void {
    this.resumen.hidden = true;
  }

  private el(selector: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(selector);
    if (!e) throw new Error(`Falta el elemento de la interfaz: ${selector}`);
    return e;
  }
}

export function estrellas(valor: number): string {
  const llenas = Math.max(0, Math.min(5, Math.round(valor)));
  return `<span class="estrellas" aria-label="${valor.toFixed(1)} estrellas">${'★'.repeat(llenas)}<i>${'★'.repeat(5 - llenas)}</i></span>`;
}
