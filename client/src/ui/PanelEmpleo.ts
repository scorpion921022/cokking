import type { Api, Avisos, EmpleoRestaurante, MiEmpleo, Oferta, PerfilEmpleo, Puesto, RolEmpleo, Valoracion } from '../net/Red';
import { estrellas } from './Hud';
import { escapar } from './Vestibulo';

/**
 * Fase 5 · Economía entre jugadores (GDD secciones 8 y 13).
 * - Para quien busca trabajo: el tablón de empleo (anuncios, ofertas que te
 *   llegan, tu contrato, "busco trabajo" y renunciar).
 * - Para los socios: la pestaña "Jugadores" del panel de gestión (contratar a
 *   jugadores, anunciarse en el tablón y despedir).
 * - Los avisos: ofertas, valoraciones al terminar un contrato y noticias.
 */
export type ServiciosEmpleo = {
  api: Api;
  avisar: (texto: string, tipo: 'info' | 'urgente' | 'logro', guardar?: boolean) => void;
  sonar: (sonido: 'campana' | 'monedas') => void;
  bloquear: (si: boolean) => void;
  /** Ir a trabajar al restaurante que te ha contratado. */
  irATrabajo: (restauranteId: string) => void;
  /** El panel de gestión tiene que redibujarse (llegaron datos nuevos). */
  refrescarPanel: () => void;
  /** ¿Está abierta la pestaña Jugadores del panel? */
  pestanaAbierta: () => boolean;
};

const NOMBRES: Record<RolEmpleo, string> = { cocinero: 'Cocinero', camarero: 'Camarero', ayudante: 'Ayudante de cocina', friegaplatos: 'Friegaplatos', bartender: 'Bartender' };

export function nombreRol(rol: string): string {
  return NOMBRES[rol as RolEmpleo] ?? rol;
}

function valoracion(v: number | null, n: number): string {
  return v === null ? '<small class="sin-valorar">sin valoraciones</small>' : `${estrellas(v)} <small>${v.toFixed(1).replace('.', ',')} (${n})</small>`;
}

function experiencia(p: PerfilEmpleo): string {
  const partes = Object.entries(p.experiencia)
    .filter(([, d]) => d)
    .map(([rol, d]) => `${nombreRol(rol).toLowerCase()} ${d} día${d === 1 ? '' : 's'}`);
  return partes.length ? partes.join(' · ') : 'sin experiencia todavía';
}

export class PanelEmpleo {
  /** Tu contrato (o null). Se refresca al abrir el tablón y con los avisos. */
  trabajo: MiEmpleo['trabajo'] = null;
  private datos: MiEmpleo | null = null;
  private restaurante: { id: string; datos: EmpleoRestaurante | null; pedido: number } | null = null;
  /** Lo escrito en los formularios de la pestaña Jugadores (sobrevive a los redibujos). */
  private readonly valores = new Map<string, string>();
  private confirmar: string | null = null;
  private readonly pantalla = this.el('#pantalla-empleo');
  private readonly vistas = new Set<string>();

