import { nombreObjeto } from '../sim/items';
import type { Restaurant } from '../sim/Restaurant';
import type { Cliente, Receta, TipoIngrediente } from '../sim/types';
import { barra, colorPaciencia } from './WorldOverlay';

export const COLOR_INGREDIENTE: Record<TipoIngrediente, string> = {
  carne: '#7a4527',
  tomate: '#e0402f',
  lechuga: '#6fbf4a',
  pan: '#e1a85a',
};

const NOMBRE_CORTO: Record<TipoIngrediente, string> = {
  carne: 'Carne',
  tomate: 'Tomate',
  lechuga: 'Lechuga',
  pan: 'Pan',
};

export function chipsReceta(receta: Receta): string {
  return receta.componentes
    .map((c) => `<span class="chip"><b style="background:${COLOR_INGREDIENTE[c.tipo]}"></b>${NOMBRE_CORTO[c.tipo]}</span>`)
    .join('');
}

export type Aviso = 'urgente' | 'info' | 'logro';

export class Hud {
  private readonly reloj = this.el('#hud-reloj');
  private readonly relojBarra = this.el('#hud-reloj-barra');
  private readonly caja = this.el('#hud-caja');
  private readonly reputacion = this.el('#hud-reputacion');
  private readonly tickets = this.el('#tickets');
  private readonly mano = this.el('#hud-mano');
  private readonly pista = this.el('#hud-pista');
  private readonly avisos = this.el('#avisos');
  private readonly inicio = this.el('#pantalla-inicio');
  private readonly resumen = this.el('#pantalla-resumen');
  private ticketsHtml = '';

  constructor(onEmpezar: () => void, onReiniciar: () => void) {
    this.el('#boton-empezar').addEventListener('click', onEmpezar);
    this.el('#boton-reiniciar').addEventListener('click', onReiniciar);
  }

  mostrarInicio(visible: boolean): void {
    this.inicio.hidden = !visible;
  }

  update(sim: Restaurant, pista: string): void {
    const restante = Math.max(0, sim.duracion - sim.tiempo);
    const m = Math.floor(restante / 60);
    const s = Math.floor(restante % 60);
    this.reloj.textContent = `${m}:${s.toString().padStart(2, '0')}`;
    this.relojBarra.style.width = `${(restante / sim.duracion) * 100}%`;
    this.relojBarra.style.background = restante < 30 ? '#e5493a' : '#f2c14e';
    this.caja.textContent = `${sim.dinero} €`;
    this.reputacion.innerHTML = sim.resenas.length ? estrellas(sim.reputacion) : '<small>Sin reseñas</small>';
    this.mano.textContent = sim.enMano ? nombreObjeto(sim.enMano) : 'Manos libres';
    this.pista.innerHTML = pista;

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
    const mesa = sim.mesas.findIndex((m) => m.id === c.mesaId) + 1;
    const receta = sim.receta(c.recetaId);
    const fraccion = c.paciencia / c.pacienciaMax;
    // Se redondea para no reescribir el DOM en cada fotograma.
    const paso = Math.round(fraccion * 40) / 40;
    let cuerpo: string;
    let estado: string;
    switch (c.fase) {
      case 'pidiendo':
        estado = 'Quiere pedir';
        cuerpo = '<span class="ticket-nota">Ve a la mesa y pulsa E</span>';
        break;
      case 'esperandoComida':
        estado = receta.nombre;
        cuerpo = chipsReceta(receta);
        break;
      case 'comiendo':
        estado = 'Comiendo';
        cuerpo = `<span class="ticket-nota">${receta.nombre}</span>`;
        break;
      default:
        estado = 'Pide la cuenta';
        cuerpo = `<span class="ticket-nota">Cobrar ${receta.precio} € + propina</span>`;
    }
    const pac = c.fase === 'comiendo' ? '' : barra(paso, colorPaciencia(paso), 168);
    return `<article class="ticket ticket-${c.fase}" data-mesa="${mesa}">
      <header><span class="ticket-mesa">Mesa ${mesa}</span><strong>${estado}</strong></header>
      <div class="ticket-cuerpo">${cuerpo}</div>${pac}</article>`;
  }

  avisar(texto: string, tipo: Aviso = 'info'): void {
    const el = document.createElement('div');
    el.className = `aviso aviso-${tipo}`;
    el.textContent = texto;
    this.avisos.prepend(el);
    while (this.avisos.children.length > 4) this.avisos.lastElementChild?.remove();
    window.setTimeout(() => el.classList.add('saliendo'), 2600);
    window.setTimeout(() => el.remove(), 3100);
  }

  mostrarResumen(sim: Restaurant): void {
    const s = sim.stats;
    const total = s.atendidos + s.perdidos;
    const ultimas = sim.resenas
      .slice(-4)
      .reverse()
      .map((r) => `<li>${estrellas(r.estrellas)} <span>“${r.motivo}”</span></li>`)
      .join('');
    this.el('#resumen-cuerpo').innerHTML = `
      <div class="resumen-grid">
        <div><span>Clientes atendidos</span><strong>${s.atendidos}${total ? ` / ${total}` : ''}</strong></div>
        <div><span>Clientes perdidos</span><strong class="${s.perdidos ? 'malo' : ''}">${s.perdidos}</strong></div>
        <div><span>Ingresos</span><strong>${s.ingresos} €</strong></div>
        <div><span>Propinas</span><strong>${s.propinas} €</strong></div>
        <div><span>Platos quemados</span><strong class="${s.platosQuemados ? 'malo' : ''}">${s.platosQuemados}</strong></div>
        <div><span>Incendios</span><strong class="${s.incendios ? 'malo' : ''}">${s.incendios}</strong></div>
      </div>
      <p class="resumen-rep">Reputación del día: ${sim.resenas.length ? estrellas(sim.reputacion) + ` <b>${sim.reputacion.toFixed(1)}</b>` : 'sin reseñas'}</p>
      ${ultimas ? `<h3>Últimas reseñas</h3><ul class="resenas">${ultimas}</ul>` : ''}`;
    this.resumen.hidden = false;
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
  const llenas = Math.round(valor);
  return `<span class="estrellas" aria-label="${valor.toFixed(1)} estrellas">${'★'.repeat(llenas)}<i>${'★'.repeat(5 - llenas)}</i></span>`;
}
