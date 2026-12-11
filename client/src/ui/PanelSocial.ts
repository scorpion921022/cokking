import type { Api, Logro, PuestoRanking, Rankings, Reporte } from '../net/Red';
import type { Bandeja } from './Bandeja';
import { escapar } from './Vestibulo';

/**
 * Fase 7 (GDD 14): logros con su progreso, rankings semanales de la ciudad y
 * la bandeja de avisos (campana). Se abre desde la placa del restaurante y
 * desde la calle.
 */
export type Pestana = 'logros' | 'rankings' | 'avisos' | 'ajustes' | 'moderacion';

/** Preferencias que se tocan desde la pestaña Ajustes. */
export type Ajustes = { efectos: number; musica: number; navegador: boolean };

export type ServiciosSocial = {
  api: Api;
  bandeja: Bandeja;
  bloquear: (si: boolean) => void;
  /** Restaurantes propios (para resaltarlos en los rankings). */
  mios: () => string[];
  ajustes: () => Ajustes;
  ajustar: (cambio: Partial<Ajustes>) => void;
};

const TITULOS: Record<Pestana, string> = { logros: 'Logros', rankings: 'Rankings de la semana', avisos: 'Avisos', ajustes: 'Ajustes', moderacion: 'Moderación' };
const FECHA = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
const HORA = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const euros = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} €`;

export class PanelSocial {
  pestana: Pestana = 'logros';
  private readonly pantalla = this.el('#pantalla-social');
  private readonly cuerpo = this.el('#social-cuerpo');
  private logros: Logro[] | null = null;
  private rankings: Rankings | null = null;
  private reportes: Reporte[] | null = null;
  /** null: aún no se sabe si la cuenta modera. */
  private admin: boolean | null = null;

  constructor(private readonly s: ServiciosSocial) {
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-social]')) {
      b.addEventListener('click', () => void this.abrir(b.dataset.social as Pestana));
    }
    for (const b of this.pantalla.querySelectorAll<HTMLButtonElement>('[data-pestana]')) {
      b.addEventListener('click', () => void this.ir(b.dataset.pestana as Pestana));
    }
    this.el('#social-cerrar').addEventListener('click', () => this.cerrar());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.abierto) this.cerrar();
    });
    this.cuerpo.addEventListener('click', (e) => {
      const m = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-moderar]');
      if (m) void this.moderar(m);
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-vaciar]');
      if (b) {
        this.s.bandeja.vaciar();
        this.dibujar();
      }
    });
    this.cuerpo.addEventListener('input', (e) => {
      const i = e.target as HTMLInputElement;
      if (i.dataset.ajuste === 'efectos' || i.dataset.ajuste === 'musica') this.s.ajustar({ [i.dataset.ajuste]: Number(i.value) / 100 });
    });
    this.cuerpo.addEventListener('change', (e) => {
      const i = e.target as HTMLInputElement;
      if (i.dataset.ajuste === 'navegador') void this.navegador(i.checked);
    });
    s.bandeja.alCambiar(() => {
      this.globos();
      if (this.abierto && this.pestana === 'avisos') this.dibujar();
    });
    this.globos();
  }

  get abierto(): boolean {
    return !this.pantalla.hidden;
  }

  async abrir(pestana: Pestana = this.pestana): Promise<void> {
    this.pantalla.hidden = false;
    this.s.bloquear(true);
    if (this.admin === null) {
      // La pestaña Moderación solo aparece a las cuentas de la moderación.
      void this.s.api
        .yo()
        .then((yo) => {
          this.admin = Boolean(yo.admin);
          (this.el('[data-pestana="moderacion"]') as HTMLButtonElement).hidden = !this.admin;
        })
        .catch(() => {});
    }
    await this.ir(pestana);
  }

  cerrar(): void {
    if (!this.abierto) return;
    this.pantalla.hidden = true;
    this.s.bloquear(false);
  }

  private async ir(pestana: Pestana): Promise<void> {
    this.pestana = pestana;
    this.error('');
    this.dibujar();
    try {
      if (pestana === 'logros') this.logros = (await this.s.api.logros()).logros;
      if (pestana === 'rankings') this.rankings = await this.s.api.rankings();
      if (pestana === 'moderacion') this.reportes = (await this.s.api.moderacion()).reportes;
    } catch (e) {
      this.error((e as Error).message);
    }
    if (this.abierto && this.pestana === pestana) this.dibujar();
    if (pestana === 'avisos') this.s.bandeja.marcarLeidos();
  }

  private dibujar(): void {
    this.el('#social-titulo').textContent = TITULOS[this.pestana];
    for (const b of this.pantalla.querySelectorAll<HTMLElement>('[data-pestana]')) b.classList.toggle('activa', b.dataset.pestana === this.pestana);
    const vistas: Record<Pestana, () => string> = {
      logros: () => this.vistaLogros(),
      rankings: () => this.vistaRankings(),
      avisos: () => this.vistaAvisos(),
      ajustes: () => this.vistaAjustes(),
      moderacion: () => this.vistaModeracion(),
    };
    this.cuerpo.innerHTML = vistas[this.pestana]();
  }

  private vistaLogros(): string {
    const ls = this.logros;
    if (!ls) return '<p class="social-cargando">Cargando…</p>';
    const hechos = ls.filter((l) => l.conseguido).length;
    const filas = ls
      .map((l) => {
        const pct = Math.round((l.progreso / l.minimo) * 100);
        const estado = l.conseguido
          ? `<small class="logro-fecha">Conseguido el ${FECHA.format(l.conseguido)}</small>`
          : `<span class="logro-barra"><i style="width:${pct}%"></i></span><small>${l.progreso} / ${l.minimo}</small>`;
        return `<li class="logro ${l.conseguido ? 'hecho' : ''}" data-logro="${l.id}">
          <span class="logro-icono">${l.icono}</span>
          <div><b>${escapar(l.nombre)}</b><p>${escapar(l.descripcion)}</p>${estado}</div>
          <span class="logro-premio">+${euros(l.recompensa)}</span></li>`;
      })
      .join('');
    return `<p class="social-nota">${hechos} de ${ls.length} conseguidos · la recompensa va a tu cartera</p><ul class="lista-logros">${filas}</ul>`;
  }

  private vistaModeracion(): string {
    const rs = this.reportes;
    if (!rs) return '<p class="social-cargando">Cargando…</p>';
    if (!rs.length) return '<p class="social-nota">No hay denuncias.</p>';
    const TIPO = { chat: '💬 Chat', resena: '⭐ Reseña', cuenta: '👤 Cuenta' };
    const ESTADO = { pendiente: 'Pendiente', descartado: 'Descartada', silenciado: 'Silenciada' };
    const filas = rs
      .map(
        (r) => `<li class="reporte ${r.estado}" data-reporte="${r.id}">
          <div><b>${TIPO[r.tipo]} · ${escapar(r.contra)}</b> <small>denunciado por ${escapar(r.de)} · ${HORA.format(r.creado)}</small>
          ${r.contenido ? `<p>“${escapar(r.contenido)}”</p>` : ''}${r.comentario ? `<p class="social-nota">${escapar(r.comentario)}</p>` : ''}</div>
          ${
            r.estado === 'pendiente'
              ? `<span class="reporte-acciones"><button type="button" data-moderar="silenciar" data-id="${r.id}">Silenciar 24 h</button><button type="button" class="boton-texto" data-moderar="descartar" data-id="${r.id}">Descartar</button></span>`
              : `<small>${ESTADO[r.estado]}</small>`
          }</li>`,
      )
      .join('');
    return `<p class="social-nota">Silenciar impide escribir en el chat y hace que sus reseñas no cuenten durante 24 h.</p><ul class="lista-reportes">${filas}</ul>`;
  }

  private async moderar(b: HTMLButtonElement): Promise<void> {
    b.disabled = true;
    try {
      await this.s.api.moderar(b.dataset.id!, b.dataset.moderar as 'silenciar' | 'descartar');
      this.reportes = (await this.s.api.moderacion()).reportes;
      this.dibujar();
    } catch (e) {
      this.error((e as Error).message);
      b.disabled = false;
    }
  }

  private vistaRankings(): string {
    const r = this.rankings;
    if (!r) return '<p class="social-cargando">Cargando…</p>';
    const mios = new Set(this.s.mios());
    const lista = (titulo: string, xs: PuestoRanking[], fmt: (n: number) => string) => {
      const filas = xs.length
        ? xs.map((x, i) => `<li class="${mios.has(x.id) ? 'mio' : ''}"><span class="puesto">${['🥇', '🥈', '🥉'][i] ?? i + 1}</span><span>${escapar(x.nombre)}</span><b>${fmt(x.valor)}</b></li>`).join('')
        : '<li class="vacio">Nadie todavía esta semana</li>';
      return `<section class="ranking"><h3>${titulo}</h3><ol>${filas}</ol></section>`;
    };
    const hasta = new Date(r.hasta - 1);
    return `<p class="social-nota">Semana del ${FECHA.format(r.desde)} al ${FECHA.format(hasta)} · se reinicia cada lunes</p>
      <div class="rankings">
        ${lista('⭐ Mejor reputación', r.reputacion, (n) => `${n.toFixed(1).replace('.', ',')}★`)}
        ${lista('💶 Más ingresos', r.ingresos, euros)}
        ${lista('🍽️ Más clientes', r.clientes, (n) => String(n))}
      </div>`;
  }

  private vistaAvisos(): string {
    const es = this.s.bandeja.entradas;
    if (!es.length) return '<p class="social-nota">No hay avisos. Aquí quedan los urgentes, los logros y lo que te llega de otros jugadores.</p>';
    const filas = es
      .map((e) => `<li class="aviso-guardado aviso-${e.nivel} ${e.leido ? '' : 'nuevo'}"><span>${escapar(e.texto)}</span><small>${HORA.format(e.t)}</small></li>`)
      .join('');
    return `<ul class="lista-avisos">${filas}</ul><button type="button" class="boton-texto" data-vaciar="1">Vaciar la bandeja</button>`;
  }

  private vistaAjustes(): string {
    const a = this.s.ajustes();
    const pct = (x: number) => Math.round(x * 100);
    const sinPermiso = typeof Notification === 'undefined' || !window.isSecureContext;
    return `<div class="ajustes">
      <label>🔊 Efectos <input type="range" min="0" max="100" step="5" value="${pct(a.efectos)}" data-ajuste="efectos" aria-label="Volumen de los efectos" /></label>
      <label>🎵 Música <input type="range" min="0" max="100" step="5" value="${pct(a.musica)}" data-ajuste="musica" aria-label="Volumen de la música" /></label>
      <label class="ajuste-casilla"><input type="checkbox" data-ajuste="navegador" ${a.navegador ? 'checked' : ''} ${sinPermiso ? 'disabled' : ''} />
        Avisarme con notificaciones del navegador cuando no esté mirando el juego</label>
      <p class="social-nota">${
        sinPermiso
          ? 'El navegador solo permite notificaciones en <b>https</b> o en <b>localhost</b>. En la red local, el título de la pestaña muestra cuántos avisos tienes sin leer.'
          : 'Te avisa de ofertas de trabajo, logros, invitaciones y despidos aunque estés en otra pestaña.'
      }</p>
    </div>`;
  }

  private async navegador(si: boolean): Promise<void> {
    if (si && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      const r = await Notification.requestPermission().catch(() => 'denied' as NotificationPermission);
      if (r !== 'granted') {
        this.error('El navegador no ha dado permiso para las notificaciones');
        si = false;
      }
    }
    this.s.ajustar({ navegador: si });
    this.dibujar();
  }

  /** Número de avisos sin leer en las campanas y en el título de la pestaña del navegador. */
  private globos(): void {
    const n = this.s.bandeja.noLeidos;
    for (const g of document.querySelectorAll<HTMLElement>('[data-social="avisos"] .globo')) {
      g.hidden = n === 0;
      g.textContent = n > 9 ? '9+' : String(n);
    }
    document.title = n ? `(${n}) Fogones Online` : 'Fogones Online';
  }

  private error(texto: string): void {
    const e = this.el('#social-error');
    e.textContent = texto;
    e.hidden = !texto;
  }

  private el(sel: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(sel);
    if (!e) throw new Error(`Falta ${sel}`);
    return e;
  }
}
