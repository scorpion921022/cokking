import * as THREE from 'three';

/**
 * Intenciones del jugador (GDD sección 4):
 * WASD/flechas mover · E coger/soltar · Espacio (mantener) usar estación ·
 * Shift correr · R girar cámara · rueda zoom. En táctil: joystick + botones.
 */
export class InputController {
  private readonly teclas = new Set<string>();
  private readonly puntero = new THREE.Vector2();
  private readonly vector = new THREE.Vector2();
  private stickId: number | null = null;
  private stickCentro = { x: 0, y: 0, radio: 1 };

  private interactuarPendiente = false;
  private girarPendiente = 0;
  private zoomPendiente = 0;
  private usarTactil = false;
  private numeroPendiente: number | null = null;
  private panelPendiente = false;
  private escapePendiente = false;
  /** Con un panel abierto el teclado no mueve al chef. */
  bloqueado = false;

  private readonly onKeyDown = (e: KeyboardEvent) => {
    // Escribiendo en un formulario (cuenta, chat): las teclas son texto, no juego.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      if (e.code === 'Escape') this.escapePendiente = true;
      return;
    }
    if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'Tab') this.panelPendiente = true;
      if (e.code === 'Escape') this.escapePendiente = true;
    }
    if (this.bloqueado) return;
    if (!e.repeat) {
      const digito = /^Digit([1-5])$/.exec(e.code);
      if (digito) this.numeroPendiente = Number(digito[1]) - 1;
      if (e.code === 'KeyE') this.interactuarPendiente = true;
      if (e.code === 'KeyR') this.girarPendiente += 1;
    }
    this.teclas.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.teclas.delete(e.code);
  };

  private readonly onBlur = () => {
    this.teclas.clear();
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (Math.abs(e.deltaY) < 1) return;
    this.zoomPendiente += Math.sign(e.deltaY);
  };

  private readonly onStickDown = (e: PointerEvent) => {
    e.preventDefault();
    const r = this.stick.getBoundingClientRect();
    this.stickId = e.pointerId;
    this.stickCentro = { x: r.left + r.width / 2, y: r.top + r.height / 2, radio: r.width * 0.42 };
    try {
      this.stick.setPointerCapture(e.pointerId);
    } catch {
      // Los eventos sintéticos de las pruebas no siempre se pueden capturar.
    }
    this.moverStick(e.clientX, e.clientY);
  };

  private readonly onStickMove = (e: PointerEvent) => {
    if (e.pointerId !== this.stickId) return;
    e.preventDefault();
    this.moverStick(e.clientX, e.clientY);
  };

  private readonly onStickUp = (e: PointerEvent) => {
    if (e.pointerId !== this.stickId) return;
    this.stickId = null;
    this.puntero.set(0, 0);
    this.knob.style.transform = 'translate(-50%, -50%)';
  };

  private readonly onCogerDown = (e: PointerEvent) => {
    e.preventDefault();
    this.interactuarPendiente = true;
  };

  private readonly onUsarDown = (e: PointerEvent) => {
    e.preventDefault();
    this.usarTactil = true;
  };

  private readonly onUsarUp = () => {
    this.usarTactil = false;
  };

  constructor(
    private readonly canvas: HTMLElement,
    private readonly stick: HTMLElement,
    private readonly knob: HTMLElement,
    private readonly botonCoger: HTMLElement,
    private readonly botonUsar: HTMLElement,
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: true });
    this.stick.addEventListener('pointerdown', this.onStickDown);
    this.stick.addEventListener('pointermove', this.onStickMove);
    this.stick.addEventListener('pointerup', this.onStickUp);
    this.stick.addEventListener('pointercancel', this.onStickUp);
    this.botonCoger.addEventListener('pointerdown', this.onCogerDown);
    this.botonUsar.addEventListener('pointerdown', this.onUsarDown);
    this.botonUsar.addEventListener('pointerup', this.onUsarUp);
    this.botonUsar.addEventListener('pointercancel', this.onUsarUp);
    this.botonUsar.addEventListener('pointerleave', this.onUsarUp);
  }

  /** Movimiento en pantalla: x derecha, y abajo (hacia la cámara). */
  leerMovimiento(destino: THREE.Vector2): THREE.Vector2 {
    this.vector.set(0, 0);
    const t = this.teclas;
    if (t.has('KeyA') || t.has('ArrowLeft')) this.vector.x -= 1;
    if (t.has('KeyD') || t.has('ArrowRight')) this.vector.x += 1;
    if (t.has('KeyW') || t.has('ArrowUp')) this.vector.y -= 1;
    if (t.has('KeyS') || t.has('ArrowDown')) this.vector.y += 1;
    destino.copy(this.vector).add(this.puntero);
    if (destino.lengthSq() > 1) destino.normalize();
    return destino;
  }

  /** Tecla numérica 1–4 pulsada (índice 0–3), para elegir en un dispensador. */
  consumirNumero(): number | null {
    const v = this.numeroPendiente;
    this.numeroPendiente = null;
    return v;
  }

  /** Para botones de la interfaz que eligen ingrediente. */
  pulsarNumero(i: number): void {
    this.numeroPendiente = i;
  }

  consumirPanel(): boolean {
    const v = this.panelPendiente;
    this.panelPendiente = false;
    return v;
  }

  consumirEscape(): boolean {
    const v = this.escapePendiente;
    this.escapePendiente = false;
    return v;
  }

  /** Suelta todo al abrir un panel para que el chef no siga andando. */
  soltarTodo(): void {
    this.teclas.clear();
    this.interactuarPendiente = false;
    this.numeroPendiente = null;
    this.usarTactil = false;
  }

  corriendo(): boolean {
    return this.teclas.has('ShiftLeft') || this.teclas.has('ShiftRight');
  }

  usando(): boolean {
    return this.teclas.has('Space') || this.usarTactil;
  }

  /** Pulsación de E desde la última lectura (flanco). */
  consumirInteractuar(): boolean {
    const v = this.interactuarPendiente;
    this.interactuarPendiente = false;
    return v;
  }

  consumirGiro(): number {
    const v = this.girarPendiente;
    this.girarPendiente = 0;
    return v;
  }

  consumirZoom(): number {
    const v = this.zoomPendiente;
    this.zoomPendiente = 0;
    return v;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.stick.removeEventListener('pointerdown', this.onStickDown);
    this.stick.removeEventListener('pointermove', this.onStickMove);
    this.stick.removeEventListener('pointerup', this.onStickUp);
    this.stick.removeEventListener('pointercancel', this.onStickUp);
    this.botonCoger.removeEventListener('pointerdown', this.onCogerDown);
    this.botonUsar.removeEventListener('pointerdown', this.onUsarDown);
    this.botonUsar.removeEventListener('pointerup', this.onUsarUp);
    this.botonUsar.removeEventListener('pointercancel', this.onUsarUp);
    this.botonUsar.removeEventListener('pointerleave', this.onUsarUp);
  }

  private moverStick(x: number, y: number): void {
    const c = this.stickCentro;
    this.puntero.set((x - c.x) / c.radio, (y - c.y) / c.radio);
    if (this.puntero.lengthSq() > 1) this.puntero.normalize();
    this.knob.style.transform = `translate(calc(-50% + ${this.puntero.x * 38}px), calc(-50% + ${this.puntero.y * 38}px))`;
  }
}
