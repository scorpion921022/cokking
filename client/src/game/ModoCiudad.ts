import * as THREE from 'three';
import type { InputController } from '../core/InputController';
import { Player } from '../entities/Player';
import { StaffView } from '../render/Characters';
import type { ChefView } from '../render/Characters';
import { CiudadVista } from '../render/CiudadVista';
import { Api, ConexionCiudad, type Destino, type Ficha, type MensajeChat, type Parcela, type Paseante, type Perfil } from '../net/Red';
import { CIUDAD, edificioTrabajo, junto, parcela as posParcela, sueldoTurno } from '../sim/Ciudad';
import type { AudioSystem } from '../systems/AudioSystem';
import type { CameraRig } from '../systems/CameraRig';
import { estrellas } from '../ui/Hud';
import { escapar } from '../ui/Vestibulo';
import { nombreRol } from '../ui/PanelEmpleo';
import type { WorldOverlay } from '../ui/WorldOverlay';

export type ServiciosCiudad = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  cameraRig: CameraRig;
  input: InputController;
  overlay: WorldOverlay;
  audio: AudioSystem;
  api: Api;
  chef: ChefView;
  canvas: HTMLCanvasElement;
  ajustes: () => { velocidad: number; multiplicadorCorrer: number; aceleracion: number };
  avisar: (texto: string, tipo: 'info' | 'urgente' | 'logro') => void;
  /** Entrar en una sala de cocina (tu local, el de otro a comer o un turno). Lanza si no se puede. */
  entrar: (destino: Destino, nombre: string) => Promise<void>;
  /** Volver a la pantalla de inicio. */
  salir: () => void;
  /** Abrir la lista de tus restaurantes (crear, unirse con código). */
  misRestaurantes: () => void;
  /** Restaurante tuyo que sigue abierto mientras paseas (su puerta te devuelve dentro sin más). */
  miLocal: () => string | null;
  /** Fase 5: restaurante de otro jugador donde trabajas (su puerta te lleva a trabajar). */
  miTrabajo: () => string | null;
  /** Abrir el tablón de empleo. */
  empleo: () => void;
};

type Otro = { datos: Paseante; x: number; z: number; dicho: { texto: string; hasta: number } | null };

const ESTADOS: Record<Parcela['estado'], string> = {
  abierto: 'Abierto',
  bar: 'Bar de noche',
  preparando: 'Preparando',
  cerrando: 'Cerrando',
  cerrado: 'Cerrado',
  quiebra: 'En quiebra',
};

/**
 * La ciudad compartida (fase 4, GDD sección 12): pasear por la calle, ver los
 * restaurantes de los demás con sus estrellas y entrar a comer, trabajar en los
 * restaurantes de bots, volver a tu local y hablar en la plaza.
 */
export class ModoCiudad {
  activo = false;
  readonly vista = new CiudadVista();
  private jugador = new Player(this.vista.obstaculos);
  private readonly otrosVista = new StaffView();
  private conexion: ConexionCiudad | null = null;
  private yo = '';
  perfil: Perfil | null = null;
  parcelas: Parcela[] = [];
  private readonly otros = new Map<string, Otro>();
  private objetivo: string | null = null;
  private envio = 0;
  private ultimoMov = '';
  private fichaAbierta: string | null = null;
  /** Puerta a la que ya se giró la cámara y tiempo parado delante de una puerta. */
  private orientadoA: string | null = null;
  private quieto = 0;
  private miDicho: { texto: string; hasta: number } | null = null;
  private readonly mov = new THREE.Vector2();
  private readonly tmp = new THREE.Vector3();
  private readonly raiz = new THREE.Group();

