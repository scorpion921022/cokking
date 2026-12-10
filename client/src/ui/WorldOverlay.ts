import * as THREE from 'three';

type Etiqueta = { el: HTMLDivElement; html: string; usado: boolean };

/**
 * Capa HTML anclada a puntos del mundo (burbujas de clientes, barras de progreso).
 * Reutiliza nodos por clave y solo reescribe el HTML cuando cambia.
 */
export class WorldOverlay {
  private readonly etiquetas = new Map<string, Etiqueta>();
  private readonly v = new THREE.Vector3();

  constructor(private readonly raiz: HTMLElement) {}

  begin(): void {
    for (const e of this.etiquetas.values()) e.usado = false;
  }

  poner(clave: string, mundo: THREE.Vector3, camara: THREE.Camera, html: string, clase = ''): void {
    let e = this.etiquetas.get(clave);
    if (!e) {
      const el = document.createElement('div');
      this.raiz.appendChild(el);
      e = { el, html: '', usado: true };
      this.etiquetas.set(clave, e);
    }
    e.usado = true;
    const cls = `etiqueta ${clase}`;
    if (e.el.className !== cls) e.el.className = cls;
    if (e.html !== html) {
      e.html = html;
      e.el.innerHTML = html;
    }
    this.v.copy(mundo).project(camara);
    const visible = this.v.z < 1;
    const x = (this.v.x * 0.5 + 0.5) * this.raiz.clientWidth;
    const y = (-this.v.y * 0.5 + 0.5) * this.raiz.clientHeight;
    e.el.style.display = visible ? '' : 'none';
    e.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }

  end(): void {
    for (const [clave, e] of this.etiquetas) {
      if (!e.usado) {
        e.el.remove();
        this.etiquetas.delete(clave);
      }
    }
  }

  clear(): void {
    for (const e of this.etiquetas.values()) e.el.remove();
    this.etiquetas.clear();
  }
}

/** Barra horizontal de progreso 0..1 con color. */
export function barra(valor: number, color: string, ancho = 56): string {
  const p = Math.max(0, Math.min(1, valor)) * 100;
  return `<div class="barra" style="width:${ancho}px"><i style="width:${p.toFixed(0)}%;background:${color}"></i></div>`;
}

/**
 * Fase 6: medidor del agitado de la coctelera. La aguja avanza mientras se
 * mantiene Espacio; hay que soltar con ella en la zona verde.
 */
export function medidorAgitado(agitado: number, cfg: { agitadoIdeal: number[]; agitadoMaximo: number }, ancho = 84): string {
  const pct = (v: number) => ((Math.min(v, cfg.agitadoMaximo) / cfg.agitadoMaximo) * 100).toFixed(1);
  const [a, b] = cfg.agitadoIdeal;
  return `<div class="medidor-agitado" style="width:${ancho}px"><b style="left:${pct(a)}%;width:${(Number(pct(b)) - Number(pct(a))).toFixed(1)}%"></b><i style="left:${pct(agitado)}%"></i></div>`;
}

/** Color de paciencia: verde → amarillo → rojo (GDD sección 6). */
export function colorPaciencia(fraccion: number): string {
  if (fraccion > 0.55) return '#5cc96b';
  if (fraccion > 0.25) return '#f2c14e';
  return '#e5493a';
}
