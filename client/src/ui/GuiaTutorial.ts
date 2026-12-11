import { cumplir, pasoActual, PASOS_TUTORIAL, tutorialNuevo, type EstadoTutorial } from '../sim/Tutorial';
import type { EventoJuego } from '../sim/types';

const CLAVE = 'fogones-tutorial';

/**
 * Fase 7: tarjeta del tutorial del primer día. Guarda el progreso en el
 * navegador; se puede saltar y no vuelve a salir al terminarlo.
 */
export class GuiaTutorial {
  private estado: EstadoTutorial;
  private visible = false;
  private readonly raiz = this.el('#tutorial');
  private ultimo = '';

  constructor(
    private readonly guardar: boolean,
    private readonly tactil: () => boolean,
  ) {
    this.estado = this.cargar();
    this.el('#tutorial-saltar').addEventListener('click', () => this.saltar());
  }

  get terminado(): boolean {
    return this.estado.terminado;
  }

  get hechos(): readonly string[] {
    return this.estado.hechos;
  }

  /** Mostrar u ocultar (solo se ve en tu restaurante mientras no esté terminado). */
  mostrar(si: boolean): void {
    this.visible = si && !this.estado.terminado;
    this.raiz.hidden = !this.visible;
    if (this.visible) {
      this.dibujar();
      this.colocar();
    }
  }

  /**
   * Debajo de lo que haya arriba a la izquierda (placas del HUD y, en móvil en
   * vertical, la barra del equipo que baja de línea), para no taparlo.
   */
  private colocado = 0;

  colocar(): void {
    // Se llama cada fotograma: medir el HUD solo dos veces por segundo.
    const ahora = performance.now();
    if (!this.visible || ahora - this.colocado < 500) return;
    this.colocado = ahora;
    const ancho = this.raiz.getBoundingClientRect().width || 300;
    let abajo = 0;
    for (const sel of ['#hud-izquierda', '#placa-equipo']) {
      const e = document.querySelector<HTMLElement>(sel);
      if (!e || e.hidden || !e.getClientRects().length) continue;
      const r = e.getBoundingClientRect();
      if (r.height && r.left < ancho + 20 && r.top < window.innerHeight / 2) abajo = Math.max(abajo, r.bottom);
    }
    if (abajo) this.raiz.style.top = `${Math.round(abajo + 10)}px`;
  }

  /** Empieza de cero (banco de pruebas). */
  reiniciar(): void {
    this.estado = tutorialNuevo();
    this.ultimo = '';
    this.persistir();
  }

  evento(e: EventoJuego | string): void {
    if (!cumplir(this.estado, e)) return;
    this.persistir();
    if (this.estado.terminado) {
      this.raiz.hidden = true;
      this.visible = false;
      this.alTerminar?.();
    } else if (this.visible) this.dibujar();
  }

  alTerminar: (() => void) | null = null;

  private saltar(): void {
    this.estado.terminado = true;
    this.persistir();
    this.mostrar(false);
  }

  private dibujar(): void {
    const p = pasoActual(this.estado);
    if (!p) return;
    const i = PASOS_TUTORIAL.indexOf(p);
    const html = `${p.id}|${this.tactil()}|${this.estado.hechos.length}`;
    if (html === this.ultimo) return;
    this.ultimo = html;
    this.el('#tutorial-paso').textContent = `Primer día · paso ${i + 1} de ${PASOS_TUTORIAL.length}`;
    this.el('#tutorial-titulo').textContent = p.titulo;
    this.el('#tutorial-texto').innerHTML = this.tactil() && p.tactil ? p.tactil : p.texto;
    this.el('#tutorial-puntos').innerHTML = PASOS_TUTORIAL.map((x) => `<i class="${this.estado.hechos.includes(x.id) ? 'hecho' : x === p ? 'actual' : ''}"></i>`).join('');
    this.raiz.dataset.paso = p.id;
  }

  private cargar(): EstadoTutorial {
    if (!this.guardar) return tutorialNuevo();
    try {
      const t = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as EstadoTutorial | null;
      if (t && Array.isArray(t.hechos)) return t;
    } catch {
      // Datos rotos: se empieza de cero.
    }
    return tutorialNuevo();
  }

  private persistir(): void {
    if (!this.guardar) return;
    try {
      localStorage.setItem(CLAVE, JSON.stringify(this.estado));
    } catch {
      // Sin almacenamiento: el tutorial vive en memoria.
    }
  }

  private el(sel: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(sel);
    if (!e) throw new Error(`Falta ${sel}`);
    return e;
  }
}
