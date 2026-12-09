import * as THREE from 'three';
import balanceJson from '../config/balance.json';
import layoutJson from '../config/layout.json';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { Player } from '../entities/Player';
import { ChefView, CustomersView } from '../render/Characters';
import { KitchenView } from '../render/KitchenView';
import { disposeGeometrias, disposeMateriales } from '../render/materials';
import { nombreObjeto, esCortable } from '../sim/items';
import { Restaurant } from '../sim/Restaurant';
import type { Balance, EventoJuego, Layout } from '../sim/types';
import { AudioSystem } from '../systems/AudioSystem';
import { CameraRig } from '../systems/CameraRig';
import { DebugTools, type DebugTuning } from '../systems/DebugTools';
import { Hud, chipsReceta, estrellas } from '../ui/Hud';
import { WorldOverlay, barra, colorPaciencia } from '../ui/WorldOverlay';
import { createSeededRandom } from '../utils/random';

type Fase = 'inicio' | 'jugando' | 'resumen';

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
  private readonly input: InputController;
  private readonly audio = new AudioSystem();
  private readonly hud: Hud;
  private readonly overlay: WorldOverlay;
  private readonly cameraRig = new CameraRig(this.camera);
  private readonly loop = new Loop(
    (dt, t) => this.update(dt, t),
    () => this.render(),
  );
  private readonly balance: Balance = balanceJson;
  private readonly layout: Layout = layoutJson;

  private readonly tuning: DebugTuning;
  private readonly debugTools: DebugTools;

  private semilla = 1;
  private sim!: Restaurant;
  private cocina!: KitchenView;
  private jugador!: Player;
  private readonly chef = new ChefView();
  private readonly clientesVista = new CustomersView();
  private mundo = new THREE.Group();

  private fase: Fase = 'inicio';
  private objetivoId: string | null = null;
  private trabajando = false;
  private frame = 0;
  private tiempoVisual = 0;
  private pausadoCaptura = false;
  private reducirMovimiento = false;
  private readonly mov = new THREE.Vector2();
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.tuning = {
      speed: this.balance.jugador.velocidad,
      dashMultiplier: this.balance.jugador.multiplicadorCorrer,
      acceleration: this.balance.jugador.aceleracion,
      cameraLag: 0.16,
      exposure: 1.0,
      maxDpr: 2,
    };
    this.renderer.toneMappingExposure = this.tuning.exposure;

    this.input = new InputController(
      canvas,
      this.el('#touch-stick'),
      this.el('#touch-knob'),
      this.el('#boton-coger'),
      this.el('#boton-usar'),
    );
    this.hud = new Hud(
      () => this.empezar(),
      () => this.reiniciar(true),
    );
    this.overlay = new WorldOverlay(this.el('#overlay'));
    this.debugTools = new DebugTools(this.tuning, () => {
      this.renderer.toneMappingExposure = this.tuning.exposure;
      resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    });

    this.crearEscenaBase();
    this.reiniciar(false);
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    this.instalarHooks();
    this.publicarDiagnostico();
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.debugTools.dispose();
    this.cocina.dispose();
    this.overlay.clear();
    disposeGeometrias();
    disposeMateriales();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
  }

  // ---------------------------------------------------------------------------

  private empezar(): void {
    if (this.fase !== 'inicio') return;
    this.fase = 'jugando';
    this.hud.mostrarInicio(false);
    void this.audio.desbloquear();
    this.audio.tocar('campana');
    this.canvas.focus();
  }

  /** Monta una jornada nueva. `jugar` salta la pantalla de inicio. */
  private reiniciar(jugar: boolean): void {
    if (this.cocina) {
      this.mundo.remove(this.cocina.grupo);
      this.cocina.dispose();
    }
    this.sim = new Restaurant(structuredClone(this.balance), this.layout, createSeededRandom(this.semilla));
    this.cocina = new KitchenView(this.layout, this.sim);
    this.mundo.add(this.cocina.grupo);
    this.jugador = new Player(this.cocina.obstaculos);
    const inicio = this.layout.inicioJugador;
    this.jugador.colocar(inicio.x, inicio.z, 0);
    this.chef.estabilizar();
    this.clientesVista.update([], 0);
    this.overlay.clear();
    this.hud.ocultarResumen();
    this.fase = jugar ? 'jugando' : 'inicio';
    this.hud.mostrarInicio(!jugar);
    this.sincronizarVistas(0);
    this.cameraRig.snap(this.jugador.posicion);
    this.hud.update(this.sim, '');
    if (jugar) this.audio.tocar('campana');
  }

  private crearEscenaBase(): void {
    this.scene.background = new THREE.Color('#9cc7d9');
    this.scene.fog = new THREE.Fog('#9cc7d9', 30, 60);

    this.scene.add(new THREE.HemisphereLight('#fff6e6', '#6c5a48', 1.6));
    const sol = new THREE.DirectionalLight('#fff0d6', 2.4);
    sol.position.set(-6, 14, 8);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    sol.shadow.camera.near = 1;
    sol.shadow.camera.far = 40;
    sol.shadow.camera.left = -11;
    sol.shadow.camera.right = 11;
    sol.shadow.camera.top = 9;
    sol.shadow.camera.bottom = -9;
    sol.shadow.bias = -0.0008;
    sol.shadow.normalBias = 0.02;
    this.scene.add(sol);
    // Luz cálida de la cocina para separar zonas.
    const cocina = new THREE.PointLight('#ffd9a0', 12, 12, 2);
    cocina.position.set(0, 3.2, -2.5);
    this.scene.add(cocina);

    this.scene.add(this.mundo);
    this.mundo.add(this.chef.raiz);
    this.mundo.add(this.clientesVista.grupo);
  }

  // ---------------------------------------------------------------------------
  // Bucle

  private update(dt: number, _t: number): void {
    this.frame += 1;
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    if (this.pausadoCaptura) {
      this.publicarDiagnostico();
      return;
    }
    this.tiempoVisual += this.reducirMovimiento ? 0 : dt;

    const giro = this.input.consumirGiro();
    if (giro) this.cameraRig.girar(giro);
    const zoom = this.input.consumirZoom();
    if (zoom) this.cameraRig.zoom(zoom);

    if (this.fase === 'jugando') {
      this.paso(dt);
    } else {
      this.input.consumirInteractuar();
      this.input.leerMovimiento(this.mov);
    }

    this.sincronizarVistas(dt);
    this.cameraRig.update(dt, this.jugador.posicion, this.reducirMovimiento);
    this.publicarDiagnostico();
  }

  /** Un paso de juego: entrada → simulación → eventos. */
  private paso(dt: number): void {
    this.input.leerMovimiento(this.mov);
    this.jugador.update(dt, this.mov, this.cameraRig.angulo, this.input.corriendo(), {
      velocidad: this.tuning.speed,
      multiplicadorCorrer: this.tuning.dashMultiplier,
      aceleracion: this.tuning.acceleration,
    });

    this.objetivoId = this.buscarObjetivo();
    if (this.input.consumirInteractuar() && this.objetivoId) {
      this.sim.interactuar(this.objetivoId);
    }
    this.trabajando = this.input.usando() && this.objetivoId !== null && this.sim.usar(this.objetivoId, dt);

    this.sim.update(dt);
    for (const e of this.sim.sacarEventos()) this.alEvento(e);

    if (this.sim.terminada && this.fase === 'jugando') {
      this.fase = 'resumen';
      this.hud.mostrarResumen(this.sim);
    }
  }

  private alEvento(e: EventoJuego): void {
    switch (e.tipo) {
      case 'coger':
        this.audio.tocar('coger');
        this.chef.golpe();
        break;
      case 'soltar':
        this.audio.tocar('soltar');
        this.chef.golpe();
        break;
      case 'emplatar':
        this.audio.tocar('emplatar');
        this.chef.golpe();
        break;
      case 'cortando':
        this.audio.tocar('cortar');
        break;
      case 'cortado':
        this.audio.tocar('cortado');
        break;
      case 'fregando':
        this.audio.tocar('fregar');
        break;
      case 'fregado':
        this.audio.tocar('emplatar');
        break;
      case 'cocinado':
        this.audio.tocar('listo');
        break;
      case 'quemado':
        this.audio.tocar('quemado');
        this.hud.avisar('¡Se está quemando la carne!', 'urgente');
        break;
      case 'fuego':
        this.audio.tocar('fuego');
        this.hud.avisar('¡Fuego en la cocina! Coge el extintor', 'urgente');
        break;
      case 'apagado':
        this.hud.avisar('Fuego apagado', 'info');
        break;
      case 'clienteLlega':
        this.audio.tocar('campana');
        break;
      case 'pedidoTomado':
        this.audio.tocar('emplatar');
        this.hud.avisar(`Pedido: ${this.sim.receta(e.recetaId).nombre}`, 'info');
        break;
      case 'servido':
        this.audio.tocar('servir');
        break;
      case 'platoEquivocado':
        this.audio.tocar('error');
        break;
      case 'cobrado':
        this.audio.tocar('monedas');
        this.hud.avisar(`+${e.total} €${e.propina ? ` (propina ${e.propina} €)` : ''}`, 'logro');
        break;
      case 'enfadado':
        this.audio.tocar('enfado');
        this.hud.avisar('Un cliente se fue enfadado', 'urgente');
        break;
      case 'resena':
        if (e.resena.estrellas > 1) this.hud.avisar(`Nueva reseña ${'★'.repeat(e.resena.estrellas)} “${e.resena.motivo}”`, 'info');
        break;
      case 'invalido':
        this.audio.tocar('error');
        this.hud.avisar(e.motivo, 'info');
        break;
      case 'finJornada':
        this.audio.tocar('campana');
        break;
    }
  }

  /** La estación o mesa justo delante del chef, si está al alcance. */
  private buscarObjetivo(): string | null {
    const p = this.jugador.posicion;
    const f = this.jugador.adelante;
    const punto = this.tmp.set(p.x + f.x * 0.75, 0, p.z + f.z * 0.75);
    let mejor: string | null = null;
    let mejorD = 0.6;
    const probar = (id: string, x: number, z: number, hx: number, hz: number) => {
      const cx = THREE.MathUtils.clamp(punto.x, x - hx, x + hx);
      const cz = THREE.MathUtils.clamp(punto.z, z - hz, z + hz);
      const d = Math.hypot(punto.x - cx, punto.z - cz) + Math.hypot(p.x - x, p.z - z) * 0.05;
      if (d < mejorD) {
        mejorD = d;
        mejor = id;
      }
    };
    for (const e of this.sim.estaciones) probar(e.id, e.x, e.z, 0.5, 0.5);
    for (const m of this.sim.mesas) probar(m.id, m.x, m.z, 0.5, 0.4);
    return mejor;
  }

  // ---------------------------------------------------------------------------
  // Vista

  private sincronizarVistas(dt: number): void {
    const p = this.jugador.posicion;
    this.chef.raiz.position.set(p.x, 0, p.z);
    this.chef.raiz.rotation.y = this.jugador.orientacion;
    const animDt = this.reducirMovimiento ? 0 : dt;
    this.chef.update(animDt, this.jugador.velocidad.length(), this.sim.enMano, this.trabajando, this.tiempoVisual);
    this.clientesVista.update(this.sim.clientes, animDt);
    this.cocina.update(this.sim, this.fase === 'jugando' ? this.objetivoId : null, this.tiempoVisual, this.camera);

    this.overlay.begin();
    this.etiquetasEstaciones();
    this.etiquetasClientes();
    this.overlay.end();
    this.hud.update(this.sim, this.fase === 'jugando' ? this.pista() : '');
  }

  private etiquetasEstaciones(): void {
    const cfg = this.balance.estaciones;
    for (const e of this.sim.estaciones) {
      if (!this.cocina.anclaDe(e.id, this.tmp)) continue;
      const o = e.objeto;
      if (e.enLlamas) {
        this.overlay.poner(`e-${e.id}`, this.tmp.setY(this.tmp.y + 0.8), this.camera,
          `<span class="alerta">¡FUEGO!</span>${e.extincion > 0 ? barra(e.extincion, '#7fd3ff') : ''}`);
      } else if (e.tipo === 'tabla' && esCortable(o) && o.corte > 0) {
        this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, barra(o.corte, '#7fd3ff'));
      } else if (e.tipo === 'plancha' && o?.clase === 'ingrediente' && o.tipo === 'carne') {
        const total = cfg.segundosCoccion;
        if (o.estado === 'crudo') {
          this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, barra(o.coccion / total, '#5cc96b'));
        } else if (o.estado === 'cocinado') {
          const riesgo = (o.coccion - total) / cfg.segundosHastaQuemar;
          this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, `<span class="listo">✔</span>${riesgo > 0.4 ? barra(riesgo, '#f08a24') : ''}`, riesgo > 0.4 ? 'parpadeo' : '');
        } else {
          this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, '<span class="alerta">¡Quemado!</span>', 'parpadeo');
        }
      } else if (e.tipo === 'fregadero' && e.pila > 0) {
        this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, `<span class="contador">${e.pila} sucio${e.pila > 1 ? 's' : ''}</span>${e.progreso > 0 ? barra(e.progreso, '#7fd3ff') : ''}`);
      } else if (e.tipo === 'platos') {
        this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, `<span class="contador ${e.pila === 0 ? 'vacio' : ''}">${e.pila} limpio${e.pila === 1 ? '' : 's'}</span>`);
      }
    }
    if (this.objetivoId && this.fase === 'jugando') {
      const nombre = this.nombreObjetivo(this.objetivoId);
      if (nombre && this.cocina.anclaDe(this.objetivoId, this.tmp)) {
        this.overlay.poner('objetivo', this.tmp.setY(this.tmp.y - 0.45), this.camera, nombre, 'nombre-objetivo');
      }
    }
  }

  private etiquetasClientes(): void {
    for (const c of this.sim.clientes) {
      if (!this.clientesVista.posicionCabeza(c.id, this.tmp)) continue;
      const frac = c.paciencia / c.pacienciaMax;
      const color = colorPaciencia(frac);
      const anillo = `<i class="anillo" style="--p:${(frac * 100).toFixed(0)}%;--c:${color}"></i>`;
      let html = '';
      let clase = 'burbuja';
      switch (c.fase) {
        case 'cola':
          html = `${anillo}<span>Esperando mesa</span>`;
          break;
        case 'pidiendo':
          html = `${anillo}<b class="icono-pedir">!</b><span>Quiere pedir</span>`;
          break;
        case 'esperandoComida':
          html = `${anillo}<span class="chips">${chipsReceta(this.sim.receta(c.recetaId))}</span>`;
          break;
        case 'esperandoCuenta':
          html = `${anillo}<b class="icono-cuenta">€</b><span>La cuenta</span>`;
          break;
        case 'comiendo':
          html = '<span>😋</span>';
          clase = 'burbuja suave';
          break;
        case 'saliendo':
          if (c.enfadado) {
            html = '<span class="enfado">💢 1★</span>';
            clase = 'burbuja enfadado';
          } else {
            const r = this.sim.resenas.find((x) => x.clienteId === c.id);
            if (r) html = estrellas(r.estrellas);
            clase = 'burbuja suave';
          }
          break;
        default:
          break;
      }
      if (html) this.overlay.poner(`c-${c.id}`, this.tmp, this.camera, html, clase);
    }
  }

  private nombreObjetivo(id: string): string {
    const e = this.sim.estacion(id);
    if (e) {
      const nombres: Record<string, string> = {
        dispensador: e.ingrediente === 'pan' ? 'Despensa · pan' : `Nevera · ${e.ingrediente}`,
        encimera: 'Encimera',
        tabla: 'Tabla de cortar',
        plancha: 'Plancha',
        fregadero: 'Fregadero',
        platos: 'Platos limpios',
        extintor: 'Extintor',
        pase: 'Pase',
        basura: 'Basura',
      };
      return nombres[e.tipo];
    }
    const i = this.sim.mesas.findIndex((m) => m.id === id);
    return i >= 0 ? `Mesa ${i + 1}` : '';
  }

  /** Texto de ayuda contextual: qué hace E y Espacio ahora mismo. */
  private pista(): string {
    const id = this.objetivoId;
    const mano = this.sim.enMano;
    const k = (t: string) => `<kbd>${t}</kbd>`;
    if (!id) return mano ? `Llevas: ${nombreObjeto(mano)}` : `${k('WASD')} moverte · ${k('Shift')} correr · ${k('R')} girar cámara`;
    const e = this.sim.estacion(id);
    if (e) {
      if (e.enLlamas) return mano?.clase === 'extintor' ? `Mantén ${k('Espacio')} para apagar` : 'Coge el extintor (pared izquierda)';
      if (e.tipo === 'tabla' && esCortable(e.objeto) && !mano) return `Mantén ${k('Espacio')} para cortar`;
      if (e.tipo === 'fregadero') {
        if (mano?.clase === 'plato' && mano.sucio) return `${k('E')} dejar plato sucio`;
        if (!mano && e.pila > 0) return `Mantén ${k('Espacio')} para fregar`;
      }
      if (e.tipo === 'dispensador' && !mano) return `${k('E')} coger ${e.ingrediente}`;
      if (e.tipo === 'platos' && !mano) return `${k('E')} coger plato limpio`;
      if (e.tipo === 'extintor' && !mano && e.tieneExtintor) return `${k('E')} coger extintor`;
      if (e.tipo === 'plancha' && mano?.clase === 'ingrediente' && mano.tipo === 'carne') return `${k('E')} poner la carne en la plancha`;
      if (e.tipo === 'basura' && mano) return `${k('E')} tirar`;
      if (e.objeto && !mano) return `${k('E')} coger ${nombreObjeto(e.objeto).toLowerCase()}`;
      if (mano && !e.objeto) return `${k('E')} dejar ${nombreObjeto(mano).toLowerCase()}`;
      if (mano && e.objeto) return `${k('E')} combinar`;
      return '';
    }
    const mesa = this.sim.mesa(id)!;
    const c = this.sim.cliente(mesa.clienteId);
    if (!c) return mesa.objeto && !mano ? `${k('E')} recoger plato sucio` : 'Mesa libre';
    switch (c.fase) {
      case 'pidiendo':
        return `${k('E')} tomar el pedido`;
      case 'esperandoComida':
        return mano?.clase === 'plato' ? `${k('E')} servir` : `Pidió ${this.sim.receta(c.recetaId).nombre.toLowerCase()}`;
      case 'esperandoCuenta':
        return `${k('E')} cobrar`;
      default:
        return 'Está comiendo';
    }
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------------------
  // Pruebas y diagnóstico

  /** Coloca al chef frente a una estación o mesa (solo para pruebas). */
  private teleportFrente(id: string): void {
    const e = this.sim.estacion(id);
    const m = this.sim.mesa(id);
    const centro = e ?? m;
    if (!centro) throw new Error(`Objetivo desconocido: ${id}`);
    const candidatos = m
      ? [[0, -0.95]]
      : [[0, 0.95], [0, -0.95], [0.95, 0], [-0.95, 0]];
    for (const [dx, dz] of candidatos) {
      const x = centro.x + dx;
      const z = centro.z + dz;
      if (this.jugador.colisiona(x, z)) continue;
      this.jugador.colocar(x, z, Math.atan2(dx, dz));
      this.objetivoId = this.buscarObjetivo();
      return;
    }
    throw new Error(`No hay hueco libre frente a ${id}`);
  }

  private instalarHooks(): void {
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (valor: number) => {
        this.semilla = valor;
        this.reiniciar(this.fase !== 'inicio');
      },
      setState: (nombre: string) => {
        if (!['inicio', 'active-play', 'servicio', 'complete'].includes(nombre)) throw new Error(`Estado de prueba desconocido: ${nombre}`);
        this.reiniciar(nombre !== 'inicio');
        if (nombre === 'servicio') {
          // Escena de servicio representativa: clientes en varias fases.
          const a = this.sim.crearCliente('hamburguesa');
          const b = this.sim.crearCliente('ensalada');
          this.sim.crearCliente('ensalada');
          for (let i = 0; i < 80; i += 1) this.sim.update(0.1);
          this.sim.interactuar(a.mesaId!);
          this.sim.interactuar(b.mesaId!);
          this.sim.estacion('tabla-1')!.objeto = { clase: 'ingrediente', tipo: 'lechuga', estado: 'crudo', corte: 0.5, coccion: 0 };
          this.sim.estacion('plancha-1')!.objeto = { clase: 'ingrediente', tipo: 'carne', estado: 'crudo', corte: 0, coccion: 4 };
          this.sim.estacion('pase-1')!.objeto = { clase: 'plato', sucio: false, contenido: [{ clase: 'ingrediente', tipo: 'pan', estado: 'crudo', corte: 0, coccion: 0 }] };
          this.sim.enMano = { clase: 'ingrediente', tipo: 'tomate', estado: 'cortado', corte: 1, coccion: 0 };
          this.jugador.colocar(-1.2, -2.6, 0.4);
          this.sim.sacarEventos();
        }
        if (nombre === 'complete') {
          this.sim.tiempo = this.sim.duracion;
          this.sim.update(0);
          this.fase = 'resumen';
          this.hud.mostrarResumen(this.sim);
        }
        this.sincronizarVistas(0);
        this.cameraRig.snap(this.jugador.posicion);
        this.sincronizarVistas(0);
        this.render();
        this.publicarDiagnostico();
        return { state: nombre };
      },
      setPausedForScreenshot: (pausado: boolean) => {
        this.pausadoCaptura = pausado;
      },
      setReducedMotion: (activo: boolean) => {
        this.reducirMovimiento = activo;
        if (activo) this.chef.estabilizar();
        this.render();
      },
      hideDebugUi: (oculto: boolean) => this.debugTools.setHidden(oculto),
      teleportFrente: (id: string) => this.teleportFrente(id),
      crearCliente: (recetaId: string) => {
        const c = this.sim.crearCliente(recetaId);
        return { id: c.id, mesaId: c.mesaId };
      },
      avanzar: (segundos: number) => {
        for (let t = 0; t < segundos; t += 0.1) this.sim.update(0.1);
        for (const e of this.sim.sacarEventos()) this.alEvento(e);
      },
      pararLlegadas: () => {
        // Retrasa el siguiente cliente automático para pruebas deterministas.
        (this.sim as unknown as { siguienteCliente: number }).siguienteCliente = Number.POSITIVE_INFINITY;
      },
    };
  }

  private publicarDiagnostico(): void {
    const info = this.renderer.info;
    const p = this.jugador.posicion;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      elapsed: this.sim.tiempo,
      score: this.sim.dinero,
      targetScore: 0,
      complete: this.sim.terminada,
      player: { position: { x: p.x, y: p.y, z: p.z }, speed: this.jugador.velocidad.length() },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, this.tuning.maxDpr),
      },
      juego: {
        fase: this.fase,
        objetivo: this.objetivoId,
        enMano: this.sim.enMano ? nombreObjeto(this.sim.enMano) : null,
        dinero: this.sim.dinero,
        clientes: this.sim.clientes.map((c) => ({ id: c.id, fase: c.fase, mesa: c.mesaId, receta: c.recetaId })),
        stats: { ...this.sim.stats },
        resenas: this.sim.resenas.map((r) => r.estrellas),
        estaciones: Object.fromEntries(this.sim.estaciones.map((e) => [e.id, e.objeto ? nombreObjeto(e.objeto) : null])),
        zoom: this.cameraRig.nivelZoom,
      },
    };
  }

  private el(selector: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(selector);
    if (!e) throw new Error(`Falta el elemento: ${selector}`);
    return e;
  }
}
