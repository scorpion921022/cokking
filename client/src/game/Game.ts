import * as THREE from 'three';
import balanceJson from '../config/balance.json';
import layoutJson from '../config/layout.json';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { Player } from '../entities/Player';
import { ChefView, CustomersView, StaffView } from '../render/Characters';
import { KitchenView, type AspectoLocal } from '../render/KitchenView';
import { ajustarARejilla } from '../sim/Colocacion';
import { disposeGeometrias, disposeMateriales } from '../render/materials';
import { NOMBRE_INGREDIENTE, nombreBotellaItem, nombreObjeto, procesoDeCorte } from '../sim/items';
import { licuadoAguado, puntoAgitado } from '../sim/Bar';
import { CLAVE_GUARDADO, Partida, type ResumenDia } from '../sim/Partida';
import type { Restaurant } from '../sim/Restaurant';
import type { Balance, Estacion, EventoJuego, Layout, Objeto, Proceso } from '../sim/types';
import { AudioSystem, type Sonido } from '../systems/AudioSystem';
import { CameraRig } from '../systems/CameraRig';
import { DebugTools, type DebugTuning } from '../systems/DebugTools';
import { Hud, chipsReceta, estrellas, nombreSitio } from '../ui/Hud';
import { PanelGestion } from '../ui/PanelGestion';
import { WorldOverlay, barra, colorPaciencia, medidorAgitado } from '../ui/WorldOverlay';
import { Api, Conexion, type Avisos, type Bienvenida, type Destino, type RespuestaGestion } from '../net/Red';
import { CIUDAD } from '../sim/Ciudad';
import { PanelSocial } from '../ui/PanelSocial';
import { GuiaTutorial } from '../ui/GuiaTutorial';
import { PanelEmpleo, nombreRol } from '../ui/PanelEmpleo';
import { ModoCiudad } from './ModoCiudad';
import { aplicarJornada, aplicarPartida } from '../sim/Espejo';
import type { FaseSala, Instantanea } from '../sim/Sala';
import { Vestibulo, escapar } from '../ui/Vestibulo';

type Socio = NonNullable<Instantanea['jugadores']>[number];

/** Estado de una partida en equipo (fase 3). La partida local es un espejo del servidor. */
type Red = {
  conexion: Conexion;
  yo: string;
  /** socio (cocina en su local), cliente (viene a comer) o empleado (turno en un restaurante de bots). */
  rol: Bienvenida['rol'];
  /** Fase 4: lo que sabe el cliente jugador de su visita. */
  visita: NonNullable<Instantanea['visitantes']>[number] | null;
  pago: { sueldo: number; atendidos: number } | null;
  restaurante: Bienvenida['restaurante'];
  fase: FaseSala;
  socios: Map<string, { datos: Socio; x: number; z: number }>;
  envio: number;
  ultimoMov: string;
  usando: string | null;
  caido: boolean;
  /** Último estado de la sala: si el día cierra mientras estás en la calle, el resumen espera a que vuelvas. */
  ultimaSala: NonNullable<Instantanea['sala']> | null;
};

/** Eventos que solo interesan a quien hizo la acción (los demás no oyen tu cuchillo). */
const EVENTOS_PROPIOS = new Set(['coger', 'soltar', 'emplatar', 'cortando', 'fregando', 'invalido', 'sinStock', 'platoEquivocado']);

