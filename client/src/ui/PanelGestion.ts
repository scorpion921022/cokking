import { NOMBRE_INGREDIENTE } from '../sim/items';
import { Partida } from '../sim/Partida';
import type { Receta, TipoIngrediente } from '../sim/types';
import { TIPOS_INGREDIENTE } from '../sim/types';
import { COLOR_INGREDIENTE, chipsReceta } from './Hud';

export type Pestana = 'mercado' | 'menu';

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
      case 'comprar': {
        const r = p.comprar(valor as TipoIngrediente, 1);
        if (!r.ok) this.avisar(r.motivo);
        else this.alCambiar();
        break;
      }
      case 'menu':
        if (!p.alternarReceta(valor)) this.avisar(p.menuEditable ? 'El menú necesita al menos un plato' : 'El menú solo se cambia antes de abrir');
        else this.alCambiar();
        break;
      case 'subir':
      case 'bajar':
        if (!p.cambiarPrecio(valor, accion === 'subir' ? 1 : -1)) {
          this.avisar(p.menuEditable ? 'Ese precio está en el límite' : 'Los precios solo se cambian antes de abrir');
        } else this.alCambiar();
        break;
    }
    this.dibujar();
  }

  private dibujar(): void {
    const p = this.partida!;
    for (const b of this.raiz.querySelectorAll<HTMLElement>('.panel-pestanas button')) {
      b.classList.toggle('activa', b.dataset.valor === this.pestana);
    }
    this.el('#panel-caja').textContent = `Caja: ${Math.round(p.caja)} €`;
    this.cuerpo.innerHTML = this.pestana === 'mercado' ? this.mercado(p) : this.menu(p);
  }

  private mercado(p: Partida): string {
    const urgente = p.compraUrgente;
    const faltan = new Set(p.faltantes());
    const enMenu = new Set<TipoIngrediente>();
    for (const m of p.estado.menu) {
      for (const c of this.receta(p, m.recetaId).componentes) enMenu.add(c.tipo as TipoIngrediente);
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
    const filas = p.balance.recetas
      .map((r) => {
        const plato = p.estado.menu.find((m) => m.recetaId === r.id);
        const precio = plato ? p.precioMenu(r.id) : r.precio;
        const pct = plato ? Math.round((plato.factor - 1) * 100) : 0;
        const etiqueta = pct === 0 ? 'precio base' : `${pct > 0 ? '+' : ''}${pct} %`;
        return `<li class="${plato ? 'en-menu' : ''}">
          <button type="button" class="alternar" data-accion="menu" data-valor="${r.id}" ${editable ? '' : 'disabled'} aria-pressed="${!!plato}">${plato ? '✔' : '+'}</button>
          <div class="plato-info"><strong>${r.nombre}</strong><span class="chips">${chipsReceta(r as Receta, true)}</span></div>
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
      <ul class="lista-menu">${filas}</ul>`;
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