  constructor(private readonly s: ServiciosEmpleo) {
    this.el('#empleo-cerrar').addEventListener('click', () => this.cerrar());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && !this.pantalla.hidden) this.cerrar();
    });
    this.pantalla.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-empleo]');
      if (b && !b.disabled) void this.accionTablon(b);
    });
    this.el('#invitaciones').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-aviso]');
      if (b && !b.disabled) void this.accionAviso(b);
    });
    this.el('#panel-cuerpo').addEventListener('input', (e) => {
      const i = e.target as HTMLInputElement | HTMLSelectElement;
      if (i.dataset.campo) this.valores.set(i.dataset.campo, i.value);
    });
  }

  get abierto(): boolean {
    return !this.pantalla.hidden;
  }

  // ---------------------------------------------------------------------------
  // Tablón de empleo (quien busca trabajo)

  async abrir(): Promise<void> {
    this.s.bloquear(true);
    this.pantalla.hidden = false;
    this.confirmar = null;
    this.error('');
    if (!this.datos) this.el('#empleo-cuerpo').innerHTML = '<p class="equipo-nota">Mirando el tablón…</p>';
    else this.dibujarTablon();
    await this.refrescar();
  }

  cerrar(): void {
    if (this.pantalla.hidden) return;
    this.pantalla.hidden = true;
    this.s.bloquear(false);
  }

  /** Vuelve a pedir tu situación de empleo. */
  async refrescar(): Promise<void> {
    try {
      this.datos = await this.s.api.empleo();
      this.trabajo = this.datos.trabajo;
      if (!this.pantalla.hidden) this.dibujarTablon();
    } catch (e) {
      if (!this.pantalla.hidden) this.error((e as Error).message);
    }
  }

  private error(texto: string): void {
    const e = this.el('#empleo-error');
    e.textContent = texto;
    e.hidden = texto === '';
  }

  private dibujarTablon(): void {
    const d = this.datos!;
    const t = d.trabajo;
    const pct = Math.round(d.presenciaMinima * 100);
    const mio = t
      ? `<div class="mi-trabajo">
          <div><span>Trabajas en</span><strong>${escapar(t.restaurante)}</strong><small>${nombreRol(t.rol)} · ${t.salario} € al día · ${t.dias} día${t.dias === 1 ? '' : 's'} cobrado${t.dias === 1 ? '' : 's'}</small></div>
          <div class="fila-botones">
            <button type="button" class="boton-principal" data-empleo="ir" data-id="${t.restauranteId}">Ir a trabajar</button>
            <button type="button" class="boton-principal boton-secundario" data-empleo="renunciar">${this.confirmar === 'renunciar' ? '¿Seguro? Renunciar' : 'Renunciar'}</button>
          </div>
        </div>`
      : `<button type="button" class="boton-busco ${d.perfil.buscaTrabajo ? 'activo' : ''}" data-empleo="buscar" aria-pressed="${d.perfil.buscaTrabajo}">
          ${d.perfil.buscaTrabajo ? '✅ Buscas trabajo: los restaurantes te ven' : '💼 Busco trabajo'}</button>`;
    const fila = (o: Oferta, extra: string, botones: string) => `<li>
        <div class="plato-info"><strong>${escapar(o.restaurante)} · ${nombreRol(o.rol)}</strong><span class="detalle">${extra}</span></div>
        <div class="salario"><strong>${o.salario} €</strong><small>al día</small>${botones}</div></li>`;
    const ofertas = d.ofertas
      .map((o) => fila(o, `Te lo ofrece ${escapar(o.de)}`, `<button type="button" data-empleo="aceptar" data-id="${o.id}" ${t ? 'disabled' : ''}>Aceptar</button><button type="button" class="secundario" data-empleo="rechazar" data-id="${o.id}">No</button>`))
      .join('');
    const tablon = d.tablon
      .map((o) => fila(o, `Como empleador: ${valoracion(o.valoracion, o.valoraciones)}`, `<button type="button" data-empleo="aceptar" data-id="${o.id}" ${t ? 'disabled' : ''}>Lo quiero</button>`))
      .join('');
    this.el('#empleo-titulo').textContent = t ? 'Tu trabajo' : 'Tablón de empleo';
    this.el('#empleo-cuerpo').innerHTML = `
      ${mio}
      <p class="ficha-rep">Tu valoración como empleado: ${valoracion(d.perfil.valoracion, d.perfil.valoraciones)} · ${experiencia(d.perfil)}</p>
      ${ofertas ? `<h3>Ofertas para ti</h3><ul class="lista-menu lista-gestion">${ofertas}</ul>` : ''}
      <h3>Anuncios del tablón</h3>
      <ul class="lista-menu lista-gestion">${tablon || '<li class="vacio">Ahora nadie busca personal. Activa “Busco trabajo” y te escribirán.</li>'}</ul>
      <p class="equipo-nota">${t ? 'Un trabajo a la vez. ' : ''}El sueldo sale de la caja del restaurante al cerrar el día y va a tu cartera, si estuviste dentro al menos el ${pct} % del servicio. Cocinas y sirves como uno más, pero la caja, las compras y los precios son de los socios. Si tu restaurante quebró, así reúnes para reabrirlo.</p>`;
  }

  private async accionTablon(b: HTMLButtonElement): Promise<void> {
    const id = b.dataset.id ?? '';
    this.error('');
    try {
      switch (b.dataset.empleo) {
        case 'buscar':
          b.disabled = true;
          await this.s.api.buscarTrabajo(!this.datos?.perfil.buscaTrabajo);
          break;
        case 'aceptar': {
          b.disabled = true;
          const r = await this.s.api.responderOferta(id, true);
          this.s.sonar('monedas');
          this.s.avisar(`¡Contratado en ${r.nombre}! Entra por su puerta para trabajar`, 'logro');
          break;
        }
        case 'rechazar':
          b.disabled = true;
          await this.s.api.responderOferta(id, false);
          break;
        case 'renunciar':
          if (this.confirmar !== 'renunciar') {
            this.confirmar = 'renunciar';
            this.dibujarTablon();
            return;
          }
          this.confirmar = null;
          await this.s.api.renunciar();
          this.s.avisar('Has dejado tu trabajo', 'info');
          break;
        case 'ir':
          this.cerrar();
          this.s.irATrabajo(id);
          return;
      }
    } catch (e) {
      this.error((e as Error).message);
      b.disabled = false;
    }
    await this.refrescar();
  }

  // ---------------------------------------------------------------------------
  // Avisos: ofertas que llegan, valoraciones pendientes y noticias

  alAvisos(a: Avisos): void {
    const caja = this.el('#invitaciones');
    let cambio = false;
    for (const n of a.noticias) {
      // Lo que llega del servidor queda siempre en la bandeja.
      this.s.avisar(n.texto, n.nivel ?? (/despedido|quebrado/i.test(n.texto) ? 'urgente' : 'logro'), true);
      if (/cobrado/i.test(n.texto)) this.s.sonar('monedas');
      cambio = true;
    }
    for (const o of a.ofertas) {
      if (this.vistas.has(o.id)) continue;
      this.vistas.add(o.id);
      cambio = true;
      caja.append(
        this.tarjeta(
          o.id,
          `<p><b>${escapar(o.restaurante)}</b> te ofrece trabajo de <b>${nombreRol(o.rol).toLowerCase()}</b> por <b>${o.salario} €</b> al día</p>
          <div class="fila-botones"><button type="button" class="boton-principal" data-aviso="aceptar-oferta">Aceptar</button><button type="button" class="boton-principal boton-secundario" data-aviso="rechazar-oferta">Ahora no</button></div>`,
        ),
      );
      this.s.sonar('campana');
    }
    for (const v of a.valoraciones) {
      if (this.vistas.has(v.id)) continue;
      this.vistas.add(v.id);
      caja.append(this.tarjeta(v.id, this.htmlValorar(v)));
    }
    if (cambio) {
      void this.refrescar();
      if (this.restaurante) this.restaurante.pedido = 0;
    }
  }

  private htmlValorar(v: Valoracion): string {
    const que = v.tipo === 'empleador' ? `¿Qué tal trabajar en <b>${escapar(v.nombre)}</b>?` : `¿Qué tal trabajó <b>${escapar(v.nombre)}</b>?`;
    const botones = [1, 2, 3, 4, 5].map((n) => `<button type="button" class="estrella-voto" data-aviso="valorar" data-estrellas="${n}" aria-label="${n} estrellas">${'★'.repeat(n)}</button>`).join('');
    return `<p>${que}</p><div class="fila-estrellas">${botones}</div><button type="button" class="boton-texto" data-aviso="cerrar">Más tarde</button>`;
  }

  private tarjeta(id: string, html: string): HTMLElement {
    const div = document.createElement('div');
    div.className = 'invitacion';
    div.dataset.empleoId = id;
    div.innerHTML = html;
    return div;
  }

  private async accionAviso(b: HTMLButtonElement): Promise<void> {
    const div = b.closest<HTMLElement>('.invitacion');
    const id = div?.dataset.empleoId;
    if (!div || !id) return;
    for (const x of div.querySelectorAll('button')) x.disabled = true;
    try {
      switch (b.dataset.aviso) {
        case 'aceptar-oferta': {
          const r = await this.s.api.responderOferta(id, true);
          this.s.sonar('monedas');
          this.s.avisar(`¡Contratado en ${r.nombre}! Entra por su puerta para trabajar`, 'logro');
          await this.refrescar();
          break;
        }
        case 'rechazar-oferta':
          await this.s.api.responderOferta(id, false);
          break;
        case 'valorar':
          await this.s.api.valorar(id, Number(b.dataset.estrellas));
          this.s.avisar('Gracias por tu valoración', 'info');
          break;
        case 'cerrar':
          // Se queda pendiente: vuelve a salir la próxima vez.
          this.vistas.delete(id);
          break;
      }
    } catch (e) {
      this.s.avisar((e as Error).message, 'urgente');
    }
    div.remove();
  }

  // ---------------------------------------------------------------------------
  // Pestaña "Jugadores" del panel de gestión (socios)

  /** HTML de la pestaña para el restaurante `id` (pide datos nuevos si hace falta). */
  dibujarRestaurante(id: string): string {
    if (this.restaurante?.id !== id) this.restaurante = { id, datos: null, pedido: 0 };
    const r = this.restaurante;
    if (Date.now() - r.pedido > 5000) {
      r.pedido = Date.now();
      void this.s.api.empleoRestaurante(id).then(
        (d) => {
          if (this.restaurante !== r) return;
          r.datos = d;
          if (this.s.pestanaAbierta()) this.s.refrescarPanel();
        },
        (e: Error) => this.s.avisar(e.message, 'urgente'),
      );
    }
    const d = r.datos;
    if (!d) return '<p class="equipo-nota">Mirando quién busca trabajo…</p>';
    const pct = Math.round(d.presenciaMinima * 100);
    const lleno = d.empleados.length >= d.max;
    const selector = (campo: string, roles: Puesto[]) => {
      const elegido = (this.valores.get(`${campo}:rol`) as RolEmpleo | undefined) ?? roles[0].id;
      const minimo = roles.find((x) => x.id === elegido)?.minimo ?? roles[0].minimo;
      const salario = this.valores.get(`${campo}:salario`) ?? String(minimo);
      return `<select data-campo="${campo}:rol" aria-label="Puesto">${roles.map((x) => `<option value="${x.id}" ${x.id === elegido ? 'selected' : ''}>${x.nombre} (mín. ${x.minimo} €)</option>`).join('')}</select>
        <label class="campo-sueldo"><input type="number" inputmode="numeric" min="1" step="1" data-campo="${campo}:salario" value="${escapar(salario)}" aria-label="Sueldo al día"/> €/día</label>`;
    };
    const plantilla = d.empleados
      .map(
        (e) => `<li>
          <b class="avatar jugador-avatar">${escapar(e.nombre[0] ?? '?')}</b>
          <div class="plato-info"><strong>${escapar(e.nombre)} · ${nombreRol(e.rol)}</strong>
            <span class="detalle">${e.dentro ? '🟢 Dentro ahora' : e.perfil.conectado ? '🟡 Conectado' : '⚪ Sin conectar'} · ${e.dias} día${e.dias === 1 ? '' : 's'} cobrado${e.dias === 1 ? '' : 's'}</span>
            <span class="stats">${valoracion(e.perfil.valoracion, e.perfil.valoraciones)}</span></div>
          <div class="salario"><strong>${e.salario} €</strong><small>al día</small>
            <button type="button" class="secundario" data-accion="empleo-despedir" data-valor="${escapar(e.cuenta)}">${this.confirmar === `despedir:${e.cuenta}` ? '¿Seguro?' : 'Despedir'}</button></div></li>`,
      )
      .join('');
    const anuncios = d.ofertas
      .map(
        (o) => `<li><div class="plato-info"><strong>${nombreRol(o.rol)} · ${o.salario} €/día</strong><span class="detalle">${o.a ? `Oferta enviada a ${escapar(o.a)}: esperando respuesta` : 'Anuncio en el tablón de la plaza'}</span></div>
          <div class="salario"><button type="button" class="secundario" data-accion="empleo-retirar" data-valor="${o.id}">Retirar</button></div></li>`,
      )
      .join('');
    const candidatos = d.candidatos
      .map(
        (c) => `<li class="candidato-jugador">
          <b class="avatar jugador-avatar">${escapar(c.nombre[0] ?? '?')}</b>
          <div class="plato-info"><strong>${c.conectado ? '🟢' : '⚪'} ${escapar(c.nombre)}</strong>
            <span class="detalle">${experiencia(c)}${c.trabajaEn ? ` · trabaja en ${escapar(c.trabajaEn)}` : ''}</span>
            <span class="stats">${valoracion(c.valoracion, c.valoraciones)}</span>
            <div class="oferta-form">${selector(`a:${c.nombre}`, d.roles)}
              <button type="button" data-accion="empleo-ofrecer" data-valor="${escapar(c.nombre)}" ${lleno || c.trabajaEn ? 'disabled' : ''}>Ofrecer</button></div></div></li>`,
      )
      .join('');
    return `<div class="aviso-gestion">Contrata a otros jugadores: cocinan y sirven contigo (o sin ti) pero no tocan la caja. Cobran su sueldo de la caja al cerrar el día si estuvieron al menos el ${pct} % del servicio.</div>
      <h3>Empleados jugadores <small>${d.empleados.length}/${d.max} · como empleador ${valoracion(d.empleador.valoracion, d.empleador.valoraciones)}</small></h3>
      <ul class="lista-menu lista-gestion">${plantilla || '<li class="vacio">Nadie todavía.</li>'}</ul>
      <h3>Anunciarse en el tablón de la plaza</h3>
      <div class="oferta-form oferta-tablon">${selector('tablon', d.roles)}<button type="button" data-accion="empleo-anunciar" ${lleno ? 'disabled' : ''}>Publicar anuncio</button></div>
      ${anuncios ? `<ul class="lista-menu lista-gestion">${anuncios}</ul>` : ''}
      <h3>Buscan trabajo <small>${d.candidatos.length ? 'primero los conectados' : ''}</small></h3>
      <ul class="lista-menu lista-gestion">${candidatos || '<li class="vacio">Ahora nadie busca trabajo. Publica un anuncio en el tablón.</li>'}</ul>`;
  }

  /** Clics de la pestaña Jugadores (los pasa el panel de gestión). */
  async accionRestaurante(accion: string, valor: string): Promise<void> {
    const r = this.restaurante;
    if (!r) return;
    const leer = (campo: string) => {
      const rol = (this.valores.get(`${campo}:rol`) ?? r.datos?.roles[0].id ?? 'cocinero') as RolEmpleo;
      const minimo = r.datos?.roles.find((x) => x.id === rol)?.minimo ?? 0;
      return { rol, salario: Number(this.valores.get(`${campo}:salario`) ?? minimo) };
    };
    try {
      switch (accion) {
        case 'empleo-ofrecer': {
          const { rol, salario } = leer(`a:${valor}`);
          await this.s.api.ofrecer(r.id, rol, salario, valor);
          this.s.avisar(`Oferta enviada a ${valor}: ${nombreRol(rol).toLowerCase()} por ${salario} €/día`, 'logro');
          break;
        }
        case 'empleo-anunciar': {
          const { rol, salario } = leer('tablon');
          await this.s.api.ofrecer(r.id, rol, salario);
          this.s.avisar(`Anuncio publicado en el tablón: se busca ${nombreRol(rol).toLowerCase()}`, 'logro');
          break;
        }
        case 'empleo-retirar':
          await this.s.api.retirarOferta(valor);
          break;
        case 'empleo-despedir': {
          if (this.confirmar !== `despedir:${valor}`) {
            this.confirmar = `despedir:${valor}`;
            this.s.refrescarPanel();
            return;
          }
          this.confirmar = null;
          const x = await this.s.api.despedir(r.id, valor);
          this.s.avisar(x.pagado ? `${valor} despedido: se le paga el día (${x.pagado} €)` : `${valor} despedido`, 'info');
          break;
        }
      }
    } catch (e) {
      this.s.avisar((e as Error).message, 'urgente');
    }
    r.pedido = 0;
    this.s.refrescarPanel();
  }

  private el(selector: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(selector);
    if (!e) throw new Error(`Falta el elemento: ${selector}`);
    return e;
  }
}
