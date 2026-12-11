/**
 * Fase 7: música de fondo sintetizada (sin archivos, funciona sin internet).
 * Tres ambientes: el día en la cocina (alegre), el bar de noche (jazz suave)
 * y la calle (solo acordes). Programa las notas un poco por delante con un
 * temporizador, como recomienda Web Audio.
 */
export type Ambiente = 'dia' | 'noche' | 'ciudad';

type Estilo = {
  bpm: number;
  /** Acordes (frecuencias en Hz), uno por compás. */
  acordes: number[][];
  bajo: boolean;
  /** Bajo andante (una nota por tiempo) o en la tónica a tiempos 1 y 3. */
  andante: boolean;
  platillo: boolean;
  onda: OscillatorType;
};

const n = (semitonos: number) => 220 * 2 ** (semitonos / 12);
// Grados a partir de La 220 Hz.
const C = 3, D = 5, E = 7, F = 8, G = 10, A = 12, B = 14;

const ESTILOS: Record<Ambiente, Estilo> = {
  dia: {
    bpm: 96,
    acordes: [[C, E, G], [A, C + 12, E + 12], [F, A, C + 12], [G, B, D + 12]].map((x) => x.map(n)),
    bajo: true,
    andante: false,
    platillo: true,
    onda: 'triangle',
  },
  noche: {
    bpm: 78,
    acordes: [[D, F, A, C + 12], [G - 12, B - 12, D, F], [C, E, G, B], [A - 12, C + 1, E, G]].map((x) => x.map(n)),
    bajo: true,
    andante: true,
    platillo: true,
    onda: 'sine',
  },
  ciudad: {
    bpm: 70,
    acordes: [[F, A, C + 12], [C, E, G], [D, F, A], [A - 12, C, E]].map((x) => x.map(n)),
    bajo: false,
    andante: false,
    platillo: false,
    onda: 'sine',
  },
};

export class Musica {
  private ambiente: Ambiente | null = null;
  private temporizador: number | null = null;
  private siguiente = 0;
  private tiempo = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly salida: GainNode,
  ) {}

  /** Cambia de ambiente (null: silencio). */
  poner(a: Ambiente | null): void {
    if (a === this.ambiente) return;
    this.ambiente = a;
    if (!a) {
      if (this.temporizador !== null) window.clearInterval(this.temporizador);
      this.temporizador = null;
      return;
    }
    this.tiempo = 0;
    this.siguiente = this.ctx.currentTime + 0.1;
    if (this.temporizador === null) this.temporizador = window.setInterval(() => this.programar(), 100);
  }

  detener(): void {
    this.poner(null);
  }

  private programar(): void {
    const a = this.ambiente;
    if (!a || this.ctx.state !== 'running') return;
    const e = ESTILOS[a];
    const pulso = 60 / e.bpm;
    while (this.siguiente < this.ctx.currentTime + 0.4) {
      const t = this.siguiente;
      const tiempoCompas = this.tiempo % 4;
      const acorde = e.acordes[Math.floor(this.tiempo / 4) % e.acordes.length];
      if (tiempoCompas === 0) for (const f of acorde) this.nota(e.onda, f, t, pulso * 3.8, 0.035);
      // Un arpegio suave en los tiempos 2 y 4.
      if (tiempoCompas % 2 === 1) this.nota('sine', acorde[(this.tiempo >> 1) % acorde.length] * 2, t, pulso * 0.9, 0.02);
      if (e.bajo && (e.andante || tiempoCompas % 2 === 0)) {
        const fb = e.andante ? acorde[tiempoCompas % acorde.length] / 2 : acorde[0] / 2;
        this.nota('triangle', fb, t, pulso * 0.9, 0.06);
      }
      if (e.platillo) this.platillo(t + pulso / 2);
      this.siguiente += pulso;
      this.tiempo += 1;
    }
  }

  private nota(onda: OscillatorType, f: number, t: number, dur: number, vol: number): void {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = onda;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.salida);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private platillo(t: number): void {
    const dur = 0.05;
    const b = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    const filtro = this.ctx.createBiquadFilter();
    filtro.type = 'highpass';
    filtro.frequency.value = 7000;
    const g = this.ctx.createGain();
    g.gain.value = 0.025;
    s.connect(filtro).connect(g).connect(this.salida);
    s.start(t);
  }
}