type Fase = 'inicio' | 'jugando' | 'resumen';

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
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
  private partida!: Partida;
  private sim!: Restaurant;
  private readonly panel: PanelGestion;
  private ultimoResumen: ReturnType<Partida['cerrarDia']> | null = null;
  /** Las pruebas no deben tocar la partida guardada del jugador. */
  private guardar = true;
  private cocina!: KitchenView;
  private jugador!: Player;
  private readonly chef = new ChefView();
  private readonly clientesVista = new CustomersView();
  private readonly personalVista = new StaffView();
  private readonly sociosVista = new StaffView();
  private readonly api = new Api();
  private readonly vestibulo: Vestibulo;
  private red: Red | null = null;
  private readonly ciudad: ModoCiudad;
  /** Fase 5: tablón de empleo, ofertas y contratar jugadores. */
  private readonly empleo: PanelEmpleo;
  private readonly social: PanelSocial;
  /** Fase 7: tutorial del primer día (en el banco de pruebas solo con el estado `tutorial`). */
  private readonly tutorial = new GuiaTutorial(
    !new URLSearchParams(window.location.search).has('pruebas'),
    () => window.matchMedia('(pointer: coarse)').matches,
  );
  private tutorialPruebas = false;
  private tutorialVisible = false;
  /** Fase 7: avisos que solo se dan una vez. */
  private readonly clientesAvisados = new Set<number>();
  private readonly visitantesVistos = new Set<string>();
  private readonly ofertasNotificadas = new Set<string>();
  private licenciasVistas: string[] | null = null;
  private fotosRecibidas = 0;
  /** Fase 7: notificaciones del navegador con la pestaña en segundo plano (opcional, GDD 14). */
  private avisarNavegador = (() => {
    try {
      return localStorage.getItem('fogones-navegador') === '1';
    } catch {
      return false;
    }
  })();
  /** Dónde se vuelve a la calle al salir de un local (si se entró desde la ciudad). */
  private regreso: { x: number; z: number } | null = null;
  private saliendo = false;
  /** Banco de pruebas sin servidor (`?pruebas`): el único modo local que queda. */
  private readonly modoLocal = new URLSearchParams(location.search).has('pruebas');
  private sol!: THREE.DirectionalLight;
  private readonly cielo = new THREE.HemisphereLight('#fff6e6', '#6c5a48', 1.6);
  private readonly luzCocina = new THREE.PointLight('#ffd9a0', 12, 12, 2);
  /** 0 de día, 1 de noche (turno de bar, fase 6): se mezcla poco a poco. */
  private noche = 0;
  private aspectoActual = '';
  /** Modo edición del local: pieza arrastrada y desde dónde. */
  private editando = false;
  private arrastre: { id: string; x0: number; z0: number; x: number; z: number; valido: boolean } | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly suelo = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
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
    this.hud = new Hud({
      empezar: () => this.empezar(true),
      continuar: () => this.empezar(false),
      siguienteDia: () => this.siguienteDia(),
      nuevaPartida: () => {
        if (this.red) return this.salirDeEquipo();
        this.borrarGuardado();
        this.nuevaPartida();
        this.montarDia(true);
      },
      abrir: () => (this.red ? this.red.conexion.enviar({ t: 'abrir' }) : this.sim.abrir()),
      gestion: () => this.alternarPanel(),
      elegir: (i) => this.input.pulsarNumero(i),
    });
    this.panel = new PanelGestion(
      () => {
        this.guardarPartida();
        this.actualizarLocal();
      },
      () => {
        this.input.bloqueado = false;
        this.canvas.focus();
      },
      (texto) => {
        this.audio.tocar('error');
        this.hud.avisar(texto, 'info');
      },
    );
    this.panel.editar = () => this.entrarEdicion();
    this.panel.exito = (texto) => {
      this.audio.tocar('monedas');
      this.hud.avisar(texto, 'logro');
    };
    this.overlay = new WorldOverlay(this.el('#overlay'));
    this.debugTools = new DebugTools(this.tuning, () => {
      this.renderer.toneMappingExposure = this.tuning.exposure;
      resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    });

    this.vestibulo = new Vestibulo(
      this.api,
      (c, b) => this.entrarEnEquipo(c, b),
      () => this.hud.mostrarInicio(true, this.cargarGuardado()?.dia ?? null),
      () => this.irACiudad(),
      (id) => this.irATrabajo(id),
    );
    this.ciudad = new ModoCiudad({
      scene: this.scene,
      camera: this.camera,
      cameraRig: this.cameraRig,
      input: this.input,
      overlay: this.overlay,
      audio: this.audio,
      api: this.api,
      chef: this.chef,
      canvas: this.canvas,
      ajustes: () => ({ velocidad: this.tuning.speed, multiplicadorCorrer: this.tuning.dashMultiplier, aceleracion: this.tuning.acceleration }),
      avisar: (t, tipo) => this.hud.avisar(t, tipo),
      entrar: (d, nombre) => this.entrarDesdeCiudad(d, nombre),
      salir: () => void this.salirDeCiudad(),
      misRestaurantes: () => void this.salirDeCiudad(),
      miLocal: () => (this.red?.rol === 'socio' || this.red?.rol === 'contratado' ? this.red.restaurante.id : null),
      miTrabajo: () => this.empleo.trabajo?.restauranteId ?? null,
      empleo: () => void this.empleo.abrir(),
    });
    this.empleo = new PanelEmpleo({
      api: this.api,
      avisar: (t, tipo, guardar) => this.hud.avisar(t, tipo, guardar),
      sonar: (x) => this.audio.tocar(x),
      bloquear: (si) => {
        if (si) this.input.soltarTodo();
        this.input.bloqueado = si;
        if (!si) this.canvas.focus();
      },
      irATrabajo: (id) => void this.irATrabajo(id).catch((e: Error) => this.hud.avisar(e.message, 'urgente')),
      refrescarPanel: () => this.panel.refrescar(),
      pestanaAbierta: () => this.panel.abierto && this.panel.pestanaActual === 'jugadores',
    });
    this.el('#ciudad-empleo').addEventListener('click', () => void this.empleo.abrir());
    this.social = new PanelSocial({
      api: this.api,
      bandeja: this.hud.bandeja,
      bloquear: (si) => {
        if (si) this.input.soltarTodo();
        this.input.bloqueado = si;
        if (!si) this.canvas.focus();
      },
      mios: () => (this.red?.rol === 'socio' ? [this.red.restaurante.id] : []),
      ajustes: () => ({ ...this.audio.ajustes, navegador: this.avisarNavegador }),
      ajustar: (c) => {
        if (c.efectos !== undefined || c.musica !== undefined) this.audio.ajustar(c);
        if (c.navegador !== undefined) {
          this.avisarNavegador = c.navegador;
          try {
            localStorage.setItem('fogones-navegador', c.navegador ? '1' : '');
          } catch {
            // Sin almacenamiento.
          }
        }
      },
    });
    this.tutorial.alTerminar = () => this.hud.avisar('🎓 ¡Tutorial completado! Tus logros están en 🏆', 'logro', true);
    // Urgentes con sonido de alarma y logros con fanfarria (GDD 14).
    this.hud.alAvisar = (tipo) => {
      if (tipo === 'urgente') this.audio.tocar('alerta');
      else if (tipo === 'logro') this.audio.tocar('logro');
    };
    this.instalarEquipo();
    this.instalarInvitaciones();
    this.instalarVisita();
    this.instalarEdicion();
    this.crearEscenaBase();
    this.nuevaPartida();
    this.montarDia(false);
    this.hud.mostrarInicio(true, this.modoLocal ? (this.cargarGuardado()?.dia ?? null) : null);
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

  /** Desde la pantalla de inicio: partida nueva o la guardada. */
  private empezar(nueva: boolean): void {
    if (this.fase !== 'inicio') return;
    if (nueva) {
      this.borrarGuardado();
      this.nuevaPartida();
    } else {
      const guardada = this.cargarGuardado();
      if (guardada) this.partida = guardada;
    }
    void this.audio.desbloquear();
    this.montarDia(true);
    this.canvas.focus();
  }

  private nuevaPartida(): void {
    this.partida = Partida.nueva(structuredClone(this.balance), this.layout, this.semilla);
  }

  /** Monta la jornada del día actual de la partida. `jugar` salta la pantalla de inicio. */
  private montarDia(jugar: boolean): void {
    if (this.partida.jornada) this.partida.jornada = null;
    this.sim = this.partida.empezarDia();
    this.construirLocal();
    const inicio = this.layout.inicioJugador;
    this.jugador.colocar(inicio.x, inicio.z, 0);
    this.chef.estabilizar();
    this.clientesVista.update([], 0);
    this.overlay.clear();
    this.hud.ocultarResumen();
    this.hud.limpiarAvisos();
    this.salirEdicion();
    this.panel.cerrar();
    this.ultimoResumen = null;
    this.fase = jugar ? 'jugando' : 'inicio';
    this.hud.mostrarInicio(!jugar);
    this.sincronizarVistas(0);
    this.cameraRig.snap(this.jugador.posicion);
    if (jugar) {
      this.audio.tocar('campana');
      this.avisosInicioDia();
    }
  }

  private aspecto(): AspectoLocal {
    return {
      ampliado: this.partida.ampliado,
      decoracion: [...this.partida.estado.decoracion],
      mobiliario: this.partida.nivelMejora('mobiliario'),
      colocacion: { ...(this.partida.estado.colocacion ?? {}) },
      barra: this.partida.tieneBarra,
    };
  }

  /** (Re)construye el local en 3D según las compras de la partida. */
  private construirLocal(): void {
    const aspecto = this.aspecto();
    if (this.cocina) {
      this.mundo.remove(this.cocina.grupo);
      this.cocina.dispose();
    }
    this.cocina = new KitchenView(this.layout, this.sim, aspecto);
    this.mundo.add(this.cocina.grupo);
    this.aspectoActual = JSON.stringify(aspecto);
    this.jugador = new Player(this.cocina.obstaculos);
    const s = this.layout.sala;
    this.cameraRig.ajustarLocal(aspecto.ampliado ? this.layout.ampliacion.minX : s.minX, aspecto.barra ? this.layout.bar.maxX : s.maxX);
  }

  /** Tras una compra en el panel: si cambia el aspecto del local, se reconstruye conservando al chef. */
  private actualizarLocal(forzar = false): void {
    if (!forzar && JSON.stringify(this.aspecto()) === this.aspectoActual) return;
    const p = this.jugador.posicion.clone();
    const o = this.jugador.orientacion;
    this.construirLocal();
    this.jugador.colocar(p.x, p.z, o);
    this.overlay.clear();
  }

  private avisosInicioDia(): void {
    const p = this.partida;
    this.hud.avisar(`Día ${p.dia}: prepara la cocina y abre cuando quieras`, 'info');
    const faltan = p.faltantes();
    if (faltan.length) {
      this.hud.avisar(`Falta ${faltan.map((t) => NOMBRE_INGREDIENTE[t].toLowerCase()).join(', ')} para el menú: ve al mercado (Tab)`, 'urgente');
    }
    if (p.dia === p.estado.alquilerPrepagadoHasta + 1) {
      this.hud.avisar(`Desde hoy se paga alquiler: ${p.local.alquiler} € al cerrar`, 'urgente');
    }
  }

  private siguienteDia(): void {
    if (this.red) {
      this.red.conexion.enviar({ t: 'siguienteDia' });
      return;
    }
    if (this.fase !== 'resumen' || this.partida.estado.quebrado) return;
    this.montarDia(true);
    this.canvas.focus();
  }

  private cerrarDia(): void {
    this.fase = 'resumen';
    this.panel.cerrar();
    const stats = { ...this.sim.stats };
    this.ultimoResumen = this.partida.cerrarDia();
    if (this.ultimoResumen.quiebra) this.borrarGuardado();
    else this.guardarPartida();
    this.hud.mostrarResumen(this.ultimoResumen, this.partida, stats);
    this.audio.tocar(this.ultimoResumen.quiebra ? 'enfado' : 'monedas');
    this.avisosDelCierre(this.ultimoResumen);
  }

  /** Fase 7 (GDD 13–14): caja en peligro y licencias que se pueden comprar ya. */
  private avisosDelCierre(r: ResumenDia): void {
    if (!r.quiebra && r.cajaFinal < 0) {
      this.hud.avisar('Caja en peligro: baja precios o reduce personal antes de que quiebre', 'urgente');
    }
    const disponibles = this.balance.licencias.filter((l) => this.partida.motivoLicencia(l.id) === null).map((l) => l.id);
    const clave = this.red ? `fogones-licencias-${this.red.restaurante.id}` : null;
    let vistas: string[] | null = null;
    try {
      vistas = clave ? (JSON.parse(localStorage.getItem(clave) ?? 'null') as string[] | null) : this.licenciasVistas;
    } catch {
      vistas = null;
    }
    // La primera vez solo se apunta lo que ya estaba disponible.
    if (vistas) {
      for (const id of disponibles) {
        if (vistas.includes(id)) continue;
        const l = this.balance.licencias.find((x) => x.id === id)!;
        this.hud.avisar(`📜 Nueva licencia disponible: ${l.nombre}`, 'logro', true);
      }
    }
    const nuevas = [...new Set([...(vistas ?? []), ...disponibles])];
    this.licenciasVistas = nuevas;
    if (clave) {
      try {
        localStorage.setItem(clave, JSON.stringify(nuevas));
      } catch {
        // Sin almacenamiento: se avisará otra vez.
      }
    }
  }

  /** Fase 7: con la pestaña oculta, lo importante sale como notificación del sistema. */
  private notificarNavegador(a: Avisos): void {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const textos = [
      ...a.noticias.map((n) => n.texto),
      ...a.invitaciones.map((i) => `${i.de} te invita a ser socio de ${i.restaurante}`),
      ...a.ofertas.filter((o) => !this.ofertasNotificadas.has(o.id)).map((o) => `${o.restaurante} te ofrece trabajo (${o.salario} €/día)`),
    ];
    for (const o of a.ofertas) this.ofertasNotificadas.add(o.id);
    if (!textos.length) return;
    try {
      new Notification('Fogones Online', { body: textos.slice(0, 3).join('\n'), tag: 'fogones' });
    } catch {
      // Algunos navegadores solo las permiten desde un service worker.
    }
  }

  /** Fase 7: el tutorial sale en tu restaurante los primeros días hasta terminarlo. */
  private guiarTutorial(): void {
    const enCocina = this.fase === 'jugando' && !this.editando && !this.ciudad.activo;
    const mio = this.tutorialPruebas || (this.red?.rol === 'socio' && this.partida.dia <= 3);
    const ver = enCocina && mio && !this.tutorial.terminado;
    if (ver && this.jugador.velocidad.length() > 0.5) this.tutorial.evento('mover');
    // El HUD de arriba puede cambiar de alto (barra del equipo, giro del móvil): se recoloca.
    if (ver) this.tutorial.colocar();
    if (ver === this.tutorialVisible) return;
    this.tutorialVisible = ver;
    this.tutorial.mostrar(ver);
  }

  /** GDD 14 (urgente): cliente a punto de irse, una vez por cliente. */
  private vigilarClientes(): void {
    if (this.fase !== 'jugando' || this.red?.rol === 'cliente') return;
    for (const c of this.sim.clientes) {
      const espera = c.fase === 'cola' || c.fase === 'pidiendo' || c.fase === 'esperandoComida' || c.fase === 'esperandoCuenta';
      if (!espera || c.enfadado || c.pacienciaMax <= 0 || this.clientesAvisados.has(c.id)) continue;
      if (c.paciencia / c.pacienciaMax > 0.2) continue;
      this.clientesAvisados.add(c.id);
      const sitio = nombreSitio(this.sim, c.mesaId) || 'Un cliente de la cola';
      this.hud.avisar(`¡${sitio} se va a ir! Atiéndelo ya`, 'urgente', false);
    }
  }

  private alternarPanel(): void {
    if (this.fase !== 'jugando') return;
    if (this.red && this.red.rol !== 'socio') {
      if (this.red.rol === 'empleado') this.hud.avisar('Eres empleado: la gestión es cosa de la casa', 'info');
      if (this.red.rol === 'contratado') this.hud.avisar('Eres empleado: la caja, las compras y los precios son cosa de los socios', 'info');
      return;
    }
    if (this.panel.abierto) {
      this.panel.cerrar();
      return;
    }
    this.input.soltarTodo();
    this.input.bloqueado = true;
    this.panel.abrir(this.partida);
    this.tutorial.evento('gestion');
  }

  // ---------------------------------------------------------------------------
  // Guardado (localStorage; se guarda al cerrar el día y al comprar o cambiar el menú)

  private guardarPartida(): void {
    if (this.red || !this.guardar || this.partida.estado.quebrado) return;
    // A mitad de servicio no se guarda: al recargar se repetiría el día con lo ganado.
    if (this.partida.jornada && this.partida.jornada.fase !== 'preparacion' && !this.partida.jornada.terminada) return;
    try {
      localStorage.setItem(CLAVE_GUARDADO, this.partida.serializar());
    } catch {
      // Sin almacenamiento (modo privado): se juega igual, sin guardar.
    }
  }

  private cargarGuardado(): Partida | null {
    if (!this.guardar) return null;
    try {
      const p = Partida.cargar(structuredClone(this.balance), this.layout, localStorage.getItem(CLAVE_GUARDADO));
      return p && !p.estado.quebrado ? p : null;
    } catch {
      return null;
    }
  }

  private borrarGuardado(): void {
    if (!this.guardar) return;
    try {
      localStorage.removeItem(CLAVE_GUARDADO);
    } catch {
      // Nada que borrar.
    }
  }

  private crearEscenaBase(): void {
    this.scene.background = new THREE.Color('#9cc7d9');
    this.scene.fog = new THREE.Fog('#9cc7d9', 30, 60);

    this.scene.add(this.cielo);
    const sol = new THREE.DirectionalLight('#fff0d6', 2.4);
    this.sol = sol;
    this.scene.add(sol.target);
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
    this.luzCocina.position.set(0, 3.2, -2.5);
    this.scene.add(this.luzCocina);

    this.scene.add(this.mundo);
    this.mundo.add(this.chef.raiz);
    this.mundo.add(this.clientesVista.grupo);
    this.mundo.add(this.personalVista.grupo);
    this.mundo.add(this.sociosVista.grupo);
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

    if (this.ciudad.activo) {
      this.mundo.visible = false;
      this.ciudad.update(dt, this.tiempoVisual, this.reducirMovimiento);
      this.ciudad.estadoLocal(this.textoLocal());
      this.cameraRig.update(dt, this.ciudad.posicion, this.reducirMovimiento);
      this.seguirSol(this.ciudad.posicion);
      this.publicarDiagnostico();
      return;
    }
    this.mundo.visible = true;

    if (this.editando) {
      if (this.input.consumirPanel() || this.input.consumirEscape()) this.salirEdicion();
    } else {
      if (this.input.consumirPanel()) this.alternarPanel();
      if (this.input.consumirEscape()) this.panel.cerrar();
    }

    if (this.fase === 'jugando') {
      if (this.red?.rol === 'cliente') this.pasoVisita();
      else if (this.red) this.pasoRed(dt);
      else this.paso(dt);
    } else {
      this.input.consumirInteractuar();
      this.input.leerMovimiento(this.mov);
    }

    this.sincronizarVistas(dt);
    const foco = this.red?.rol === 'cliente' && this.red.visita ? this.clientesVista.posicionCabeza(this.red.visita.clienteId, this.tmp)?.setY(0) : null;
    this.cameraRig.update(dt, foco ?? this.jugador.posicion, this.reducirMovimiento);
    this.seguirSol(null);
    this.ajustarNoche(dt);
    // Fase 7: música según dónde se esté.
    this.audio.ponerAmbiente(this.ciudad.activo ? 'ciudad' : this.fase !== 'jugando' ? 'ciudad' : this.sim.fase === 'noche' ? 'noche' : 'dia');
    this.publicarDiagnostico();
  }

  /** Fase 6: de noche (turno de bar) el cielo oscurece y el sol se vuelve luz de luna. */
  private ajustarNoche(dt: number): void {
    const r = this.sim;
    const objetivo = !this.ciudad.activo && (r.fase === 'noche' || (r.turnoNoche && r.fase !== 'cerrado')) ? 1 : 0;
    this.noche += (objetivo - this.noche) * Math.min(1, dt * 1.5);
    if (Math.abs(objetivo - this.noche) < 0.002) this.noche = objetivo;
    if (this.noche === this.nocheAplicada) return;
    this.nocheAplicada = this.noche;
    const n = this.noche;
    const fondo = (this.scene.background as THREE.Color).set('#9cc7d9').lerp(Game.COLOR_NOCHE, n);
    (this.scene.fog as THREE.Fog | null)?.color.copy(fondo);
    this.cielo.intensity = 1.6 - n * 1.25;
    this.cielo.color.set('#fff6e6').lerp(Game.COLOR_LUNA, n * 0.6);
    this.sol.intensity = 2.4 - n * 2.15;
    this.sol.color.set('#fff0d6').lerp(Game.COLOR_LUNA, n);
    this.luzCocina.intensity = 12 - n * 5;
  }

  /** Último valor de `noche` aplicado a las luces (para no recalcularlas en cada fotograma). */
  private nocheAplicada = -1;

  private static readonly COLOR_NOCHE = new THREE.Color('#151a33');
  private static readonly COLOR_LUNA = new THREE.Color('#8aa4ff');

  /** En la ciudad el sol (y su sombra) acompaña al personaje; en el local vuelve a su sitio. */
  private seguirSol(foco: THREE.Vector3 | null): void {
    const x = foco?.x ?? 0;
    const z = foco?.z ?? 0;
    // En la calle la sombra y la niebla llegan más lejos (la cámara va más alejada).
    const niebla = this.scene.fog as THREE.Fog | null;
    if (niebla) {
      niebla.near = this.ciudad.activo ? 70 : 30;
      niebla.far = this.ciudad.activo ? 150 : 60;
    }
    const c = this.sol.shadow.camera;
    const ancho = this.ciudad.activo ? 26 : this.partida?.tieneBarra || this.partida?.ampliado ? 15 : 11;
    if (c.right !== ancho) {
      c.left = -ancho;
      c.right = ancho;
      c.top = ancho * 0.82;
      c.bottom = -ancho * 0.82;
      c.far = this.ciudad.activo ? 60 : 40;
      c.updateProjectionMatrix();
    }
    this.sol.position.set(x - 6 * (this.ciudad.activo ? 2 : 1), 14 * (this.ciudad.activo ? 2 : 1), z + 8 * (this.ciudad.activo ? 2 : 1));
    this.sol.target.position.set(x, 0, z);
  }

  // ---------------------------------------------------------------------------
  // La ciudad (fase 4)

  private async irACiudad(regreso?: { x: number; z: number } | { cerca: string }): Promise<void> {
    void this.empleo.refrescar();
    await this.ciudad.entrar(regreso);
    this.fase = 'inicio';
    this.hud.mostrarInicio(false);
    this.hud.ocultarResumen();
    this.panel.cerrar();
    this.salirEdicion();
    this.overlay.clear();
    this.canvas.focus();
  }

  /** Deja la calle; con `alInicio` vuelve a la pantalla de inicio. */
  private async salirDeCiudad(alInicio = true): Promise<void> {
    await this.ciudad.dejar();
    this.mundo.add(this.chef.raiz);
    if (alInicio) {
      // Salir de la ciudad del todo: también del restaurante que seguía abierto.
      this.soltarRed();
      this.portada();
    }
  }

  /** Desde la ficha de un edificio: a tu local, a comer a otro o a un turno de trabajo. */
  private async entrarDesdeCiudad(destino: Destino, _nombre: string): Promise<void> {
    const red = this.red;
    if (red) {
      // Tu local sigue abierto: se vuelve a entrar sin reconectar.
      if ((destino.tipo === 'socio' || destino.tipo === 'contratado') && red.rol === destino.tipo && red.restaurante.id === destino.restauranteId) return this.volverAlLocal();
      // A otro sitio: dejas tu local (si no queda ningún socio, cierra).
      this.soltarRed();
    }
    const conexion = new Conexion(this.api);
    const b = await conexion.conectar(destino);
    const regreso = this.ciudad.regresoDe(destino);
    await this.salirDeCiudad(false);
    this.entrarEnEquipo(conexion, b);
    if (destino.tipo === 'socio' || destino.tipo === 'contratado') {
      // Entras por la puerta de la calle.
      conexion.enviar({ t: 'calle', fuera: false });
      const p = this.layout.puerta;
      this.jugador.colocar(p.x, this.layout.sala.maxZ - 0.6, 0);
      this.cameraRig.snap(this.jugador.posicion);
    } else this.regreso = regreso;
  }

  /** El cliente jugador no se mueve: mira su mesa y espera (o reseña). */
  private pasoVisita(): void {
    this.input.consumirInteractuar();
    this.input.consumirNumero();
    this.input.leerMovimiento(this.mov);
    this.objetivoId = null;
    this.actualizarVisita();
  }

  private actualizarVisita(): void {
    const red = this.red;
    if (!red || red.rol !== 'cliente') return;
    const v = red.visita;
    const c = v ? this.sim.cliente(v.clienteId) : undefined;
    const textos: Record<string, string> = {
      cola: 'Esperando mesa',
      yendoAMesa: 'Vas a tu mesa',
      pidiendo: 'Esperando a que te tomen nota',
      esperandoComida: 'Esperando la comida',
      comiendo: 'Comiendo 😋',
      esperandoCuenta: 'Esperando la cuenta',
      saliendo: 'Saliendo',
    };
    const estado = v?.terminado ? (v.pagado ? `Has pagado ${v.pagado} €` : 'Te has ido sin comer') : c ? textos[c.fase] ?? '' : 'Entrando…';
    const el = this.el('#visita-estado');
    if (el.textContent !== estado) el.textContent = estado;
    const pedido = v ? v.pedido.map((r) => this.sim.receta(r).nombre).join(' + ') : '';
    const ep = this.el('#visita-pedido');
    if (ep.textContent !== pedido) ep.textContent = pedido;
    const frac = c && !v?.terminado && c.pacienciaMax > 0 ? c.paciencia / c.pacienciaMax : 0;
    const barra = this.el('#visita-paciencia');
    barra.style.width = `${(frac * 100).toFixed(0)}%`;
    barra.style.background = colorPaciencia(frac);
    // Al terminar: reseñar (o volver a la calle si ya está hecha).
    const pantalla = this.el('#pantalla-resena');
    if (v?.terminado && pantalla.hidden && pantalla.dataset.cliente !== String(v.clienteId)) this.mostrarResena(v);
  }

  private mostrarResena(v: NonNullable<Red['visita']>): void {
    const pantalla = this.el('#pantalla-resena');
    pantalla.dataset.cliente = String(v.clienteId);
    const p = v.pendiente;
    const cuerpo = this.el('#resena-cuerpo');
    if (!p) {
      this.el('#resena-titulo').textContent = '¡Gracias por la visita!';
      cuerpo.innerHTML = `<p class="equipo-nota">${v.pagado ? `Has pagado ${v.pagado} € y vas <b>inspirado</b>: cocinarás más rápido un rato.` : 'Te has ido sin comer.'}</p>
        <button type="button" class="boton-principal" data-resena="salir">Volver a la calle</button>`;
    } else {
      this.el('#resena-titulo').textContent = '¿Qué tal la comida?';
      const botones = [1, 2, 3, 4, 5]
        .map((n) => `<button type="button" class="estrella-boton" data-resena="${n}" ${n < p.minimo ? 'disabled' : ''} aria-label="${n} estrellas">${'★'.repeat(n)}</button>`)
        .join('');
      cuerpo.innerHTML = `
        <div class="botones-estrellas">${botones}</div>
        ${p.evidencias.length ? `<p class="equipo-nota">Puedes valorar mal: <b>${p.evidencias.map(escapar).join(' · ')}</b>. Quedará junto a tu reseña.</p>` : `<p class="equipo-nota">Te atendieron bien: puedes dejar de ${p.minimo} a 5 estrellas (así nadie se venga con reseñas falsas).</p>`}
        ${p.aviso ? `<p class="equipo-nota aviso-resena">⚠️ ${escapar(p.aviso)}</p>` : ''}`;
    }
    pantalla.hidden = false;
  }

  private instalarVisita(): void {
    this.el('#visita-salir').addEventListener('click', () => this.salirDeEquipo());
    this.el('#pantalla-resena').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-resena]');
      if (!b || b.disabled || !this.red) return;
      if (b.dataset.resena === 'salir') {
        this.salirDeEquipo();
        return;
      }
      this.red.conexion.enviar({ t: 'resenar', estrellas: Number(b.dataset.resena) });
      this.audio.tocar('emplatar');
      this.hud.avisar('Reseña publicada', 'logro');
      if (this.red.visita) {
        this.red.visita.pendiente = null;
        this.mostrarResena(this.red.visita);
      }
    });
  }

  /** Fin de un turno de trabajo: el sueldo y otra vez o a la calle. */
  private mostrarTurno(pago: { sueldo: number; atendidos: number }): void {
    const t = CIUDAD.trabajos.find((x) => x.id === this.red?.restaurante.id);
    this.el('#resumen-sobretitulo').textContent = `Turno en ${t?.nombre ?? 'el restaurante'}`;
    this.el('#resumen-titulo').textContent = `Has ganado ${pago.sueldo} €`;
    this.el('#resumen-cuerpo').innerHTML = `
      <div class="resumen-grid">
        <div><span>Clientes atendidos</span><strong>${pago.atendidos}</strong></div>
        <div><span>Sueldo</span><strong>${t ? `${t.salarioBase} € + ${pago.atendidos} × ${t.porCliente} €` : `${pago.sueldo} €`}</strong></div>
      </div>
      <p class="equipo-nota">Ya está en tu cartera. Puedes hacer otro turno o volver a la calle.</p>`;
    const siguiente = this.el('#boton-siguiente');
    siguiente.hidden = false;
    siguiente.textContent = 'Otro turno';
    const volver = this.el('#boton-nueva');
    volver.hidden = false;
    volver.textContent = 'Volver a la calle';
    this.el('#pantalla-resumen').hidden = false;
  }

  /** Un paso de juego: entrada → simulación → eventos. */
  private paso(dt: number): void {
    // En la preparación, gestionar no gasta tiempo; durante el servicio, sí.
    const pausado = (this.panel.abierto || this.editando) && this.sim.fase === 'preparacion';
    if (pausado) return;
    this.input.leerMovimiento(this.mov);
    this.jugador.circulos = this.sim.plantilla.bots;
    this.jugador.update(dt, this.mov, this.cameraRig.angulo, this.input.corriendo(), {
      velocidad: this.tuning.speed,
      multiplicadorCorrer: this.tuning.dashMultiplier,
      aceleracion: this.tuning.acceleration,
    });

    this.objetivoId = this.buscarObjetivo();
    if (this.input.consumirInteractuar() && this.objetivoId) {
      this.sim.interactuar(this.objetivoId);
    }
    const numero = this.input.consumirNumero();
    const tipoObjetivo = this.objetivoId ? this.sim.estacion(this.objetivoId)?.tipo : undefined;
    if (numero !== null && this.objetivoId && (tipoObjetivo === 'dispensador' || tipoObjetivo === 'bebidas' || tipoObjetivo === 'botellero')) {
      this.sim.tomarDe(this.objetivoId, numero);
    }
    this.trabajando = this.input.usando() && this.objetivoId !== null && this.sim.usar(this.objetivoId, dt);

    this.sim.jugadores = [{ x: this.jugador.posicion.x, z: this.jugador.posicion.z }];
    this.sim.update(dt);
    for (const e of this.sim.sacarEventos()) this.alEvento(e);

    if (this.sim.terminada && this.fase === 'jugando') this.cerrarDia();
  }

  // ---------------------------------------------------------------------------
  // En equipo (fase 3): el servidor manda; aquí se predice el movimiento propio y
  // se envían intenciones. Todo lo demás llega en las instantáneas.

  private instalarEquipo(): void {
    const boton = this.el('#boton-equipo');
    boton.addEventListener('click', () => {
      if (this.fase !== 'inicio') return;
      this.hud.mostrarInicio(false);
      void this.audio.desbloquear();
      void this.vestibulo.abrir();
    });
    this.el('#boton-invitar').addEventListener('click', () => void this.invitar());
    this.el('#boton-salir-equipo').addEventListener('click', () => this.salirDeEquipo());
    this.el('#boton-calle').addEventListener('click', () => this.salirALaCalle());
    // El juego es en línea: sin servidor de Fogones no se puede jugar (salvo `?pruebas`).
    document.body.classList.toggle('modo-local', this.modoLocal);
    void this.buscarServidor(boton);
  }

  /**
   * Busca el servidor de Fogones y no se rinde: en Render (plan gratuito) el servicio
   * puede tardar casi un minuto en despertar, y en la LAN el servidor puede arrancar
   * después de abrir la página. Mientras no conteste se muestra el cartel y se reintenta.
   */
  private async buscarServidor(boton: HTMLElement): Promise<void> {
    if (this.modoLocal) return;
    for (let intento = 0; ; intento += 1) {
      const hay = await this.api.disponible();
      boton.hidden = !hay;
      this.el('#sin-servidor').hidden = hay;
      if (hay) {
        if (this.vestibulo.hayInvitacion && this.fase === 'inicio') {
          this.hud.mostrarInicio(false);
          void this.vestibulo.abrir();
        }
        return;
      }
      // Sitio estático sin servidor (no hay a quién preguntar): el cartel lo explica.
      if (this.api.sinServidor) return;
      await new Promise((ok) => setTimeout(ok, Math.min(10_000, 3_000 + intento * 1_000)));
    }
  }

  private entrarEnEquipo(conexion: Conexion, b: Bienvenida): void {
    const s = b.instantanea;
    this.fotosRecibidas = 0;
    this.red = {
      conexion,
      yo: b.yo,
      rol: b.rol ?? 'socio',
      visita: null,
      pago: null,
      restaurante: b.restaurante,
      fase: 'jugando',
      socios: new Map(),
      envio: 0,
      ultimoMov: '',
      usando: null,
      caido: false,
      ultimaSala: null,
    };
    this.partida = Partida.nueva(structuredClone(this.balance), this.layout, s.partida?.semilla ?? 1);
    if (s.partida) aplicarPartida(this.partida, s.partida);
    this.montarDia(true);
    this.aplicarInstantanea(s, true);
    const yo = s.jugadores?.find((j) => j.id === b.yo);
    if (yo) this.jugador.colocar(yo.x, yo.z, yo.rumbo);
    this.cameraRig.snap(this.jugador.posicion);
    this.panel.remoto = (accion, valor) => this.red?.conexion.enviar({ t: 'gestion', accion, valor });
    conexion.alInstantanea = (x) => this.aplicarInstantanea(x);
    conexion.alEventos = (eventos) => {
      if (this.ciudad.activo) return;
      const rol = this.red?.rol;
      for (const e of eventos) {
        if (e.de && e.de !== this.red?.yo && EVENTOS_PROPIOS.has(e.tipo)) continue;
        // Quien viene a comer no oye la gestión del local: solo lo suyo.
        if (rol === 'cliente') {
          if (e.tipo === 'cobrado' && e.clienteId === this.red?.visita?.clienteId) this.audio.tocar('monedas');
          continue;
        }
        this.alEvento(e);
      }
    };
    conexion.alGestion = (r) => this.alGestionRemota(r);
    conexion.alCaida = () => this.marcarCaida(true);
    conexion.alVuelta = () => this.marcarCaida(false);
    conexion.alBienvenida = (nueva) => {
      if (!this.red) return;
      this.red.yo = nueva.yo;
      this.red.restaurante = nueva.restaurante;
      this.marcarCaida(false);
      this.aplicarInstantanea(nueva.instantanea, true);
    };
    conexion.alSalir = (motivo) => this.salirDeEquipo(motivo);
    const rol = this.red.rol;
    document.body.classList.toggle('de-cliente', rol === 'cliente');
    document.body.classList.toggle('de-empleado', rol === 'empleado' || rol === 'contratado');
    this.chef.raiz.visible = rol !== 'cliente';
    this.el('#boton-invitar').hidden = rol !== 'socio';
    this.el('#boton-calle').hidden = rol !== 'socio' && rol !== 'contratado';
    // Fase 5: los socios contratan a otros jugadores desde la pestaña Jugadores.
    const restauranteId = b.restaurante.id;
    this.panel.empleo =
      rol === 'socio'
        ? { dibujar: () => this.empleo.dibujarRestaurante(restauranteId), accion: (a, v) => this.empleo.accionRestaurante(a, v) }
        : undefined;
    this.el('#visita').hidden = rol !== 'cliente';
    this.el('#visita-lugar').textContent = `De visita en ${b.restaurante.nombre}`;
    this.el('#pantalla-resena').hidden = true;
    delete this.el('#pantalla-resena').dataset.cliente;
    this.el('#placa-equipo').hidden = false;
    this.actualizarPlaca();
    if (rol === 'socio') this.hud.avisar(`Estás en ${b.restaurante.nombre}. Código para invitar: ${b.restaurante.codigo}`, 'logro');
    else if (rol === 'empleado') this.hud.avisar(`Turno en ${b.restaurante.nombre}: cocina lo que pidan, el camarero sirve`, 'logro');
    else if (rol === 'contratado') {
      this.hud.avisar(`A trabajar en ${b.restaurante.nombre}: el sueldo se cobra al cerrar el día`, 'logro');
      void this.empleo.refrescar().then(() => this.actualizarPlaca());
    }
    else this.hud.avisar(`Bienvenido a ${b.restaurante.nombre}: enseguida te atienden`, 'logro');
    if (rol !== 'cliente' && b.perfil && b.perfil.inspiradoHasta > Date.now()) this.hud.avisar('✨ Vienes inspirado: cortas y friegas más rápido', 'logro');
    this.canvas.focus();
  }

  private salirDeEquipo(motivo?: string): void {
    const red = this.red;
    if (!red) return;
    // Si te echan (o se cae) estando en la calle, sigues paseando.
    if (this.ciudad.activo) {
      this.soltarRed();
      if (motivo) this.hud.avisar(motivo, 'urgente');
      return;
    }
    this.red = null;
    this.panel.remoto = undefined;
    this.panel.empleo = undefined;
    // Un empleado que deja de serlo sale a la calle, delante de la puerta.
    if (red.rol === 'contratado' && !this.regreso) this.regreso = this.ciudad.regresoDe({ tipo: 'contratado', restauranteId: red.restaurante.id });
    this.el('#placa-equipo').hidden = true;
    this.el('#aviso-red').hidden = true;
    this.sociosVista.update([], 0, 0, 0);
    void red.conexion.salir();
    document.body.classList.remove('de-cliente', 'de-empleado');
    this.chef.raiz.visible = true;
    this.el('#visita').hidden = true;
    this.el('#pantalla-resena').hidden = true;
    this.el('#boton-invitar').hidden = false;
    this.nuevaPartida();
    this.montarDia(false);
    if (motivo) this.hud.avisar(motivo, 'urgente');
    // Si se entró desde la calle, se vuelve a la puerta de ese edificio.
    const regreso = this.regreso;
    this.regreso = null;
    if (regreso) {
      this.hud.mostrarInicio(false);
      void this.irACiudad(regreso).catch((e: Error) => {
        this.portada();
        this.hud.avisar(e.message, 'urgente');
      });
    } else this.portada();
  }

  /** Deja la sala del restaurante sin cambiar de pantalla (estando en la calle). */
  private soltarRed(): void {
    const red = this.red;
    if (!red) return;
    this.red = null;
    this.regreso = null;
    this.panel.remoto = undefined;
    this.panel.empleo = undefined;
    this.el('#placa-equipo').hidden = true;
    this.sociosVista.update([], 0, 0, 0);
    void red.conexion.salir();
    document.body.classList.remove('de-cliente', 'de-empleado');
    this.chef.raiz.visible = true;
    this.el('#visita').hidden = true;
    this.el('#pantalla-resena').hidden = true;
    this.nuevaPartida();
    this.montarDia(false);
  }

  /**
   * Pantalla de partida: el juego es siempre en línea, así que se va a tus
   * restaurantes. Solo el banco de pruebas (`?pruebas`) conserva el modo local.
   */
  private portada(): void {
    if (this.modoLocal) {
      this.hud.mostrarInicio(true, this.cargarGuardado()?.dia ?? null);
      return;
    }
    this.fase = 'inicio';
    this.hud.mostrarInicio(false);
    void this.vestibulo.abrir();
  }

  private marcarCaida(caido: boolean): void {
    if (!this.red) return;
    this.red.caido = caido;
    this.el('#aviso-red').hidden = !caido;
  }

  // ---------------------------------------------------------------------------
  // Invitar socios desde el juego: a quien esté conectado o con código/enlace.

  private enlaceInvitacion(codigo: string): string {
    const params = new URLSearchParams({ codigo });
    const servidor = new URLSearchParams(location.search).get('servidor');
    if (servidor) params.set('servidor', servidor);
    return `${location.origin}${location.pathname}?${params}`;
  }

  private async invitar(): Promise<void> {
    const red = this.red;
    if (!red || red.rol !== 'socio') return;
    const pantalla = this.el('#pantalla-invitar');
    const cuerpo = this.el('#invitar-cuerpo');
    const r = red.restaurante;
    this.input.soltarTodo();
    this.input.bloqueado = true;
    pantalla.hidden = false;
    this.el('#invitar-error').hidden = true;
    this.el('#invitar-titulo').textContent = r.nombre;
    const socios = [...red.socios.values()].map((x) => x.datos.nombre);
    const cabecera = `
      <p class="equipo-nota">Hasta 4 socios: comparten caja, local y progreso. ${socios.length ? `Ahora: ${socios.map(escapar).join(', ')} y tú.` : 'Ahora mismo cocinas solo.'}</p>
      <div class="codigo-invitar"><span>Código</span><b>${r.codigo}</b><button type="button" data-invitar-copiar="1">Copiar enlace</button></div>
      <h3>Jugadores conectados ahora</h3>`;
    cuerpo.innerHTML = `${cabecera}<p class="equipo-nota">Buscando…</p>`;
    let lista: string[] = [];
    try {
      lista = (await this.api.conectados()).conectados;
    } catch (e) {
      this.errorInvitar((e as Error).message);
    }
    const yaSocios = new Set(socios.map((n) => n.toLowerCase()));
    const filas = lista
      .filter((n) => !yaSocios.has(n.toLowerCase()))
      .map((n) => `<li><div class="plato-info"><strong>${escapar(n)}</strong><span class="detalle">en línea</span></div><button type="button" data-invitar-a="${escapar(n)}">Invitar</button></li>`)
      .join('');
    if (pantalla.hidden) return;
    cuerpo.innerHTML = `${cabecera}<ul class="lista-menu lista-gestion">${filas || '<li class="vacio">No hay nadie más conectado. Pásales el código o el enlace.</li>'}</ul>`;
  }

  private errorInvitar(texto: string): void {
    const e = this.el('#invitar-error');
    e.textContent = texto;
    e.hidden = texto === '';
  }

  private cerrarInvitar(): void {
    const pantalla = this.el('#pantalla-invitar');
    if (pantalla.hidden) return;
    pantalla.hidden = true;
    this.input.bloqueado = false;
    this.canvas.focus();
  }

  private instalarInvitaciones(): void {
    this.el('#invitar-cerrar').addEventListener('click', () => this.cerrarInvitar());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.cerrarInvitar();
    });
    this.el('#pantalla-invitar').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      const red = this.red;
      if (!b || b.disabled || !red) return;
      if (b.dataset.invitarCopiar) {
        const enlace = this.enlaceInvitacion(red.restaurante.codigo);
        void navigator.clipboard?.writeText(enlace).then(
          () => (b.textContent = 'Copiado ✓'),
          () => this.errorInvitar(`Comparte este enlace: ${enlace}`),
        );
      } else if (b.dataset.invitarA) {
        b.disabled = true;
        this.errorInvitar('');
        this.api.invitar(red.restaurante.id, b.dataset.invitarA).then(
          (r) => {
            b.textContent = 'Invitado ✓';
            this.hud.avisar(`Invitación enviada a ${r.a}`, 'logro');
          },
          (err: Error) => {
            b.disabled = false;
            this.errorInvitar(err.message);
          },
        );
      }
    });
    // Avisos: invitaciones que te llegan estés donde estés (también dice al servidor que sigues aquí).
    const vistas = new Set<string>();
    const caja = this.el('#invitaciones');
    const preguntar = async () => {
      // En segundo plano solo se sigue preguntando si se quieren notificaciones del navegador.
      if (this.modoLocal || !this.api.sesion || (document.hidden && !this.avisarNavegador)) return;
      try {
        const avisos = await this.api.avisos();
        if (document.hidden) this.notificarNavegador(avisos);
        this.empleo.alAvisos(avisos);
        for (const inv of avisos.invitaciones) {
          if (vistas.has(inv.id)) continue;
          vistas.add(inv.id);
          const div = document.createElement('div');
          div.className = 'invitacion';
          div.dataset.id = inv.id;
          div.innerHTML = `<p><b>${escapar(inv.de)}</b> te invita a ser socio de <b>${escapar(inv.restaurante)}</b></p>
            <div class="fila-botones"><button type="button" class="boton-principal" data-aceptar="1">Aceptar</button><button type="button" class="boton-principal boton-secundario" data-rechazar="1">Ahora no</button></div>`;
          caja.append(div);
          this.audio.tocar('campana');
        }
      } catch {
        // Sin red: se vuelve a intentar en el siguiente aviso.
      }
    };
    window.setInterval(() => void preguntar(), 4000);
    void preguntar();
    caja.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      const div = b?.closest<HTMLElement>('.invitacion');
      // Las tarjetas de empleo (ofertas, valoraciones) las atiende PanelEmpleo.
      if (!b || !div || b.disabled || !div.dataset.id) return;
      const aceptar = Boolean(b.dataset.aceptar);
      for (const x of div.querySelectorAll('button')) x.disabled = true;
      this.api.responder(div.dataset.id!, aceptar).then(
        (r) => {
          div.remove();
          if (aceptar && r.id) {
            this.hud.avisar(`Ahora eres socio de ${r.nombre}`, 'logro');
            void this.irARestaurante(r.id).catch((err: Error) => this.hud.avisar(err.message, 'urgente'));
          }
        },
        (err: Error) => {
          div.remove();
          this.hud.avisar(err.message, 'urgente');
        },
      );
    });
  }

  /** Ir a cocinar a un restaurante tuyo desde donde estés (calle, otro local, vestíbulo). */
  private async irARestaurante(id: string): Promise<void> {
    if (this.ciudad.activo) return this.entrarDesdeCiudad({ tipo: 'socio', restauranteId: id }, '');
    if (this.red?.restaurante.id === id) return;
    if (this.red) this.soltarRed();
    const conexion = new Conexion(this.api);
    const b = await conexion.conectar({ tipo: 'socio', restauranteId: id });
    this.vestibulo.cerrar();
    this.hud.mostrarInicio(false);
    this.entrarEnEquipo(conexion, b);
  }

  /** Fase 5: a trabajar al restaurante que te contrató (en la calle: a su puerta). */
  private async irATrabajo(id: string): Promise<void> {
    if (this.ciudad.activo) {
      if (this.red?.rol === 'contratado' && this.red.restaurante.id === id) return this.volverAlLocal();
      this.ciudad.teleport(id);
      this.hud.avisar('Pulsa E (o Entrar) en la puerta para empezar a trabajar', 'info');
      return;
    }
    if (this.red?.restaurante.id === id) return;
    if (this.red) this.soltarRed();
    const conexion = new Conexion(this.api);
    const b = await conexion.conectar({ tipo: 'contratado', restauranteId: id });
    this.vestibulo.cerrar();
    this.hud.mostrarInicio(false);
    this.entrarEnEquipo(conexion, b);
  }

  private actualizarPlaca(): void {
    const red = this.red;
    if (!red) return;
    const conectados = [...red.socios.values()].filter((s) => s.datos.conectado);
    const dentro = conectados.filter((s) => !s.datos.fuera).length + 1;
    const fuera = conectados.length + 1 - dentro;
    const nombre = `<b>${escapar(red.restaurante.nombre)}</b>`;
    this.el('#equipo-info').innerHTML =
      red.rol === 'cliente'
        ? `De visita en ${nombre}`
        : red.rol === 'empleado'
          ? `Turno en ${nombre}`
          : red.rol === 'contratado'
            ? `Trabajas en ${nombre}${this.empleo.trabajo ? ` · ${nombreRol(this.empleo.trabajo.rol).toLowerCase()} · ${this.empleo.trabajo.salario} €/día` : ''}${fuera ? ' · en la calle' : ''}`
            : `${nombre} · código <b>${red.restaurante.codigo}</b> · ${dentro} de 4 dentro${fuera ? ` · ${fuera} en la calle` : ''}`;
  }

  private alGestionRemota(r: RespuestaGestion): void {
    if (!r.ok) {
      this.audio.tocar('error');
      this.hud.avisar(r.motivo ?? 'No se pudo', 'info');
      // Una pieza movida que el servidor no acepta vuelve a su sitio.
      if (r.accion === 'mover') this.actualizarLocal(true);
      if (this.editando) this.textoEdicion(r.motivo ?? 'No se pudo', true);
      return;
    }
    if (r.mensaje) {
      this.audio.tocar('monedas');
      this.hud.avisar(r.mensaje, 'logro');
    }
  }

  /** Vuelca una instantánea del servidor en la partida y la jornada espejo. */
  private aplicarInstantanea(s: Instantanea, completa = false): void {
    const red = this.red;
    if (!red) return;
    if (s.partida) {
      const otroDia = aplicarPartida(this.partida, s.partida);
      if (otroDia) {
        this.partida.jornada = null;
        this.sim = this.partida.empezarDia();
        this.actualizarLocal(true);
      } else this.actualizarLocal();
      this.panel.refrescar();
    }
    aplicarJornada(this.sim, s, red.yo);
    if (s.jugadores) {
      const vistos = new Set<string>();
      for (const j of s.jugadores) {
        if (j.id === red.yo) {
          this.trabajando = j.trabajando;
          continue;
        }
        vistos.add(j.cuenta);
        const previo = red.socios.get(j.cuenta);
        if (previo) previo.datos = j;
        else {
          // GDD 14 (informativo): un jugador entró en tu restaurante. En la primera foto ya estaban dentro.
          if (red.socios.size || this.fotosRecibidas > 0) this.hud.avisar(`${j.nombre} ha entrado en el restaurante`, 'info', true);
          red.socios.set(j.cuenta, { datos: j, x: j.x, z: j.z });
        }
      }
      for (const cuenta of red.socios.keys()) if (!vistos.has(cuenta)) red.socios.delete(cuenta);
      this.actualizarPlaca();
      this.fotosRecibidas += 1;
    }
    if (s.visitantes && red.rol !== 'cliente') {
      for (const v of s.visitantes) {
        if (this.visitantesVistos.has(v.id)) continue;
        this.visitantesVistos.add(v.id);
        this.hud.avisar(`${v.nombre} ha venido a comer`, 'info', true);
      }
    }
    if (s.visitantes) red.visita = s.visitantes.find((v) => v.id === red.yo) ?? red.visita;
    if (s.sala) this.aplicarSala(s.sala, completa);
  }

  private aplicarSala(sala: NonNullable<Instantanea['sala']>, completa: boolean): void {
    const red = this.red!;
    red.ultimaSala = sala;
    // En la calle no se enseña nada del local: se aplica al volver a entrar.
    if (this.ciudad.activo) return;
    const antes = red.fase;
    red.fase = sala.fase;
    if (sala.fase === 'jugando') {
      if (antes !== 'jugando' || completa) {
        this.fase = 'jugando';
        this.hud.ocultarResumen();
        if (antes !== 'jugando') {
          this.hud.limpiarAvisos();
          this.audio.tocar('campana');
          this.avisosInicioDia();
        }
      }
      return;
    }
    // Fin del día (o quiebra): todos ven el mismo resumen; cualquiera puede seguir.
    if (antes === sala.fase && !completa) return;
    this.fase = 'resumen';
    this.panel.cerrar();
    this.salirEdicion();
    this.input.soltarTodo();
    if (red.rol === 'cliente') return;
    if (sala.pago) {
      red.pago = sala.pago;
      this.mostrarTurno(sala.pago);
      if (antes !== sala.fase) this.audio.tocar('monedas');
    } else if (sala.resumen && sala.stats) {
      this.ultimoResumen = sala.resumen;
      this.hud.mostrarResumen(sala.resumen, this.partida, sala.stats);
      if (antes !== sala.fase) {
        this.audio.tocar(sala.resumen.quiebra ? 'enfado' : 'monedas');
        if (red.rol === 'socio') this.avisosDelCierre(sala.resumen);
      }
    } else if (sala.fase === 'quiebra') {
      this.salirDeEquipo('Ese restaurante ha quebrado');
    }
  }

  /** Paso en equipo: movimiento predicho en local e intenciones al servidor. */
  private pasoRed(dt: number): void {
    const red = this.red!;
    this.input.leerMovimiento(this.mov);
    this.jugador.circulos = [...this.sim.plantilla.bots, ...[...red.socios.values()].filter((o) => !o.datos.fuera)];
    this.jugador.update(dt, this.mov, this.cameraRig.angulo, this.input.corriendo(), {
      velocidad: this.tuning.speed,
      multiplicadorCorrer: this.tuning.dashMultiplier,
      aceleracion: this.tuning.acceleration,
    });
    this.objetivoId = this.buscarObjetivo();
    if ((red.rol === 'socio' || red.rol === 'contratado') && this.enLaPuerta()) {
      this.salirALaCalle();
      return;
    }

    const enviarMovimiento = (forzar: boolean) => {
      const p = this.jugador.posicion;
      const andando = this.jugador.velocidad.length() > 0.2;
      const m = `${p.x.toFixed(2)}|${p.z.toFixed(2)}|${this.jugador.orientacion.toFixed(2)}|${andando}`;
      if (m === red.ultimoMov || (!forzar && red.envio > 0)) return;
      red.ultimoMov = m;
      red.envio = 1 / 20;
      red.conexion.enviar({ t: 'mover', x: p.x, z: p.z, rumbo: this.jugador.orientacion, andando });
    };
    red.envio = Math.max(0, red.envio - dt);
    enviarMovimiento(false);

    if (this.input.consumirInteractuar() && this.objetivoId) {
      enviarMovimiento(true);
      red.conexion.enviar({ t: 'interactuar', id: this.objetivoId });
    }
    const numero = this.input.consumirNumero();
    const tipoObjetivo = this.objetivoId ? this.sim.estacion(this.objetivoId)?.tipo : undefined;
    if (numero !== null && this.objetivoId && (tipoObjetivo === 'dispensador' || tipoObjetivo === 'bebidas' || tipoObjetivo === 'botellero')) {
      enviarMovimiento(true);
      red.conexion.enviar({ t: 'tomarDe', id: this.objetivoId, indice: numero });
    }
    const usando = this.input.usando() && this.objetivoId ? this.objetivoId : null;
    if (usando !== red.usando) {
      enviarMovimiento(true);
      red.usando = usando;
      red.conexion.enviar({ t: 'usar', id: usando });
    }
  }

  /** Cómo va tu local mientras paseas por la calle. */
  private textoLocal(): string | null {
    const red = this.red;
    if (!red || (red.rol !== 'socio' && red.rol !== 'contratado')) return null;
    const icono = red.rol === 'socio' ? '🏠' : '💼';
    if (red.fase !== 'jugando') return `${icono} ${red.restaurante.nombre} · día cerrado: entra para seguir`;
    const r = this.sim;
    const t = Math.max(0, Math.ceil(r.restante));
    const reloj = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    const fase = { preparacion: 'preparando', servicio: 'abierto', ultimos: 'cerrando', noche: 'bar de noche', cerrado: 'cerrado' }[r.fase];
    const clientes = r.clientes.length;
    return `${icono} ${red.restaurante.nombre} · ${fase} ${reloj}${clientes ? ` · ${clientes} cliente${clientes > 1 ? 's' : ''}` : ''}`;
  }

  /** ¿Ha cruzado el chef la puerta del local (hacia la acera)? */
  private enLaPuerta(): boolean {
    const sala = this.layout.sala;
    const p = this.jugador.posicion;
    return p.z > sala.maxZ + 0.15 && p.x > sala.puertaMinX && p.x < sala.puertaMaxX;
  }

  /**
   * El socio sale por la puerta a la calle: la sala del restaurante sigue abierta
   * (su chef queda "fuera") y la calle aparece delante de su local.
   */
  private salirALaCalle(): void {
    const red = this.red;
    if (!red || this.ciudad.activo || this.saliendo) return;
    if (this.sim.jugador.mano) {
      this.hud.avisar('Deja lo que llevas antes de salir', 'info');
      const sala = this.layout.sala;
      this.jugador.colocar(this.jugador.posicion.x, sala.maxZ - 0.4, 0);
      return;
    }
    this.saliendo = true;
    red.conexion.enviar({ t: 'calle', fuera: true });
    red.usando = null;
    this.panel.cerrar();
    this.salirEdicion();
    void this.irACiudad({ cerca: red.restaurante.id })
      .catch((e: Error) => {
        // Sin calle: se vuelve a entrar.
        red.conexion.enviar({ t: 'calle', fuera: false });
        this.hud.avisar(e.message, 'urgente');
      })
      .finally(() => (this.saliendo = false));
  }

  /** Vuelve de la calle al local que sigue abierto (sin reconectar). */
  private async volverAlLocal(): Promise<void> {
    const red = this.red;
    if (!red) return;
    red.conexion.enviar({ t: 'calle', fuera: false });
    await this.ciudad.dejar();
    this.mundo.add(this.chef.raiz);
    const p = this.layout.puerta;
    this.jugador.colocar(p.x, this.layout.sala.maxZ - 0.6, 0);
    this.chef.estabilizar();
    this.fase = 'jugando';
    red.ultimoMov = '';
    if (red.ultimaSala) this.aplicarSala(red.ultimaSala, true);
    this.cameraRig.snap(this.jugador.posicion);
    this.overlay.clear();
    this.canvas.focus();
  }

  /** Los otros socios: se suaviza su posición entre instantáneas (20 por segundo). */
  private actualizarSocios(dt: number): void {
    const red = this.red;
    if (!red) return;
    const k = dt > 0 ? 1 - Math.exp(-14 * dt) : 1;
    const vista = [...red.socios.entries()].filter(([, s]) => !s.datos.fuera).map(([cuenta, s]) => {
      s.x += (s.datos.x - s.x) * k;
      s.z += (s.datos.z - s.z) * k;
      const d = s.datos;
      return {
        empleado: { id: cuenta, rol: 'socio', color: d.color },
        x: s.x,
        z: s.z,
        rumbo: d.rumbo - Math.PI,
        mano: d.mano,
        andando: d.andando,
        trabajando: d.trabajando,
      };
    });
    this.sociosVista.update(vista, this.reducirMovimiento ? 0 : dt, this.tiempoVisual, this.tuning.speed);
    for (const [cuenta, s] of red.socios) {
      if (s.datos.fuera || !this.sociosVista.posicionCabeza(cuenta, this.tmp)) continue;
      const html = `<b class="nombre-empleado" style="--c:#${s.datos.color.toString(16).padStart(6, '0')}">${escapar(s.datos.nombre)}</b>${s.datos.conectado ? '' : '<span>Reconectando…</span>'}`;
      this.overlay.poner(`s-${cuenta}`, this.tmp, this.camera, html, 'burbuja empleado socio');
    }
  }

  /** Fase 7: en el bar, echar hielo o una botella y encender la licuadora suenan distinto. */
  private sonidoSoltar(o: Objeto): Sonido {
    if (o.clase !== 'coctel') return 'soltar';
    if (this.sim.enMano === o) return o.pasos.at(-1) === 'hielo' ? 'hielo' : 'botella';
    return this.sim.estaciones.some((x) => x.tipo === 'licuadora' && x.objeto === o) ? 'licuadora' : 'soltar';
  }

  private alEvento(e: EventoJuego): void {
    this.tutorial.evento(e);
    switch (e.tipo) {
      case 'coger':
        this.audio.tocar('coger');
        this.chef.golpe();
        break;
      case 'soltar':
        this.audio.tocar(this.sonidoSoltar(e.objeto));
        this.chef.golpe();
        break;
      case 'emplatar':
        this.audio.tocar('emplatar');
        this.chef.golpe();
        break;
      case 'cortando':
        this.audio.tocar(this.objetivoId && this.sim.estacion(this.objetivoId)?.tipo === 'coctelera' ? 'agitar' : 'cortar');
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
        this.hud.avisar('¡Se está quemando!', 'urgente');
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
        this.hud.avisar(`Pedido: ${e.recetas.map((r) => this.sim.receta(r).nombre).join(' + ')}`, 'info');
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
      case 'abierto':
        this.audio.tocar('campana');
        this.hud.avisar('¡Abrimos! Llegan los primeros clientes', 'logro');
        break;
      case 'ultimosClientes':
        this.audio.tocar('campana');
        this.hud.avisar('Cerramos la puerta: atiende a los que quedan', 'urgente');
        break;
      case 'abreBar':
        this.audio.tocar('campana');
        this.hud.avisar('🍸 Cae la noche: abre el bar. Solo bebidas y cócteles', 'logro');
        break;
      case 'coctel':
        if (e.calidad >= 90) this.hud.avisar(`¡${this.sim.receta(e.recetaId).nombre} perfecto!`, 'logro');
        break;
      case 'sinStock':
        this.panel.refrescar();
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
    this.personalVista.update(this.sim.plantilla.bots, animDt, this.tiempoVisual, this.balance.personal.velocidadAndar);
    this.cocina.update(this.sim, this.fase === 'jugando' ? this.objetivoId : null, this.tiempoVisual, this.camera);

    this.overlay.begin();
    this.etiquetasEstaciones();
    this.etiquetasClientes();
    this.etiquetasPersonal();
    this.actualizarSocios(dt);
    if (this.editando) this.etiquetasEdicion();
    this.overlay.end();
    const objetivo = this.fase === 'jugando' && this.objetivoId ? this.sim.estacion(this.objetivoId) ?? null : null;
    this.hud.update(this.sim, this.partida, this.fase === 'jugando' ? this.pista() : '', objetivo);
    this.vigilarClientes();
    this.guiarTutorial();
  }

  /** Proceso automático que se está aplicando en una estación de cocción. */
  private procesoEn(e: Estacion): Proceso | null {
    const o = e.objeto;
    if (o?.clase !== 'ingrediente') return null;
    return this.sim.procesos.find((p) => !p.manual && p.estacion === e.tipo && p.tipo === o.tipo) ?? null;
  }

  private etiquetasEstaciones(): void {
    for (const e of this.sim.estaciones) {
      if (!this.cocina.anclaDe(e.id, this.tmp)) continue;
      const o = e.objeto;
      const proceso = this.procesoEn(e);
      if (e.enLlamas) {
        this.overlay.poner(`e-${e.id}`, this.tmp.setY(this.tmp.y + 0.8), this.camera,
          `<span class="alerta">¡FUEGO!</span>${e.extincion > 0 ? barra(e.extincion, '#7fd3ff') : ''}`);
      } else if (e.tipo === 'tabla' && o?.clase === 'ingrediente' && o.corte > 0) {
        this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, barra(o.corte, '#7fd3ff'));
      } else if (proceso && o?.clase === 'ingrediente') {
        if (o.estado === proceso.de) {
          this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, barra(o.coccion / proceso.segundos, '#5cc96b'));
        } else if (o.estado === proceso.a) {
          const riesgo = proceso.quemaTras ? (o.coccion - proceso.segundos) / proceso.quemaTras : 0;
          this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, `<span class="listo">✔</span>${riesgo > 0.4 ? barra(riesgo, '#f08a24') : ''}`, riesgo > 0.4 ? 'parpadeo' : '');
        } else {
          this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, '<span class="alerta">¡Quemado!</span>', 'parpadeo');
        }
      } else if (e.tipo === 'fregadero' && e.pila > 0) {
        this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, `<span class="contador">${e.pila} sucio${e.pila > 1 ? 's' : ''}</span>${e.progreso > 0 ? barra(e.progreso, '#7fd3ff') : ''}`);
      } else if (e.tipo === 'coctelera' && o?.clase === 'coctel') {
        // Minijuego: soltar Espacio con la aguja en la zona verde.
        this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, medidorAgitado(o.agitado, this.balance.bar), puntoAgitado(this.balance.bar, o.agitado) === 'aguado' ? 'parpadeo' : '');
      } else if (e.tipo === 'licuadora' && o?.clase === 'coctel') {
        if (o.licuado < 1) this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, barra(o.licuado, '#5cc96b'));
        else if (licuadoAguado(this.balance.bar, o)) this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, '<span class="alerta">¡Aguado!</span>', 'parpadeo');
        else this.overlay.poner(`e-${e.id}`, this.tmp, this.camera, '<span class="listo">✔</span>', 'parpadeo');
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
          html = `${anillo}<span class="chips">${this.sim
            .pendientes(c)
            .map((r) => chipsReceta(this.sim.receta(r), false, true))
            .join('<i class="mas">+</i>')}</span>`;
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
      // En la barra los taburetes están juntos: las burbujas se escalonan para no taparse.
      const sitio = c.mesaId ? this.sim.mesa(c.mesaId) : undefined;
      if (sitio?.barra && this.sim.mesas.filter((m) => m.barra).indexOf(sitio) % 2) this.tmp.y += 0.45;
      if (html) this.overlay.poner(`c-${c.id}`, this.tmp, this.camera, html, clase);
    }
  }

  // ---------------------------------------------------------------------------
  // Modo edición del local (preparación): arrastrar mesas y decoración.

  private entrarEdicion(): void {
    if (this.fase !== 'jugando' || !this.partida.gestionAbierta) return;
    this.panel.cerrar();
    this.input.soltarTodo();
    this.input.bloqueado = true;
    this.editando = true;
    this.cameraRig.vistaGeneral = true;
    document.body.classList.add('editando');
    this.el('#edicion').hidden = false;
    this.textoEdicion('Arrastra las mesas y la decoración. El reloj está parado.');
  }

  private salirEdicion(): void {
    if (!this.editando) return;
    this.cancelarArrastre();
    this.editando = false;
    this.cameraRig.vistaGeneral = false;
    this.input.bloqueado = false;
    document.body.classList.remove('editando');
    this.el('#edicion').hidden = true;
    this.guardarPartida();
    this.canvas.focus();
  }

  private textoEdicion(texto: string, malo = false): void {
    const t = this.el('#edicion-texto');
    t.textContent = texto;
    t.classList.toggle('malo', malo);
  }

  /** Punto del suelo bajo el puntero. */
  private puntoSuelo(e: PointerEvent): THREE.Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.intersectPlane(this.suelo, new THREE.Vector3());
  }

  private instalarEdicion(): void {
    this.el('#edicion-listo').addEventListener('click', () => this.salirEdicion());
    this.el('#edicion-restablecer').addEventListener('click', () => {
      if (this.red) {
        this.red.conexion.enviar({ t: 'gestion', accion: 'restablecer', valor: '' });
        this.textoEdicion('Todo vuelve a su sitio original.');
        return;
      }
      this.partida.restablecerColocacion();
      this.actualizarLocal();
      this.guardarPartida();
      this.textoEdicion('Todo vuelve a su sitio original.');
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.editando) return;
      const p = this.puntoSuelo(e);
      if (!p) return;
      let mejor: { id: string; x: number; z: number } | null = null;
      let d = 1.1;
      for (const pieza of this.partida.piezas()) {
        if (!pieza.movible) continue;
        const dist = Math.hypot(pieza.x - p.x, pieza.z - p.z);
        if (dist < d) {
          d = dist;
          mejor = pieza;
        }
      }
      if (!mejor) {
        this.textoEdicion('Pulsa sobre una mesa, una planta o el altavoz y arrástralo.');
        return;
      }
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Punteros sintéticos (pruebas) no se pueden capturar; no hace falta.
      }
      this.arrastre = { id: mejor.id, x0: mejor.x, z0: mejor.z, x: mejor.x, z: mejor.z, valido: true };
      this.moverArrastre(p);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.editando || !this.arrastre) return;
      const p = this.puntoSuelo(e);
      if (p) this.moverArrastre(p);
    });
    const soltar = () => {
      const a = this.arrastre;
      if (!this.editando || !a) return;
      this.arrastre = null;
      this.cocina.marca.visible = false;
      if (a.x === a.x0 && a.z === a.z0) {
        this.cancelarArrastre(a);
        return;
      }
      if (this.red) {
        // El servidor decide; si no lo acepta, la pieza vuelve a su sitio.
        this.red.conexion.enviar({ t: 'gestion', accion: 'mover', valor: `${a.id}|${a.x}|${a.z}` });
        this.audio.tocar('soltar');
        this.textoEdicion('Colocado. Sigue moviendo o pulsa Listo.');
        return;
      }
      const r = this.partida.moverPieza(a.id, a.x, a.z);
      if (r.ok) {
        this.actualizarLocal();
        this.guardarPartida();
        this.audio.tocar('soltar');
        this.textoEdicion('Colocado. Sigue moviendo o pulsa Listo.');
      } else {
        this.cancelarArrastre(a);
        this.audio.tocar('error');
        this.textoEdicion(r.motivo, true);
      }
    };
    this.canvas.addEventListener('pointerup', soltar);
    this.canvas.addEventListener('pointercancel', () => this.cancelarArrastre());
  }

  private moverArrastre(p: THREE.Vector3): void {
    const a = this.arrastre!;
    a.x = ajustarARejilla(p.x);
    a.z = ajustarARejilla(p.z);
    const motivo = a.x === a.x0 && a.z === a.z0 ? null : this.partida.motivoColocar(a.id, a.x, a.z);
    a.valido = motivo === null;
    this.cocina.pieza(a.id)?.position.set(a.x, 0, a.z);
    const marca = this.cocina.marca;
    marca.visible = true;
    marca.position.set(a.x, 0.03, a.z);
    (marca.material as THREE.MeshBasicMaterial).color.set(a.valido ? '#5cc96b' : '#e5493a');
    this.textoEdicion(motivo ?? 'Suelta para colocar.', motivo !== null);
  }

  private cancelarArrastre(a = this.arrastre): void {
    this.arrastre = null;
    if (!a || !this.cocina) return;
    this.cocina.pieza(a.id)?.position.set(a.x0, 0, a.z0);
    this.cocina.marca.visible = false;
  }

  private etiquetasEdicion(): void {
    for (const p of this.partida.piezas()) {
      if (!p.movible || this.arrastre?.id === p.id) continue;
      this.tmp.set(p.x, p.tipo === 'mesa' ? 1.2 : 1.1, p.z);
      this.overlay.poner(`asa-${p.id}`, this.tmp, this.camera, '<b class="asa">✥</b>', 'sin-fondo');
    }
  }

  private etiquetasPersonal(): void {
    for (const b of this.sim.plantilla.bots) {
      if (!this.personalVista.posicionCabeza(b.empleado.id, this.tmp)) continue;
      const html = `<b class="nombre-empleado">${b.empleado.nombre}</b>${b.texto ? `<span>${b.texto}</span>` : ''}`;
      this.overlay.poner(`p-${b.empleado.id}`, this.tmp, this.camera, html, 'burbuja empleado');
    }
  }

  private nombreObjetivo(id: string): string {
    const e = this.sim.estacion(id);
    if (e) {
      if (e.nombre) return e.nombre;
      const nombres: Record<string, string> = {
        dispensador: 'Despensa',
        bebidas: 'Máquina de bebidas',
        encimera: 'Encimera',
        tabla: 'Tabla de cortar',
        plancha: 'Plancha',
        freidora: 'Freidora',
        olla: 'Olla',
        fregadero: 'Fregadero',
        platos: 'Platos limpios',
        extintor: 'Extintor',
        pase: 'Pase',
        basura: 'Basura',
      };
      return nombres[e.tipo];
    }
    return nombreSitio(this.sim, id);
  }

  /** Texto de ayuda contextual: qué hace E y Espacio ahora mismo. */
  private pista(): string {
    const id = this.objetivoId;
    const mano = this.sim.enMano;
    const k = (t: string) => `<kbd>${t}</kbd>`;
    if (!id) {
      if (mano) return `Llevas: ${nombreObjeto(mano)}`;
      if (this.sim.fase === 'preparacion') return `${k('Tab')} gestión · prepara ingredientes y abre cuando quieras`;
      return `${k('WASD')} moverte · ${k('Shift')} correr · ${k('R')} girar cámara`;
    }
    const e = this.sim.estacion(id);
    if (e) {
      if (e.enLlamas) return mano?.clase === 'extintor' ? `Mantén ${k('Espacio')} para apagar` : 'Coge el extintor (pared izquierda)';
      if (e.tipo === 'tabla' && procesoDeCorte(e.objeto, this.sim.procesos) && !mano) return `Mantén ${k('Espacio')} para cortar`;
      if (e.tipo === 'fregadero') {
        if (mano?.clase === 'plato' && mano.sucio) return `${k('E')} dejar plato sucio`;
        if (!mano && e.pila > 0) return `Mantén ${k('Espacio')} para fregar`;
      }
      if (e.tipo === 'dispensador') {
        if (mano?.clase === 'ingrediente' && mano.estado === 'crudo' && e.ingredientes.includes(mano.tipo)) return `${k('E')} devolver a su sitio`;
        if (!mano || mano.clase === 'plato') {
          const sel = e.ingredientes[e.seleccion];
          return `${k('E')} coger ${NOMBRE_INGREDIENTE[sel].toLowerCase()} · ${k('1')}–${k(String(e.ingredientes.length))} elegir`;
        }
      }
      if (e.tipo === 'bebidas') {
        if (mano?.clase === 'bebida') return `${k('E')} devolver la bebida`;
        const bebidas = this.sim.bebidasMenu;
        if (!bebidas.length) return 'Sin bebidas en el menú: licencia de refrescos (Tab)';
        if (!mano) return `${k('E')} servir ${bebidas[Math.min(e.seleccion, bebidas.length - 1)].nombre.toLowerCase()} · ${k('1')}–${k(String(bebidas.length))} elegir`;
      }
      const bar = this.pistaBar(e, mano);
      if (bar !== null) return bar;
      if (e.tipo === 'platos' && !mano) return `${k('E')} coger plato limpio`;
      if (e.tipo === 'extintor' && !mano && e.tieneExtintor) return `${k('E')} coger extintor`;
      if ((e.tipo === 'plancha' || e.tipo === 'freidora' || e.tipo === 'olla') && mano?.clase === 'ingrediente' && !e.objeto) {
        return this.sim.aceptaCoccion(e.tipo, mano) ? `${k('E')} cocinar ${nombreObjeto(mano).toLowerCase()}` : '';
      }
      if (e.tipo === 'basura' && mano) return `${k('E')} tirar`;
      if (e.objeto && !mano) return `${k('E')} coger ${nombreObjeto(e.objeto).toLowerCase()}`;
      if (mano && !e.objeto) return `${k('E')} dejar ${nombreObjeto(mano).toLowerCase()}`;
      if (mano && e.objeto) return `${k('E')} combinar`;
      return '';
    }
    const mesa = this.sim.mesa(id)!;
    const c = this.sim.cliente(mesa.clienteId);
    if (!c) return mesa.platos.length && !mano ? `${k('E')} recoger plato sucio` : 'Mesa libre';
    switch (c.fase) {
      case 'pidiendo':
        return `${k('E')} tomar el pedido`;
      case 'esperandoComida':
        return mano?.clase === 'plato' || mano?.clase === 'bebida' || mano?.clase === 'coctel'
          ? `${k('E')} servir`
          : `Esperan: ${this.sim.pendientes(c).map((r) => this.sim.receta(r).nombre.toLowerCase()).join(' y ')}`;
      case 'esperandoCuenta':
        return `${k('E')} cobrar`;
      default:
        return 'Están comiendo';
    }
  }

  /** Pistas de las estaciones del bar (fase 6), o null si no es del bar. */
  private pistaBar(e: Estacion, mano: Objeto | null): string | null {
    const k = (t: string) => `<kbd>${t}</kbd>`;
    const copa = mano?.clase === 'coctel' ? mano : null;
    const siguiente = (): string => {
      // Qué toca echar ahora según el cóctel que piden y lo que ya lleva la copa.
      if (!copa) return '';
      const pedidos = this.sim.clientes.filter((c) => c.fase === 'esperandoComida').flatMap((c) => this.sim.pendientes(c).map((id) => this.sim.receta(id)));
      const receta = pedidos.find((r) => r.coctel && copa.pasos.every((p, i) => r.coctel!.pasos[i] === p));
      const toca = receta?.coctel?.pasos[copa.pasos.length];
      return toca ? ` · toca: ${nombreBotellaItem(toca).toLowerCase()}` : '';
    };
    switch (e.tipo) {
      case 'copas':
        if (!mano) return `${k('E')} coger una copa`;
        return copa && !copa.pasos.length ? `${k('E')} dejar la copa` : '';
      case 'botellero': {
        const sel = e.botellas[e.seleccion] ?? e.botellas[0];
        if (!copa) return `Coge una copa para echar ${nombreBotellaItem(sel).toLowerCase()} · ${k('1')}–${k(String(e.botellas.length))} elegir`;
        return `${k('E')} echar ${nombreBotellaItem(sel).toLowerCase()} · ${k('1')}–${k(String(e.botellas.length))} elegir${siguiente()}`;
      }
      case 'hielo':
        return copa ? `${k('E')} echar hielo${siguiente()}` : 'Coge una copa para echar hielo';
      case 'coctelera': {
        const o = e.objeto;
        if (o?.clase === 'coctel' && !mano) {
          const punto = puntoAgitado(this.balance.bar, o.agitado);
          return punto === 'poco'
            ? `Mantén ${k('Espacio')} para agitar y suelta en la zona verde`
            : `${k('E')} servir en la copa${punto === 'aguado' ? ' (se ha aguado)' : ' · ¡en su punto!'}`;
        }
        return copa ? `${k('E')} poner en la coctelera` : '';
      }
      case 'licuadora': {
        const o = e.objeto;
        if (o?.clase === 'coctel' && !mano) return o.licuado < 1 ? 'Licuando…' : `${k('E')} servir en la copa`;
        return copa ? `${k('E')} poner en la licuadora` : '';
      }
    }
    return null;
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
    this.guardar = !new URLSearchParams(window.location.search).has('pruebas');
    const ing = (tipo: string, estado: string, coccion = 0, corte = 0) =>
      ({ clase: 'ingrediente', tipo, estado, corte, coccion }) as never;
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (valor: number) => {
        this.semilla = valor;
        this.nuevaPartida();
        this.montarDia(this.fase !== 'inicio');
      },
      setState: (nombre: string) => {
        if (!['inicio', 'preparacion', 'active-play', 'servicio', 'gestion', 'menu', 'licencias', 'personal', 'local', 'edicion', 'complete', 'bar', 'noche', 'barra', 'tutorial'].includes(nombre)) {
          throw new Error(`Estado de prueba desconocido: ${nombre}`);
        }
        this.guardar = false;
        this.nuevaPartida();
        this.montarDia(nombre !== 'inicio');
        if (nombre === 'inicio') this.hud.mostrarInicio(true, null);
        if (nombre === 'active-play' || nombre === 'servicio' || nombre === 'complete') this.sim.abrir();
        if (nombre === 'gestion') this.alternarPanel();
        if (nombre === 'edicion') {
          this.partida.estado.decoracion.push('plantas', 'lamparas', 'musica');
          this.actualizarLocal();
          this.entrarEdicion();
          this.cameraRig.snap(this.jugador.posicion);
        }
        if (nombre === 'menu' || nombre === 'licencias' || nombre === 'personal' || nombre === 'local') {
          if (nombre !== 'menu') this.partida.estado.caja = 600;
          this.alternarPanel();
          this.panel.abrir(this.partida, nombre);
        }
        if (nombre === 'servicio') {
          // Escena de servicio representativa: una pareja, un gourmet y la cocina en marcha.
          this.prepararEscenaFase2();
          (this.sim as unknown as { siguienteCliente: number }).siguienteCliente = Number.POSITIVE_INFINITY;
          const a = this.sim.crearCliente(['hamburguesa', 'papasFritas'], 'pareja');
          const b = this.sim.crearCliente(['espaguetis', 'vino'], 'gourmet');
          this.sim.crearCliente(['ensalada', 'refresco'], 'prisa');
          for (let i = 0; i < 80; i += 1) this.sim.update(0.1);
          this.sim.interactuar(a.mesaId!);
          this.sim.interactuar(b.mesaId!);
          this.sim.estacion('tabla-1')!.objeto = ing('lechuga', 'crudo', 0, 0.5);
          this.sim.estacion('plancha')!.objeto = ing('carne', 'crudo', 4);
          this.sim.estacion('freidora')!.objeto = ing('papa', 'frito', 7.5);
          this.sim.estacion('olla')!.objeto = ing('pasta', 'crudo', 5);
          this.sim.estacion('pase-1')!.objeto = { clase: 'plato', sucio: false, contenido: [ing('pan', 'crudo')] };
          this.sim.estacion('encimera-4')!.objeto = ing('queso', 'crudo');
          this.sim.enMano = ing('tomate', 'cortado', 0, 0);
          this.jugador.colocar(-1.2, -2.6, 0.4);
          this.sim.sacarEventos();
        }
        if (nombre === 'bar' || nombre === 'noche') this.prepararEscenaBar(nombre === 'noche');
        if (nombre === 'barra') this.prepararEscenaBar(false, false);
        this.tutorialPruebas = nombre === 'tutorial';
        if (this.tutorialPruebas) this.tutorial.reiniciar();
        if (nombre === 'complete') {
          (this.sim as unknown as { siguienteCliente: number }).siguienteCliente = Number.POSITIVE_INFINITY;
          // Un cliente bien servido y otro que se cansa de esperar.
          const c = this.sim.crearCliente(['ensalada'], 'normal');
          const d = this.sim.crearCliente(['hamburguesa'], 'normal');
          for (let i = 0; i < 80; i += 1) this.sim.update(0.1);
          this.sim.interactuar(c.mesaId!);
          this.sim.interactuar(d.mesaId!);
          this.sim.enMano = { clase: 'plato', sucio: false, contenido: [ing('lechuga', 'cortado'), ing('tomate', 'cortado')] };
          this.sim.interactuar(c.mesaId!);
          for (let i = 0; i < 70; i += 1) this.sim.update(0.1);
          this.sim.interactuar(c.mesaId!);
          this.terminarDia();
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
      crearCliente: (recetas: string | string[], tipo?: string) => {
        const c = this.sim.crearCliente(Array.isArray(recetas) ? recetas : [recetas], tipo ?? 'normal');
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
      terminarDia: () => this.terminarDia(),
      avisar: (texto: string, tipo: 'urgente' | 'info' | 'logro', guardar?: boolean) => this.hud.avisar(texto, tipo, guardar),
      ciudadIr: (id: string) => this.ciudad.teleport(id),
      /** Pone al chef justo dentro de la puerta del local (para salir andando a la calle). */
      aLaPuerta: () => {
        const p = this.layout.puerta;
        this.jugador.colocar(p.x, this.layout.sala.maxZ - 0.4, Math.PI);
      },
      pantalla: (x: number, z: number) => {
        const v = new THREE.Vector3(x, 0, z).project(this.camera);
        const r = this.canvas.getBoundingClientRect();
        return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
      },
    };
  }

  /** Solo pruebas: un local con licencias, bebidas, decoración y dos empleados. */
  private prepararEscenaFase2(): void {
    const e = this.partida.estado;
    e.licencias.push('refrescos', 'rapida', 'pasta', 'cervezaVino');
    e.decoracion.push('plantas', 'lamparas');
    e.menu.push(
      { recetaId: 'papasFritas', factor: 1 },
      { recetaId: 'espaguetis', factor: 1 },
      { recetaId: 'refresco', factor: 1 },
      { recetaId: 'vino', factor: 1 },
    );
    const candidatos = this.partida.candidatos();
    for (const rol of ['camarero', 'ayudante']) {
      const c = candidatos.find((x) => x.rol === rol) ?? { ...candidatos[0], id: `prueba-${rol}`, rol: rol as never };
      e.personal.push({ ...c });
    }
    this.partida.jornada = null;
    this.sim = this.partida.empezarDia();
    this.construirLocal();
    this.sim.abrir();
  }

  /**
   * Solo pruebas (fase 6): local mediano con barra, coctelería y bartender.
   * `noche`: avanza hasta el turno de noche con clientes en la barra.
   */
  private prepararEscenaBar(noche: boolean, conBartender = true): void {
    const e = this.partida.estado;
    e.local = 'mediano';
    e.barra = true;
    e.caja = 900;
    e.licencias.push('refrescos', 'cervezaVino', 'cocteleria');
    e.menu.push(...['cerveza', 'cubaLibre', 'mojito', 'pinaColada'].map((recetaId) => ({ recetaId, factor: 1 })));
    const candidatos = this.partida.candidatos();
    const base = candidatos[0];
    if (conBartender) e.personal.push({ ...base, id: 'prueba-bartender', nombre: 'Yuli', rol: 'bartender', salario: 32 });
    this.partida.jornada = null;
    this.sim = this.partida.empezarDia();
    this.construirLocal();
    this.sim.abrir();
    const r = this.sim;
    (r as unknown as { siguienteCliente: number }).siguienteCliente = Number.POSITIVE_INFINITY;
    if (!conBartender) {
      // Barra vacía para que el jugador prepare todo con el teclado.
      this.jugador.colocar(8.5, -2.9, Math.PI);
      r.sacarEventos();
      return;
    }
    if (noche) {
      r.tiempo = r.duracion;
      r.update(0.1);
      for (let i = 0; i < 20 && r.fase !== 'noche'; i += 1) r.update(0.1);
      (r as unknown as { siguienteCliente: number }).siguienteCliente = Number.POSITIVE_INFINITY;
      r.crearCliente(['mojito'], 'bar');
      r.crearCliente(['cerveza', 'cubaLibre'], 'bar');
      r.crearCliente(['pinaColada'], 'bar');
      for (let i = 0; i < 140; i += 1) r.update(0.1);
    } else {
      const c = r.crearCliente(['ensalada', 'mojito'], 'normal');
      r.crearCliente(['cubaLibre'], 'bar');
      for (let i = 0; i < 80; i += 1) r.update(0.1);
      r.interactuar(c.mesaId!);
    }
    // El chef, en la coctelera con un mojito a medio agitar.
    r.estacion('coctelera')!.objeto = { clase: 'coctel', pasos: ['menta', 'azucar', 'lima', 'ron', 'hielo'], agitado: 0.55, licuado: 0 };
    r.enMano = null;
    this.jugador.colocar(12.5, -2.9, Math.PI);
    r.sacarEventos();
    this.noche = noche ? 0.999 : 0;
  }

  /** Solo pruebas: lleva la jornada hasta el cierre. */
  private terminarDia(): void {
    if (this.sim.fase === 'preparacion') this.sim.abrir();
    this.sim.tiempo = this.sim.duracion;
    for (let i = 0; i < 4000 && !this.sim.terminada; i += 1) this.sim.update(0.1);
    for (const e of this.sim.sacarEventos()) this.alEvento(e);
    if (this.fase === 'jugando') this.cerrarDia();
  }

  private publicarDiagnostico(): void {
    const info = this.renderer.info;
    const p = this.jugador.posicion;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      elapsed: this.sim.tiempo,
      score: this.partida.caja,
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
        dinero: this.partida.caja,
        dia: this.partida.dia,
        jornada: this.sim.fase,
        reputacion: this.partida.reputacion,
        panel: this.panel.abierto ? this.panel.pestanaActual : null,
        social: this.social?.abierto ? this.social.pestana : null,
        stock: Object.fromEntries(
          this.partida.estado.inventario.reduce((m, l) => m.set(l.tipo, (m.get(l.tipo) ?? 0) + l.cantidad), new Map<string, number>()),
        ),
        menu: this.partida.estado.menu.map((m) => ({ recetaId: m.recetaId, precio: this.partida.precioMenu(m.recetaId) })),
        resumen: this.ultimoResumen
          ? { dia: this.ultimoResumen.dia, beneficio: this.ultimoResumen.beneficio, cajaFinal: this.ultimoResumen.cajaFinal, quiebra: this.ultimoResumen.quiebra }
          : null,
        clientes: this.sim.clientes.map((c) => ({ id: c.id, fase: c.fase, mesa: c.mesaId, tipo: c.tipo.id, pedido: [...c.pedido], jugador: c.jugador })),
        stats: { ...this.sim.stats },
        resenas: this.sim.resenas.map((r) => r.estrellas),
        estaciones: Object.fromEntries(this.sim.estaciones.map((e) => [e.id, e.objeto ? nombreObjeto(e.objeto) : null])),
        zoom: this.cameraRig.nivelZoom,
        licencias: [...this.partida.estado.licencias],
        mejoras: { ...this.partida.estado.mejoras },
        decoracion: [...this.partida.estado.decoracion],
        ampliado: this.partida.ampliado,
        personal: this.sim.plantilla.bots.map((b) => ({ id: b.empleado.id, rol: b.empleado.rol, x: b.x, z: b.z, texto: b.texto, mano: b.mano ? nombreObjeto(b.mano) : null })),
        mesas: this.sim.mesas.length,
        editando: this.editando,
        ciudad: this.ciudad?.activo ? this.ciudad.diagnostico() : null,
        trabajo: this.empleo?.trabajo ? { restaurante: this.empleo.trabajo.restauranteId, rol: this.empleo.trabajo.rol, salario: this.empleo.trabajo.salario } : null,
        red: this.red
          ? {
              rol: this.red.rol,
              visita: this.red.visita
                ? { terminado: this.red.visita.terminado, pagado: this.red.visita.pagado, pendiente: this.red.visita.pendiente?.minimo ?? null, fase: this.sim.cliente(this.red.visita.clienteId)?.fase ?? null }
                : null,
              pago: this.red.pago,
              yo: this.red.yo,
              restaurante: this.red.restaurante.id,
              codigo: this.red.restaurante.codigo,
              fase: this.red.fase,
              caido: this.red.caido,
              socios: [...this.red.socios.values()].map((s) => ({
                nombre: s.datos.nombre,
                fuera: s.datos.fuera,
                x: s.datos.x,
                z: s.datos.z,
                mano: s.datos.mano ? nombreObjeto(s.datos.mano) : null,
                conectado: s.datos.conectado,
              })),
            }
          : null,
        piezas: this.partida.piezas().map((p) => ({ id: p.id, x: p.x, z: p.z, movible: p.movible })),
      },
    };
  }

  private el(selector: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(selector);
    if (!e) throw new Error(`Falta el elemento: ${selector}`);
    return e;
  }
}
