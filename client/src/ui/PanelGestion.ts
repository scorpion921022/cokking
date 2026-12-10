import { NOMBRE_INGREDIENTE } from '../sim/items';
import { aplicarGestion, esAccionGestion } from '../sim/Gestion';
import { Partida } from '../sim/Partida';
import type { Empleado, Receta, TipoIngrediente } from '../sim/types';
import { TIPOS_INGREDIENTE } from '../sim/types';
import { COLOR_INGREDIENTE, chipsReceta } from './Hud';

export type Pestana = 'mercado' | 'menu' | 'licencias' | 'personal' | 'jugadores' | 'local';

/**
 * Panel de gestión (Tab): mercado de ingredientes y menú del día con precios.
 * Solo dibuja y traduce clics en llamadas a la partida.
 */
export class PanelGestion {
  private readonly raiz = this.el('#panel-gestion');
  private readonly cuerpo = this.el('#panel-cuerpo');
  private pestana: Pestana = 'mercado';
  private partida: Partida | null = null;

  constructor(
    private readonly alCambiar: () => void,
    private readonly alCerrar: () => void,
    private readonly avisar: (texto: string) => void,
  ) {
    this.raiz.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-accion]');
      if (!b || (b as HTMLButtonElement).disabled) return;
      this.accion(b.dataset.accion!, b.dataset.valor ?? '');
    });
  }

  get abierto(): boolean {
    return !this.raiz.hidden;
  }

  get pestanaActual(): Pestana {
    return this.pestana;
  }

  abrir(partida: Partida, pestana?: Pestana): void {
    this.partida = partida;
    if (pestana) this.pestana = pestana;
    this.raiz.hidden = false;
    this.dibujar();
    this.raiz.querySelector<HTMLElement>('.panel-pestanas button.activa')?.focus();
  }

  cerrar(): void {
    if (this.raiz.hidden) return;
    this.raiz.hidden = true;
    this.alCerrar();
  }

  /** Redibuja si está abierto (p. ej. cambió el stock durante el servicio). */
  refrescar(): void {
    if (this.abierto) this.dibujar();
  }

  private accion(accion: string, valor: string): void {
    const p = this.partida;
    if (!p) return;
    switch (accion) {
      case 'cerrar':
        this.cerrar();
        return;
      case 'pestana':
        this.pestana = valor as Pestana;
        break;
      case 'editar':
        this.editar?.();
        break;
      default: {
        if (accion.startsWith('empleo-')) {
          void this.empleo?.accion(accion, valor);
          return;
        }
        if (!esAccionGestion(accion)) break;
        // En equipo, la partida vive en el servidor: se le pide y la respuesta llega sola.
        if (this.remoto) {
          this.remoto(accion, valor);
          return;
        }
        const r = aplicarGestion(p, accion, valor);
        if (!r.ok) this.avisar(r.motivo);
        else {
          this.alCambiar();
          if (r.mensaje) this.exito?.(r.mensaje);
        }
      }
    }
    this.dibujar();
  }

  /** En una partida en equipo: manda la acción al servidor en vez de aplicarla aquí. */
  remoto?: (accion: string, valor: string) => void;

  /** Fase 5: pestaña "Jugadores" (contratar a otros jugadores). Solo en línea y siendo socio. */
  empleo?: { dibujar: () => string; accion: (accion: string, valor: string) => Promise<void> };
  private ultimoHtml = '';

  /** Entrar en el modo edición del local (lo pone Game). */
  editar?: () => void;

  /** Aviso positivo (lo pone Game). */
  exito?: (texto: string) => void;

  private dibujar(): void {
    const p = this.partida!;
    if (this.pestana === 'jugadores' && !this.empleo) this.pestana = 'personal';
    for (const b of this.raiz.querySelectorAll<HTMLElement>('.panel-pestanas button')) {
      b.classList.toggle('activa', b.dataset.valor === this.pestana);
      if (b.dataset.valor === 'jugadores') b.hidden = !this.empleo;
    }
    this.el('#panel-caja').textContent = `Caja: ${Math.round(p.caja)} €`;
    const vistas: Record<Pestana, (p: Partida) => string> = {
      mercado: (x) => this.mercado(x),
      menu: (x) => this.menu(x),
      licencias: (x) => this.licencias(x),
      personal: (x) => this.personal(x),
      jugadores: () => this.empleo?.dibujar() ?? '',
      local: (x) => this.local(x),
    };
    // Sin cambios no se redibuja (no se pierde lo que se está escribiendo en un formulario).
    const html = vistas[this.pestana](p);
    if (html === this.ultimoHtml && this.cuerpo.childElementCount) return;
    this.ultimoHtml = html;
    this.cuerpo.innerHTML = html;
  }

  private mercado(p: Partida): string {
    const urgente = p.compraUrgente;
    const faltan = new Set(p.faltantes());
    const enMenu = new Set<TipoIngrediente>();
    for (const m of p.estado.menu) {
      for (const c of this.receta(p, m.recetaId).componentes) enMenu.add(c.tipo);
    }
    const unidades = p.balance.mercado.unidadesPorPaquete;
    const filas = TIPOS_INGREDIENTE.map((t) => {
      const info = Partida.infoMercado(p.balance, t);
      const stock = p.inventario.cantidad(t);
      const lotes = p.estado.inventario.filter((l) => l.tipo === t).sort((a, b) => a.caduca - b.caduca);
      const proxima = lotes[0];
      const caduca = proxima
        ? proxima.caduca <= p.dia
          ? `<span class="malo">${proxima.cantidad} caducan hoy</span>`
          : `caduca día ${proxima.caduca}`
        : '';
      const precio = p.precioPaquete(t, urgente);
      const base = p.precioPaquete(t, false);
      const tendencia = !urgente && base !== info.precioPaquete ? (base > info.precioPaquete ? '<i class="sube">▲</i>' : '<i class="baja">▼</i>') : '';
      return `<tr class="${faltan.has(t) ? 'falta' : ''} ${enMenu.has(t) ? '' : 'fuera-menu'}">
        <td><b class="punto" style="background:${COLOR_INGREDIENTE[t]}"></b>${NOMBRE_INGREDIENTE[t]}${faltan.has(t) ? ' <em>¡falta!</em>' : ''}</td>
        <td class="num">${stock}</td>
        <td><small>${caduca || '—'}</small></td>
        <td><small>${info.caducidadDias} día${info.caducidadDias > 1 ? 's' : ''}</small></td>
        <td class="num">${precio} €${tendencia}</td>
        <td><button type="button" data-accion="comprar" data-valor="${t}" ${precio > p.caja ? 'disabled' : ''}>+${unidades}</button></td>
      </tr>`;
    }).join('');
    return `
      ${urgente ? `<p class="panel-aviso urgente">Servicio en marcha: el pedido urgente cuesta un ${Math.round(p.balance.mercado.recargoUrgente * 100)} % más.</p>` : '<p class="panel-aviso">Compra antes de abrir: los frescos caducan pronto y lo caducado se tira al cerrar.</p>'}
      <table class="tabla-mercado">
        <thead><tr><th>Ingrediente</th><th>Stock</th><th>Próxima caducidad</th><th>Dura</th><th>Paquete</th><th></th></tr></thead>
        <tbody>${filas}</tbody>
      </table>`;
  }

  private menu(p: Partida): string {
    const editable = p.menuEditable;
    const conLicencia = (p.balance.recetas as Receta[]).filter((r) => p.recetaConLicencia(r.id));
    const sinLicencia = (p.balance.recetas as Receta[]).filter((r) => !p.recetaConLicencia(r.id));
    const filas = conLicencia
      .map((r) => {
        const plato = p.estado.menu.find((m) => m.recetaId === r.id);
        const precio = plato ? p.precioMenu(r.id) : r.precio;
        const pct = plato ? Math.round((plato.factor - 1) * 100) : 0;
        const etiqueta = pct === 0 ? 'precio base' : `${pct > 0 ? '+' : ''}${pct} %`;
        return `<li class="${plato ? 'en-menu' : ''}">
          <button type="button" class="alternar" data-accion="menu" data-valor="${r.id}" ${editable ? '' : 'disabled'} aria-pressed="${!!plato}">${plato ? '✔' : '+'}</button>
          <div class="plato-info"><strong>${r.nombre}</strong><span class="chips">${chipsReceta(r, true)}</span></div>
          <div class="plato-precio">
            ${plato ? `<button type="button" data-accion="bajar" data-valor="${r.id}" ${editable ? '' : 'disabled'} aria-label="Bajar precio">−</button>` : ''}
            <strong>${precio} €</strong>
            ${plato ? `<button type="button" data-accion="subir" data-valor="${r.id}" ${editable ? '' : 'disabled'} aria-label="Subir precio">+</button>` : ''}
            <small class="${pct > 0 ? 'caro' : pct < 0 ? 'barato' : ''}">${plato ? etiqueta : ''}</small>
          </div>
        </li>`;
      })
      .join('');
    return `
      <p class="panel-aviso ${editable ? '' : 'urgente'}">${
        editable
          ? 'Elige qué se sirve hoy y a qué precio. Más caro deja más dinero, pero los clientes lo exigen más en la reseña.'
          : 'El restaurante está abierto: el menú y los precios se cambian en la preparación del día siguiente.'
      }</p>
      <ul class="lista-menu">${filas}</ul>
      ${sinLicencia.length ? `<p class="panel-nota">Sin licencia: ${sinLicencia.map((r) => r.nombre).join(', ')}. Cómpralas en la pestaña Licencias.</p>` : ''}`;
  }

  private licencias(p: Partida): string {
    const filas = p.licencias
      .map((l) => {
        const tiene = p.tieneLicencia(l.id);
        const motivo = p.motivoLicencia(l.id);
        const recetas = (l.recetas as string[]).map((id) => this.receta(p, id).nombre).join(', ');
        const req = l.reputacion ? `Requiere ${l.reputacion.toString().replace('.', ',')}★` : 'Sin requisito de reputación';
        const boton = tiene
          ? '<span class="sello">✔ Tuya</span>'
          : `<button type="button" data-accion="licencia" data-valor="${l.id}" ${motivo || !p.gestionAbierta || l.precio > p.caja ? 'disabled' : ''}>${l.precio} €</button>`;
        return `<li class="${tiene ? 'en-menu' : ''}">
          <div class="plato-info"><strong>${l.nombre}</strong><span class="detalle">${recetas}</span>
          <small class="${!tiene && motivo && motivo !== 'Ya la tienes' ? 'malo' : ''}">${req}${!tiene && motivo ? ` · ${motivo}` : ''}</small></div>
          ${boton}</li>`;
      })
      .join('');
    return `${this.avisoGestion(p, 'Las licencias deciden qué platos y bebidas puedes vender. Se pagan una vez.')}
      <ul class="lista-menu lista-gestion">${filas}</ul>`;
  }

  private personal(p: Partida): string {
    const rol = (id: string) => p.balance.personal.roles.find((r) => r.id === id)!;
    const barras = (v: number) => `<i class="medidor"><b style="width:${Math.round(((v - 0.7) / 0.6) * 100)}%"></b></i>`;
    const ficha = (e: Empleado, boton: string) => `<li>
        <b class="avatar" style="background:#${e.color.toString(16).padStart(6, '0')}">${e.nombre[0]}</b>
        <div class="plato-info"><strong>${e.nombre} · ${rol(e.rol).nombre}</strong>
          <span class="detalle">${rol(e.rol).descripcion}</span>
          <span class="stats">Velocidad ${barras(e.velocidad)} Destreza ${barras(e.destreza)}${e.dias ? ` · ${e.dias} día${e.dias > 1 ? 's' : ''} aquí` : ''}</span></div>
        <div class="salario"><strong>${e.salario} €</strong><small>al día</small>${boton}</div></li>`;
    const abierto = p.gestionAbierta;
    const lleno = p.estado.personal.length >= p.local.maxPersonal;
    const plantilla = p.estado.personal.length
      ? p.estado.personal.map((e) => ficha(e, `<button type="button" class="secundario" data-accion="despedir" data-valor="${e.id}" ${abierto ? '' : 'disabled'}>Despedir</button>`)).join('')
      : '<li class="vacio">Todavía no tienes empleados: haces todo tú.</li>';
    const candidatos = p
      .candidatos()
      .map((e) => ficha(e, `<button type="button" data-accion="contratar" data-valor="${e.id}" ${abierto && !lleno ? '' : 'disabled'}>Contratar</button>`))
      .join('');
    const salarios = p.estado.personal.reduce((t, e) => t + e.salario, 0);
    return `${this.avisoGestion(p, 'Los salarios se pagan solos al cerrar cada día. El camarero sirve lo que dejes en el pase.')}
      <h3>Tu plantilla <small>${p.estado.personal.length}/${p.local.maxPersonal} · ${salarios} € al día</small></h3>
      <ul class="lista-menu lista-gestion">${plantilla}</ul>
      <h3>Tablón de empleo <small>${lleno ? 'no caben más: amplía el local' : 'candidatos de hoy'}</small></h3>
      <ul class="lista-menu lista-gestion">${candidatos || '<li class="vacio">Mañana habrá más candidatos.</li>'}</ul>`;
  }

  private local(p: Partida): string {
    const abierto = p.gestionAbierta;
    const mejoras = p.mejoras
      .map((m) => {
        const n = p.nivelMejora(m.id);
        const sig = m.niveles[n];
        const nivel = n === 0 ? 'Básico' : m.niveles[n - 1].nombre;
        const puntos = Array.from({ length: m.niveles.length + 1 }, (_, i) => `<i class="${i <= n ? 'lleno' : ''}"></i>`).join('');
        return `<li class="${n ? 'en-menu' : ''}">
          <div class="plato-info"><strong>${m.nombre} <span class="niveles">${puntos}</span></strong><span class="detalle">${m.descripcion}</span><small>Ahora: ${nivel}${sig ? ` · siguiente: ${sig.nombre}` : ''}</small></div>
          ${sig ? `<button type="button" data-accion="mejora" data-valor="${m.id}" ${abierto && sig.precio <= p.caja ? '' : 'disabled'}>${sig.precio} €</button>` : '<span class="sello">Máximo</span>'}
        </li>`;
      })
      .join('');
    const deco = p.balance.decoracion
      .map((d) => {
        const tiene = p.estado.decoracion.includes(d.id);
        return `<li class="${tiene ? 'en-menu' : ''}">
          <div class="plato-info"><strong>${d.nombre}</strong><span class="detalle">+${d.ambiente} de ambiente${d.luz ? ` · ${d.luz} € de luz al día` : ''}</span></div>
          ${tiene ? '<span class="sello">✔ Puesta</span>' : `<button type="button" data-accion="decoracion" data-valor="${d.id}" ${abierto && d.precio <= p.caja ? '' : 'disabled'}>${d.precio} €</button>`}
        </li>`;
      })
      .join('');
    const sig = p.siguienteLocal;
    const ampliar = sig
      ? `<li><div class="plato-info"><strong>${sig.nombre}</strong><span class="detalle">Se abre la pared al local de al lado: ${p.layout.ampliacion.mesas.length} mesas más y sitio para ${sig.maxPersonal} empleados.</span>
          <small class="${p.reputacion < sig.reputacion ? 'malo' : ''}">Requiere ${sig.reputacion}★ · alquiler ${sig.alquiler} € al día (ahora ${p.local.alquiler} €)</small></div>
          <button type="button" data-accion="ampliar" ${abierto && sig.precio <= p.caja && p.reputacion >= sig.reputacion ? '' : 'disabled'}>${sig.precio} €</button></li>`
      : `<li class="en-menu"><div class="plato-info"><strong>${p.local.nombre}</strong><span class="detalle">Ya tienes el local más grande disponible.</span></div></li>`;
    return `${this.avisoGestion(p, `Ambiente: ${p.ambiente} punto${p.ambiente === 1 ? '' : 's'}. El ambiente hace a los clientes más pacientes y generosos, y los gourmets lo exigen.`)}
      <h3>Equipamiento</h3><ul class="lista-menu lista-gestion">${mejoras}</ul>
      <h3>Ambiente y decoración</h3><ul class="lista-menu lista-gestion">${deco}</ul>
      <h3>Distribución</h3><ul class="lista-menu lista-gestion"><li><div class="plato-info"><strong>Mover mesas y decoración</strong><span class="detalle">Arrastra con el ratón o el dedo; las piezas encajan en una rejilla. Gratis.</span></div>
        <button type="button" data-accion="editar" ${abierto ? '' : 'disabled'}>Editar</button></li></ul>
      <h3>Ampliar el local</h3><ul class="lista-menu lista-gestion">${ampliar}</ul>
      <h3>Bar y coctelería</h3><ul class="lista-menu lista-gestion">${this.barra(p)}</ul>`;
  }

  /** Fase 6: la barra de bar (sala nueva, taburetes y turno de noche). */
  private barra(p: Partida): string {
    const cfg = p.balance.bar;
    if (p.tieneBarra) {
      const bar = p.estado.menu.filter((m) => (this.receta(p, m.recetaId) as Receta).deBar).length;
      return `<li class="en-menu"><div class="plato-info"><strong>🍸 Barra de bar</strong><span class="detalle">Cada noche, tras el servicio, abre el bar ${Math.round(cfg.duracionNoche / 60)} min con clientes de bar (${cfg.luzNoche} € de luz). ${
        bar ? `Hoy hay ${bar} bebida${bar > 1 ? 's' : ''} de bar en el menú.` : 'Pon cerveza, vino o cócteles en el menú para que abra.'
      }</span></div><span class="sello">✔ Tuya</span></li>`;
    }
    const motivo = p.motivoBarra();
    return `<li><div class="plato-info"><strong>🍸 Barra de bar</strong><span class="detalle">Se abre la pared del fondo: barra con ${p.layout.bar.taburetes.length} taburetes, estante de botellas, máquina de hielo, licuadora y coctelera. Abre un turno de noche y permite la licencia de coctelería y contratar bartender.</span>
      ${motivo ? `<small class="malo">${motivo}</small>` : ''}</div>
      <button type="button" data-accion="barra" ${p.gestionAbierta && !motivo && cfg.precio <= p.caja ? '' : 'disabled'}>${cfg.precio} €</button></li>`;
  }

  private avisoGestion(p: Partida, texto: string): string {
    return p.gestionAbierta
      ? `<p class="panel-aviso">${texto}</p>`
      : '<p class="panel-aviso urgente">El restaurante está abierto: compras, contratos y mejoras se hacen en la preparación.</p>';
  }

  private receta(p: Partida, id: string): Receta {
    return p.balance.recetas.find((r) => r.id === id) as Receta;
  }

  private el(selector: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(selector);
    if (!e) throw new Error(`Falta el elemento de la interfaz: ${selector}`);
    return e;
  }
}
