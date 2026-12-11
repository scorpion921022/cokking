import { Musica, type Ambiente } from './Musica';

/**
 * Efectos sintetizados con Web Audio: sin archivos, cada evento de juego tiene
 * un sonido corto con algo de variación para que no canse al repetirse.
 */
export type Sonido =
  | 'coger'
  | 'soltar'
  | 'emplatar'
  | 'cortar'
  | 'cortado'
  | 'fregar'
  | 'listo'
  | 'quemado'
  | 'fuego'
  | 'servir'
  | 'monedas'
  | 'enfado'
  | 'error'
  | 'campana'
  // Fase 7: avisos urgentes, logros y el bar
  | 'alerta'
  | 'logro'
  | 'hielo'
  | 'botella'
  | 'agitar'
  | 'licuadora';

/** Volúmenes (0–1) que se guardan en el navegador. */
export type AjustesSonido = { efectos: number; musica: number };
const CLAVE_AJUSTES = 'fogones-sonido';

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private maestro: GainNode | null = null;
  private salidaMusica: GainNode | null = null;
  private musica: Musica | null = null;
  private ambiente: Ambiente | null = null;
  ajustes: AjustesSonido = AudioSystem.cargarAjustes();
  private ultimoCorte = 0;
  private ultimaAlerta = -10;
  private ultimoAgitado = 0;
  silenciado = false;

  constructor() {
    const desbloquear = () => {
      void this.desbloquear();
      window.removeEventListener('pointerdown', desbloquear);
      window.removeEventListener('keydown', desbloquear);
    };
    window.addEventListener('pointerdown', desbloquear);
    window.addEventListener('keydown', desbloquear);
  }

  async desbloquear(): Promise<void> {
    if (this.ctx) return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.maestro = this.ctx.createGain();
    this.maestro.gain.value = this.ajustes.efectos;
    this.maestro.connect(this.ctx.destination);
    this.salidaMusica = this.ctx.createGain();
    this.salidaMusica.gain.value = this.ajustes.musica;
    this.salidaMusica.connect(this.ctx.destination);
    this.musica = new Musica(this.ctx, this.salidaMusica);
    await this.ctx.resume();
    this.musica.poner(this.ajustes.musica > 0 ? this.ambiente : null);
  }

  /** Fase 7: música según dónde se esté (null: sin música). */
  ponerAmbiente(a: Ambiente | null): void {
    if (a === this.ambiente) return;
    this.ambiente = a;
    this.musica?.poner(this.ajustes.musica > 0 ? a : null);
  }

  /** Cambia los volúmenes y los guarda. */
  ajustar(cambio: Partial<AjustesSonido>): void {
    const limitar = (x: number) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));
    this.ajustes = { efectos: limitar(cambio.efectos ?? this.ajustes.efectos), musica: limitar(cambio.musica ?? this.ajustes.musica) };
    if (this.maestro) this.maestro.gain.value = this.ajustes.efectos;
    if (this.salidaMusica) this.salidaMusica.gain.value = this.ajustes.musica;
    this.musica?.poner(this.ajustes.musica > 0 ? this.ambiente : null);
    try {
      localStorage.setItem(CLAVE_AJUSTES, JSON.stringify(this.ajustes));
    } catch {
      // Sin almacenamiento: valen hasta recargar.
    }
  }

  private static cargarAjustes(): AjustesSonido {
    try {
      const a = JSON.parse(localStorage.getItem(CLAVE_AJUSTES) ?? 'null') as AjustesSonido | null;
      if (a && typeof a.efectos === 'number' && typeof a.musica === 'number') return a;
    } catch {
      // Valores por defecto.
    }
    return { efectos: 0.6, musica: 0.35 };
  }

  tocar(s: Sonido): void {
    const ctx = this.ctx;
    if (!ctx || !this.maestro || ctx.state !== 'running' || this.silenciado || this.ajustes.efectos <= 0) return;
    const t = ctx.currentTime;
    const v = 1 + (Math.random() - 0.5) * 0.12; // variación cosmética, no afecta al juego
    switch (s) {
      case 'coger':
        this.tono('triangle', 420 * v, 620 * v, 0.08, 0.09, t);
        break;
      case 'soltar':
        this.tono('triangle', 360 * v, 240 * v, 0.07, 0.08, t);
        break;
      case 'emplatar':
        this.tono('sine', 660 * v, 880 * v, 0.1, 0.08, t);
        break;
      case 'cortar':
        if (t - this.ultimoCorte < 0.13) return;
        this.ultimoCorte = t;
        this.ruido(0.05, 2400 * v, 0.12, t);
        break;
      case 'cortado':
        this.tono('square', 520, 780, 0.1, 0.05, t);
        break;
      case 'fregar':
        if (t - this.ultimoCorte < 0.2) return;
        this.ultimoCorte = t;
        this.ruido(0.18, 900 * v, 0.05, t);
        break;
      case 'listo':
        this.tono('sine', 880, 880, 0.12, 0.09, t);
        this.tono('sine', 1320, 1320, 0.16, 0.08, t + 0.1);
        break;
      case 'quemado':
        this.tono('sawtooth', 300, 180, 0.3, 0.06, t);
        break;
      case 'fuego':
        for (let i = 0; i < 3; i += 1) this.tono('square', 880, 660, 0.15, 0.07, t + i * 0.22);
        break;
      case 'servir':
        this.tono('triangle', 523, 784, 0.18, 0.1, t);
        break;
      case 'monedas':
        this.tono('square', 1046, 1046, 0.06, 0.05, t);
        this.tono('square', 1568, 1568, 0.12, 0.05, t + 0.07);
        break;
      case 'enfado':
        this.tono('sawtooth', 220, 110, 0.35, 0.07, t);
        break;
      case 'error':
        this.tono('square', 180, 160, 0.09, 0.04, t);
        break;
      case 'campana':
        this.tono('sine', 1760, 1700, 0.5, 0.08, t);
        break;
      case 'alerta':
        // Muchos urgentes seguidos (fuego + aviso) suenan una sola vez.
        if (t - this.ultimaAlerta < 1.5) return;
        this.ultimaAlerta = t;
        this.tono('square', 988, 988, 0.12, 0.05, t);
        this.tono('square', 740, 740, 0.16, 0.05, t + 0.14);
        break;
      case 'logro':
        [523, 659, 784, 1046].forEach((f, i) => this.tono('triangle', f, f, i === 3 ? 0.4 : 0.14, 0.08, t + i * 0.1));
        break;
      case 'hielo':
        for (let i = 0; i < 3; i += 1) this.tono('sine', (2600 + i * 300) * v, 1800 * v, 0.05, 0.04, t + i * 0.05);
        break;
      case 'botella':
        this.ruido(0.25, 700 * v, 0.06, t);
        this.tono('sine', 300 * v, 520 * v, 0.25, 0.03, t);
        break;
      case 'agitar':
        if (t - this.ultimoAgitado < 0.18) return;
        this.ultimoAgitado = t;
        this.ruido(0.09, 3200 * v, 0.07, t);
        break;
      case 'licuadora':
        this.tono('sawtooth', 110, 150, 1.2, 0.025, t);
        this.ruido(1.2, 500, 0.03, t);
        break;
    }
  }

  private tono(tipo: OscillatorType, desde: number, hasta: number, dur: number, vol: number, t: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(desde, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, hasta), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.maestro!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private ruido(dur: number, frecuencia: number, vol: number, t: number): void {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const datos = buffer.getChannelData(0);
    for (let i = 0; i < datos.length; i += 1) datos[i] = (Math.random() * 2 - 1) * (1 - i / datos.length);
    const fuente = ctx.createBufferSource();
    fuente.buffer = buffer;
    const filtro = ctx.createBiquadFilter();
    filtro.type = 'bandpass';
    filtro.frequency.value = frecuencia;
    const g = ctx.createGain();
    g.gain.value = vol;
    fuente.connect(filtro).connect(g).connect(this.maestro!);
    fuente.start(t);
  }

  dispose(): void {
    this.musica?.detener();
    void this.ctx?.close();
    this.ctx = null;
  }
}