  constructor(private readonly s: ServiciosCiudad) {
    this.raiz.add(this.vista.grupo, this.otrosVista.grupo);
    this.raiz.visible = false;
    s.scene.add(this.raiz);
    this.el('#ciudad-salir').addEventListener('click', () => this.s.salir());
    this.el('#ciudad-mapa').addEventListener('click', () => this.abrirMapa());
    this.el('#ciudad-local').addEventListener('click', () => {
      const id = this.s.miLocal();
      if (id) this.irA(id);
    });
    this.el('#ficha-cerrar').addEventListener('click', () => this.cerrarFicha());
    this.el('#chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = this.el('#chat-texto') as HTMLInputElement;
      const texto = input.value.trim();
      if (texto && this.conexion) this.conexion.chat(texto);
      input.value = '';
      input.blur();
      this.s.canvas.focus();
    });
    this.el('#pantalla-ficha').addEventListener('click', (e) => void this.clicFicha(e));
    this.el('#pantalla-ficha').addEventListener('submit', (e) => void this.comer(e as SubmitEvent));
    window.addEventListener('keydown', (e) => {
      if (!this.activo || e.repeat || e.target instanceof HTMLInputElement) return;
      if (e.code === 'Enter' && !this.fichaAbierta) {
        e.preventDefault();
        (this.el('#chat-texto') as HTMLInputElement).focus();
      }
      if (e.code === 'KeyM') this.fichaAbierta === 'mapa' ? this.cerrarFicha() : this.abrirMapa();
    });
  }

  get posicion(): THREE.Vector3 {
    return this.jugador.posicion;
  }

  get conectado(): boolean {
    return this.conexion !== null;
  }

  // ---------------------------------------------------------------------------
  // Entrar y salir

  /** Sale a la calle (en `regreso` si viene de un local). */
  async entrar(destino?: { x: number; z: number } | { cerca: string }): Promise<void> {
    const c = new ConexionCiudad(this.s.api);
    const fijo = destino && 'x' in destino ? destino : undefined;
    const b = await c.conectar(fijo?.x, fijo?.z);
    this.conexion = c;
    this.yo = b.yo;
    this.perfil = b.perfil;
    this.parcelas = b.parcelas;
    this.otros.clear();
    this.alPaseantes(b.paseantes);
    this.vista.actualizar(this.parcelas);
    // Saliendo por la puerta de tu local: la calle aparece delante de él.
    const regreso = destino && 'cerca' in destino ? this.regresoDe({ tipo: 'socio', restauranteId: destino.cerca }) : fijo;
    const inicio = regreso ?? CIUDAD.mapa.inicio;
    this.jugador = new Player(this.vista.obstaculos);
    // Al salir de un edificio: de espaldas a su puerta y con la cámara mirando su fachada.
    const puerta = regreso
      ? [...this.vista.puertas.entries()].find(([, e]) => Math.hypot(e.puerta.x - inicio.x, e.puerta.z - inicio.z) < 1.5)
      : undefined;
    this.jugador.colocar(inicio.x, inicio.z, puerta ? puerta[1].giro + Math.PI : Math.PI);
    if (puerta) {
      this.s.cameraRig.orientar(puerta[1].giro);
      this.orientadoA = puerta[0];
    }
    c.alPaseantes = (p) => this.alPaseantes(p);
    c.alParcelas = (p) => {
      this.parcelas = p;
      this.vista.actualizar(p);
      if (this.fichaAbierta && !this.fichaAbierta.startsWith('trabajo:') && this.fichaAbierta !== 'mapa') void this.abrirFicha(this.fichaAbierta, false);
    };
    c.alChat = (m) => this.alChat(m);
    c.alBienvenida = (n) => {
      this.yo = n.yo;
      this.perfil = n.perfil;
      this.parcelas = n.parcelas;
      this.alPaseantes(n.paseantes);
      this.el('#aviso-red').hidden = true;
    };
    c.alCaida = () => (this.el('#aviso-red').hidden = false);
    c.alVuelta = () => (this.el('#aviso-red').hidden = true);
    c.alSalir = (motivo) => {
      this.conexion = null;
      this.s.avisar(motivo, 'urgente');
      this.s.salir();
    };
    const lista = this.el('#chat-lista');
    lista.replaceChildren();
    for (const m of b.chat) this.alChat(m, false);
    this.mostrar(true);
    this.actualizarPerfil();
    void this.refrescarPerfil();
    this.s.cameraRig.snap(this.jugador.posicion);
  }

  /** Deja la calle (para entrar en un local o volver al inicio). */
  async dejar(): Promise<void> {
    this.mostrar(false);
    this.cerrarFicha();
    const c = this.conexion;
    this.conexion = null;
    await c?.salir();
  }

  private mostrar(si: boolean): void {
    this.activo = si;
    this.raiz.visible = si;
    if (si) this.raiz.add(this.s.chef.raiz);
    this.s.cameraRig.enCiudad = si;
    document.body.classList.toggle('en-ciudad', si);
    for (const id of ['#hud-ciudad', '#chat', '#pista-ciudad']) this.el(id).hidden = !si;
    // En la calle el botón táctil de acción sirve para entrar por las puertas.
    this.el('#boton-coger').textContent = si ? 'Entrar' : 'Coger';
    if (!si) this.s.overlay.clear();
  }

  /** Vuelve a pedir la cartera (cambia al cobrar un turno o pagar una comida). */
  async refrescarPerfil(): Promise<void> {
    try {
      const yo = await this.s.api.yo();
      this.perfil = { nombre: yo.nombre, cartera: yo.cartera, inspiradoHasta: yo.inspiradoHasta };
      this.actualizarPerfil();
    } catch {
      // Sin red: se queda lo que había.
    }
  }

  private actualizarPerfil(): void {
    const p = this.perfil;
    if (!p) return;
    this.el('#ciudad-nombre').textContent = p.nombre;
    this.el('#ciudad-cartera').textContent = `${Math.round(p.cartera * 100) / 100} €`;
    this.el('#ciudad-inspirado').hidden = p.inspiradoHasta < Date.now();
  }

  // ---------------------------------------------------------------------------
  // Red

  private alPaseantes(lista: Paseante[]): void {
    const vivos = new Set<string>();
    for (const p of lista) {
      if (p.id === this.yo) continue;
      vivos.add(p.id);
      const o = this.otros.get(p.id);
      if (o) o.datos = p;
      else this.otros.set(p.id, { datos: p, x: p.x, z: p.z, dicho: null });
    }
    for (const id of this.otros.keys()) if (!vivos.has(id)) this.otros.delete(id);
  }

  private alChat(m: MensajeChat, nuevo = true): void {
    const lista = this.el('#chat-lista');
    const li = document.createElement('li');
    li.innerHTML = `<b>${escapar(m.nombre)}</b> ${escapar(m.texto)}`;
    // Fase 7 (antiabuso): denunciar un mensaje de otro jugador.
    if (m.nombre !== this.perfil?.nombre && m.nombre !== 'Moderación') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'boton-denunciar';
      b.title = 'Denunciar este mensaje';
      b.setAttribute('aria-label', `Denunciar el mensaje de ${m.nombre}`);
      b.textContent = '⚑';
      b.addEventListener('click', () => void this.denunciar(b, { tipo: 'chat', contra: m.nombre, contenido: m.texto }));
      li.append(b);
    }
    lista.append(li);
    while (lista.children.length > 8) lista.firstElementChild?.remove();
    if (!nuevo) return;
    const hasta = performance.now() + 5000;
    if (m.nombre === this.perfil?.nombre) this.miDicho = { texto: m.texto, hasta };
    for (const o of this.otros.values()) if (o.datos.nombre === m.nombre) o.dicho = { texto: m.texto, hasta };
  }

  // ---------------------------------------------------------------------------
  // Bucle

  update(dt: number, tiempo: number, reducirMovimiento: boolean): void {
    const s = this.s;
    const bloqueado = this.fichaAbierta !== null;
    if (s.input.consumirEscape()) this.cerrarFicha();
    s.input.consumirPanel();
    s.input.consumirNumero();
    s.input.leerMovimiento(this.mov);
    if (bloqueado) this.mov.set(0, 0);
    this.jugador.circulos = [...this.otros.values()];
    this.jugador.update(dt, this.mov, s.cameraRig.angulo, s.input.corriendo(), s.ajustes());

    // ~10 envíos por segundo (la sala de la ciudad va a 10 Hz).
    this.envio = Math.max(0, this.envio - dt);
    const p = this.jugador.posicion;
    const andando = this.jugador.velocidad.length() > 0.2;
    const m = `${p.x.toFixed(2)}|${p.z.toFixed(2)}|${this.jugador.orientacion.toFixed(2)}|${andando}`;
    if (this.conexion && m !== this.ultimoMov && this.envio === 0) {
      this.ultimoMov = m;
      this.envio = 1 / CIUDAD.hz;
      this.conexion.mover(p.x, p.z, this.jugador.orientacion, andando);
    }

    this.objetivo = this.puertaCercana();
    // Parado ante una puerta, la cámara gira para enseñar su fachada (sin girar
    // mientras se anda, para no cambiar los controles a mitad de paso).
    this.quieto = this.jugador.velocidad.length() < 0.15 ? this.quieto + dt : 0;
    if (!this.objetivo) this.orientadoA = null;
    else if (this.objetivo !== this.orientadoA && this.quieto > 0.35) {
      const e = this.vista.puertas.get(this.objetivo);
      if (e) s.cameraRig.orientar(e.giro);
      this.orientadoA = this.objetivo;
    }
    if (s.input.consumirInteractuar() && this.objetivo && !bloqueado) {
      // Tu local (abierto o no, si no está en quiebra): se entra directamente.
      const mio = this.parcelas.find((x) => x.id === this.objetivo);
      if (this.objetivo === 'tablon') s.empleo();
      else if (mio && this.soySocio(mio) && mio.estado !== 'quiebra') void this.entrarEnMiLocal(mio.id);
      else if (mio && this.s.miTrabajo() === mio.id && mio.estado !== 'quiebra') void this.entrarEnMiLocal(mio.id, 'contratado');
      else void this.abrirFicha(this.objetivo);
    }
    this.pista();

    // Vista: mi chef, los demás (suavizados) y carteles.
    const animDt = reducirMovimiento ? 0 : dt;
    s.chef.raiz.position.set(p.x, 0, p.z);
    s.chef.raiz.rotation.y = this.jugador.orientacion;
    s.chef.update(animDt, this.jugador.velocidad.length(), null, false, tiempo);
    const k = 1 - Math.exp(-10 * dt);
    const vista = [...this.otros.values()].map((o) => {
      o.x += (o.datos.x - o.x) * k;
      o.z += (o.datos.z - o.z) * k;
      return { empleado: { id: o.datos.id, rol: 'socio', color: o.datos.color }, x: o.x, z: o.z, rumbo: o.datos.rumbo - Math.PI, mano: null, andando: o.datos.andando, trabajando: false };
    });
    this.otrosVista.update(vista, animDt, tiempo, s.ajustes().velocidad);
    this.vista.update(animDt, tiempo, [p, ...this.otros.values()]);
    this.etiquetas();
  }

  private entrando = false;

  private async entrarEnMiLocal(id: string, tipo: 'socio' | 'contratado' = 'socio'): Promise<void> {
    if (this.entrando) return;
    this.entrando = true;
    try {
      await this.s.entrar({ tipo, restauranteId: id }, this.nombreDe(id));
    } catch (err) {
      this.s.avisar((err as Error).message, 'urgente');
    } finally {
      this.entrando = false;
    }
  }

  /** Recuadro con cómo va tu local mientras paseas (clic: ir a su puerta). */
  estadoLocal(texto: string | null): void {
    const el = this.el('#ciudad-local');
    el.hidden = texto === null;
    if (texto !== null && el.textContent !== texto) el.textContent = texto;
  }

  private puertaCercana(): string | null {
    const p = this.jugador.posicion;
    let mejor: string | null = null;
    let d = Infinity;
    for (const [id, e] of this.vista.puertas) {
      if (!junto(e, p.x, p.z)) continue;
      const dist = Math.hypot(e.puerta.x - p.x, e.puerta.z - p.z);
      if (dist < d) {
        d = dist;
        mejor = id;
      }
    }
    return mejor;
  }

  private nombreDe(id: string): string {
    if (id.startsWith('trabajo:')) return CIUDAD.trabajos.find((t) => `trabajo:${t.id}` === id)?.nombre ?? '';
    if (id.startsWith('solar:')) return 'Parcela libre';
    if (id === 'tablon') return 'Tablón de empleo';
    return this.parcelas.find((p) => p.id === id)?.nombre ?? '';
  }

  private pista(): void {
    const k = (t: string) => `<kbd>${t}</kbd>`;
    const mio = this.parcelas.find((x) => x.id === this.objetivo);
    const verbo =
      this.objetivo === 'tablon' || this.objetivo?.startsWith('solar:')
        ? 'mirar'
        : mio && this.soySocio(mio) && mio.estado !== 'quiebra'
          ? 'entrar a cocinar en'
          : mio && this.s.miTrabajo() === mio.id && mio.estado !== 'quiebra'
            ? 'entrar a trabajar en'
            : 'entrar en';
    const html = this.objetivo
      ? `${k('E')} ${verbo} ${this.objetivo === 'tablon' ? 'el tablón de empleo' : escapar(this.nombreDe(this.objetivo))}`
      : `${k('WASD')} pasear · acércate a una puerta · ${k('Intro')} hablar · ${k('M')} mapa`;
    const el = this.el('#pista-ciudad');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  private etiquetas(): void {
    const s = this.s;
    s.overlay.begin();
    for (const p of this.parcelas) {
      if (!this.vista.anclaCartel(p.id, this.tmp)) continue;
      const busca = p.seBusca?.length && p.estado !== 'quiebra' ? `<span class="se-busca">Se busca ${p.seBusca.map((r) => nombreRol(r).toLowerCase()).join(' y ')}</span>` : '';
      const html = `<b>${escapar(p.nombre)}</b>${estrellas(p.reputacion)}<span class="estado-${p.estado}">${ESTADOS[p.estado]}</span>${busca}`;
      s.overlay.poner(`cartel-${p.id}`, this.tmp, s.camera, html, `cartel ${this.objetivo === p.id ? 'activo' : ''}`);
    }
    for (const t of CIUDAD.trabajos) {
      if (!this.vista.anclaCartel(`trabajo:${t.id}`, this.tmp)) continue;
      s.overlay.poner(`cartel-${t.id}`, this.tmp.setY(this.tmp.y + 1.2), s.camera, `<b>${escapar(t.nombre)}</b><span class="estado-trabajo">Se busca cocinero</span>`, `cartel trabajo ${this.objetivo === `trabajo:${t.id}` ? 'activo' : ''}`);
    }
    if (this.vista.anclaCartel('tablon', this.tmp)) {
      const n = this.parcelas.reduce((t, p) => t + (p.seBusca?.length ?? 0), 0);
      s.overlay.poner('cartel-tablon', this.tmp.setY(2.9), s.camera, `<b>💼 Tablón de empleo</b><span class="estado-trabajo">${n ? `${n} anuncio${n > 1 ? 's' : ''}` : 'Busco trabajo'}</span>`, `cartel trabajo ${this.objetivo === 'tablon' ? 'activo' : ''}`);
    }
    if (this.objetivo?.startsWith('solar:') && this.vista.anclaCartel(this.objetivo, this.tmp)) {
      s.overlay.poner('cartel-solar', this.tmp.setY(1.9), s.camera, '<b>Se alquila</b>', 'cartel activo');
    }
    const ahora = performance.now();
    for (const o of this.otros.values()) {
      if (!this.otrosVista.posicionCabeza(o.datos.id, this.tmp)) continue;
      const dicho = o.dicho && o.dicho.hasta > ahora ? `<span class="dicho">${escapar(o.dicho.texto)}</span>` : '';
      s.overlay.poner(`paseante-${o.datos.id}`, this.tmp, s.camera, `<b class="nombre-empleado" style="--c:#${o.datos.color.toString(16).padStart(6, '0')}">${escapar(o.datos.nombre)}</b>${dicho}`, 'burbuja empleado socio');
    }
    if (this.miDicho && this.miDicho.hasta > ahora) {
      this.tmp.copy(this.jugador.posicion).setY(2.05);
      s.overlay.poner('mi-dicho', this.tmp, s.camera, `<span class="dicho">${escapar(this.miDicho.texto)}</span>`, 'burbuja suave');
    }
    s.overlay.end();
  }

  // ---------------------------------------------------------------------------
  // Fichas: restaurante, trabajo, solar y mapa

  private soySocio(p: Parcela): boolean {
    const yo = this.perfil?.nombre.toLowerCase();
    return p.socios.some((x) => x.toLowerCase() === yo);
  }

  private abrirPantalla(id: string, sobretitulo: string, titulo: string, cuerpo: string): void {
    this.fichaAbierta = id;
    this.s.input.soltarTodo();
    this.s.input.bloqueado = true;
    this.el('#ficha-sobretitulo').textContent = sobretitulo;
    this.el('#ficha-titulo').textContent = titulo;
    this.el('#ficha-cuerpo').innerHTML = cuerpo;
    this.error('');
    this.el('#pantalla-ficha').hidden = false;
  }

  cerrarFicha(): void {
    if (!this.fichaAbierta) return;
    this.fichaAbierta = null;
    this.el('#pantalla-ficha').hidden = true;
    this.s.input.bloqueado = false;
    this.s.canvas.focus();
  }

  private error(texto: string): void {
    const e = this.el('#ficha-error');
    e.textContent = texto;
    e.hidden = texto === '';
  }

  async abrirFicha(id: string, sonar = true): Promise<void> {
    if (sonar) this.s.audio.tocar('campana');
    if (id.startsWith('trabajo:')) {
      const t = CIUDAD.trabajos.find((x) => `trabajo:${x.id}` === id)!;
      this.abrirPantalla(id, 'Restaurante de la ciudad', t.nombre, `
        <p class="ficha-lema">${escapar(t.descripcion)}</p>
        <div class="resumen-grid">
          <div><span>Sueldo fijo</span><strong>${t.salarioBase} €</strong></div>
          <div><span>Por cliente atendido</span><strong>+${t.porCliente} €</strong></div>
          <div><span>Turno</span><strong>${Math.round(t.segundosServicio / 60 * 10) / 10} min</strong></div>
          <div><span>Ejemplo, 8 clientes</span><strong>${sueldoTurno(t, 8)} €</strong></div>
        </div>
        <p class="equipo-nota">Cocinas tú; ${t.personal.map((r) => (r === 'camarero' ? 'un camarero' : r === 'friegaplatos' ? 'un friegaplatos' : r)).join(' y ')} de la casa te ayuda${t.personal.length > 1 ? 'n' : ''}. El sueldo va a tu cartera al cerrar. Sirve para reabrir si tu restaurante quiebra.</p>
        <button type="button" class="boton-principal" data-ficha="trabajar" data-id="${t.id}">Trabajar un turno</button>`);
      return;
    }
    if (id.startsWith('solar:')) {
      this.abrirPantalla(id, 'Parcela libre', 'Se alquila', `
        <p class="ficha-lema">Aquí puede abrir su local cualquiera. Cada restaurante nuevo ocupa la primera parcela libre de la calle.</p>
        <button type="button" class="boton-principal" data-ficha="mis">Mis restaurantes · crear uno</button>`);
      return;
    }
    const p = this.parcelas.find((x) => x.id === id);
    if (!p) return;
    let f: Ficha;
    try {
      f = await this.s.api.ficha(id);
    } catch (e) {
      this.abrirPantalla(id, 'Restaurante', p.nombre, '');
      this.error((e as Error).message);
      return;
    }
    if (this.fichaAbierta && this.fichaAbierta !== id && !sonar) return;
    const socio = this.soySocio(p);
    const cartera = this.perfil?.cartera ?? 0;
    let accion = '';
    if (socio && f.estado === 'quiebra') {
      const a = CIUDAD.reapertura.aporte;
      accion = `<p class="equipo-nota">Quebró. Se reabre desde el día 1 conservando licencias, mejoras y decoración, con ${a} € de tu cartera (tienes ${cartera} €).</p>
        <button type="button" class="boton-principal" data-ficha="reabrir" data-id="${id}" ${cartera < a ? 'disabled' : ''}>Reabrir por ${a} €</button>
        ${cartera < a ? '<p class="equipo-nota">Trabaja un turno en el Gran Hotel o en La Cadena, o busca trabajo en el <button type="button" class="boton-texto" data-ficha="tablon">tablón de empleo</button>, para reunirlo.</p>' : ''}`;
    } else if (socio) {
      accion = `<button type="button" class="boton-principal" data-ficha="cocinar" data-id="${id}">Entrar a cocinar</button>`;
    } else if (this.s.miTrabajo() === id && f.estado !== 'quiebra') {
      accion = `<p class="equipo-nota">Trabajas aquí. Cocinas y sirves con ellos; el sueldo se cobra al cerrar el día.</p>
        <button type="button" class="boton-principal" data-ficha="contratado" data-id="${id}">Entrar a trabajar</button>`;
    } else if (f.estado === 'bar') {
      // Fase 6: de noche solo hay bar.
      const bar = f.carta.filter((c) => c.deBar);
      const opcion = (c: Ficha['carta'][number], marcado: boolean) =>
        `<label class="opcion-carta"><input type="radio" name="bebida" value="${c.id}" data-precio="${c.precio}" ${marcado ? 'checked' : ''}/> <span>${escapar(c.nombre)}</span><b>${c.precio} €</b></label>`;
      accion = bar.length
        ? `<form class="carta" data-ficha-form="comer" data-id="${id}">
          <h3>🍸 Carta del bar</h3>
          ${bar.map((c, i) => opcion(c, i === 0)).join('')}
          <p class="equipo-nota">Es de noche: la cocina ha cerrado y solo está la barra. Pagas de tu cartera (${cartera} €) al terminar.</p>
          <button type="submit" class="boton-principal">Entrar a tomar algo</button>
        </form>`
        : '<p class="equipo-nota">El bar está abierto, pero hoy no tiene nada en la carta.</p>';
    } else if (f.estado === 'abierto') {
      const comidas = f.carta.filter((c) => !c.bebida);
      const bebidas = f.carta.filter((c) => c.bebida);
      const opcion = (c: Ficha['carta'][number], grupo: string, marcado: boolean) =>
        `<label class="opcion-carta"><input type="radio" name="${grupo}" value="${c.id}" data-precio="${c.precio}" ${marcado ? 'checked' : ''}/> <span>${escapar(c.nombre)}</span><b>${c.precio} €</b></label>`;
      accion = `<form class="carta" data-ficha-form="comer" data-id="${id}">
          <h3>La carta</h3>
          ${comidas.map((c, i) => opcion(c, 'comida', i === 0)).join('')}
          ${bebidas.length ? `<h3>Para beber</h3><label class="opcion-carta"><input type="radio" name="bebida" value="" checked/> <span>Nada</span><b></b></label>${bebidas.map((c) => opcion(c, 'bebida', false)).join('')}` : ''}
          <p class="equipo-nota">Pagas de tu cartera (${cartera} €) al terminar, con propina según el servicio. Comer fuera te deja <b>inspirado</b>: cocinas más rápido un rato.</p>
          <button type="submit" class="boton-principal">Entrar a comer</button>
        </form>`;
    } else {
      accion = `<p class="equipo-nota">${f.estado === 'preparando' ? 'Están preparando el día: vuelve cuando abran.' : 'Ahora está cerrado: sus dueños no están dentro.'}</p>`;
    }
    const resenas = f.resenas
      .map(
        (r) => `<li>${estrellas(r.estrellas)} <span>“${escapar(r.motivo)}”</span>${r.jugador ? ` <small class="jugador">— ${escapar(r.jugador)}</small>` : ''}${r.sinPeso ? ' <small class="sin-peso" title="No cuenta en la reputación">(no cuenta)</small>' : ''}${r.jugador && r.jugador !== this.perfil?.nombre ? ` <button type="button" class="boton-denunciar" data-ficha="denunciar" data-id="${id}" data-contra="${escapar(r.jugador)}" data-contenido="${escapar(r.motivo)}" title="Denunciar esta reseña" aria-label="Denunciar la reseña de ${escapar(r.jugador)}">⚑</button>` : ''}${r.evidencias?.length ? `<small class="evidencia">${r.evidencias.map(escapar).join(' · ')}</small>` : ''}</li>`,
      )
      .join('');
    this.abrirPantalla(id, `Día ${f.dia} · ${ESTADOS[f.estado]}`, f.nombre, `
      <p class="ficha-rep">${estrellas(f.reputacion)} <b>${f.reputacion.toFixed(1).replace('.', ',')}</b> · ${f.socios.map(escapar).join(', ')}${f.empleados?.length ? ` · trabajan aquí ${f.empleados.map(escapar).join(', ')}` : ''}</p>
      ${accion}
      ${f.seBusca?.length && !socio ? `<p class="equipo-nota se-busca-nota">Se busca ${f.seBusca.map((r) => nombreRol(r).toLowerCase()).join(' y ')}. <button type="button" class="boton-texto" data-ficha="tablon">Ver el tablón de empleo</button></p>` : ''}
      <h3>Reseñas</h3>
      <ul class="resenas">${resenas || '<li class="vacio">Aún no tiene reseñas.</li>'}</ul>`);
    this.fichaAbierta = id;
  }

  private abrirMapa(): void {
    if (!this.activo) return;
    const fila = (id: string, nombre: string, detalle: string) =>
      `<li><div class="plato-info"><strong>${escapar(nombre)}</strong><span class="detalle">${detalle}</span></div><button type="button" data-ficha="ir" data-id="${id}">Ir</button></li>`;
    const filas = [
      fila('plaza', 'Plaza', 'Fuente y chat de la ciudad'),
      fila('tablon', '💼 Tablón de empleo', 'Anuncios de trabajo de los restaurantes'),
      ...CIUDAD.trabajos.map((t) => fila(`trabajo:${t.id}`, t.nombre, `Trabajo: ${t.salarioBase} € + ${t.porCliente} € por cliente`)),
      ...[...this.parcelas]
        .sort((a, b) => Number(this.soySocio(b)) - Number(this.soySocio(a)) || b.reputacion - a.reputacion)
        .map((p) => fila(p.id, `${this.soySocio(p) ? '🏠 ' : ''}${p.nombre}`, `${estrellas(p.reputacion)} ${ESTADOS[p.estado]}`)),
    ];
    this.abrirPantalla('mapa', 'Mapa de la ciudad', 'Ir a…', `<ul class="lista-menu lista-gestion">${filas.join('')}</ul>`);
  }

  private irA(id: string): void {
    const t = CIUDAD.trabajos.find((w) => `trabajo:${w.id}` === id);
    const p = this.parcelas.find((w) => w.id === id);
    const e = t ? edificioTrabajo(t) : p ? posParcela(p.parcela) : (this.vista.puertas.get(id) ?? null);
    const inicio = CIUDAD.mapa.inicio;
    // Delante de la puerta, mirándola.
    const x = e ? e.puerta.x + e.normal.x * 0.6 : inicio.x;
    const z = e ? e.puerta.z + e.normal.z * 0.6 : inicio.z;
    this.jugador.colocar(x, z, e ? e.giro : Math.PI);
    if (e) this.s.cameraRig.orientar(e.giro);
    this.orientadoA = id;
    this.s.cameraRig.snap(this.jugador.posicion);
    this.cerrarFicha();
  }

  /** Elegido el pedido de la carta: a comer. */
  private async comer(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const boton = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    if (boton.disabled) return;
    const datos = new FormData(form);
    const pedido = [String(datos.get('comida') ?? ''), String(datos.get('bebida') ?? '')].filter(Boolean);
    await this.ir({ tipo: 'cliente', restauranteId: form.dataset.id!, pedido }, this.nombreDe(form.dataset.id!), boton);
  }

  /** Fase 7: manda una denuncia a la moderación. */
  private async denunciar(b: HTMLButtonElement, datos: Parameters<ServiciosCiudad['api']['reportar']>[0]): Promise<void> {
    if (b.disabled) return;
    b.disabled = true;
    try {
      await this.s.api.reportar(datos);
      b.textContent = '✓';
      b.title = 'Denunciado';
      this.s.avisar('Denuncia enviada a la moderación', 'info');
    } catch (err) {
      this.s.avisar((err as Error).message, 'urgente');
      b.disabled = false;
    }
  }

  private async clicFicha(e: Event): Promise<void> {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ficha]');
    if (!b || b.disabled) return;
    const id = b.dataset.id ?? '';
    switch (b.dataset.ficha) {
      case 'ir':
        this.irA(id);
        return;
      case 'mis':
        this.cerrarFicha();
        this.s.misRestaurantes();
        return;
      case 'cocinar':
        await this.ir({ tipo: 'socio', restauranteId: id }, this.nombreDe(id), b);
        return;
      case 'contratado':
        await this.ir({ tipo: 'contratado', restauranteId: id }, this.nombreDe(id), b);
        return;
      case 'tablon':
        this.cerrarFicha();
        this.s.empleo();
        return;
      case 'trabajar':
        await this.ir({ tipo: 'empleado', trabajoId: id }, CIUDAD.trabajos.find((t) => t.id === id)?.nombre ?? '', b);
        return;
      case 'denunciar':
        await this.denunciar(b, { tipo: 'resena', contra: b.dataset.contra ?? '', contenido: b.dataset.contenido ?? '', restauranteId: id });
        return;
      case 'reabrir':
        b.disabled = true;
        try {
          const r = await this.s.api.reabrir(id);
          if (this.perfil) this.perfil.cartera = r.cartera;
          this.actualizarPerfil();
          this.s.audio.tocar('monedas');
          this.s.avisar('¡Reabierto! Empiezas otra vez desde el día 1', 'logro');
          this.parcelas = this.parcelas.map((p) => (p.id === id ? { ...p, estado: 'cerrado' as const } : p));
          this.vista.actualizar(this.parcelas);
          await this.abrirFicha(id, false);
        } catch (err) {
          this.error((err as Error).message);
          b.disabled = false;
        }
    }
  }

  private async ir(destino: Destino, nombre: string, boton: HTMLButtonElement): Promise<void> {
    boton.disabled = true;
    this.error('');
    try {
      await this.s.entrar(destino, nombre);
    } catch (err) {
      this.error((err as Error).message);
      boton.disabled = false;
    }
  }

  /** Puerta del edificio de un destino: ahí se vuelve a la calle al salir. */
  regresoDe(destino: Destino): { x: number; z: number } {
    const t = destino.tipo === 'empleado' ? CIUDAD.trabajos.find((w) => w.id === destino.trabajoId) : null;
    const p = destino.tipo !== 'empleado' ? this.parcelas.find((w) => w.id === destino.restauranteId) : null;
    const e = t ? edificioTrabajo(t) : p ? posParcela(p.parcela) : null;
    return e ? { x: e.puerta.x + e.normal.x * 0.6, z: e.puerta.z + e.normal.z * 0.6 } : { ...CIUDAD.mapa.inicio };
  }

  /** Para las pruebas: ponerse delante de una puerta. */
  teleport(id: string): void {
    this.irA(id);
  }

  diagnostico() {
    return {
      yo: this.yo,
      cartera: this.perfil?.cartera ?? null,
      objetivo: this.objetivo,
      ficha: this.fichaAbierta,
      x: this.jugador.posicion.x,
      z: this.jugador.posicion.z,
      parcelas: this.parcelas.map((p) => ({ id: p.id, nombre: p.nombre, estado: p.estado, parcela: p.parcela })),
      paseantes: [...this.otros.values()].map((o) => o.datos.nombre),
    };
  }

  private el(selector: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(selector);
    if (!e) throw new Error(`Falta el elemento: ${selector}`);
    return e;
  }
}
