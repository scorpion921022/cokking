import * as THREE from 'three';

/** Distancias de los 3 niveles de zoom (GDD sección 4). */
const ZOOMS = [11, 14.5, 18.5];
/** Inclinación ~50° mirando hacia abajo. */
const PITCH = THREE.MathUtils.degToRad(52);

/**
 * Cámara tres cuartos: sigue suavemente al chef sin perder de vista el local,
 * gira en pasos de 90° y tiene 3 niveles de zoom.
 */
export class CameraRig {
  private yawObjetivo = 0;
  private yaw = 0;
  private zoomIndice = 1;
  private distancia = ZOOMS[1];
  private readonly foco = new THREE.Vector3();
  private readonly focoObjetivo = new THREE.Vector3();
  private readonly centroLocal = new THREE.Vector3(0, 0, 0);
  /** Escala de las distancias según el ancho del local (1 = local pequeño). */
  private escala = 1;
  /** Plano general fijo de todo el local (modo edición). */
  vistaGeneral = false;
  /** En la ciudad la cámara sigue al personaje del todo y va algo más alejada (GDD sección 4). */
  enCiudad = false;

  constructor(private readonly camara: THREE.PerspectiveCamera) {}

  /** Ángulo actual de la cámara alrededor del eje Y (para mover relativo a pantalla). */
  get angulo(): number {
    return this.yaw;
  }

  get nivelZoom(): number {
    return this.zoomIndice;
  }

  /** Ajusta el encuadre al tamaño del local (al ampliar se aleja y se centra). */
  ajustarLocal(minX: number, maxX: number): void {
    this.centroLocal.x = (minX + maxX) / 2;
    this.escala = THREE.MathUtils.clamp((maxX - minX) / 13, 1, 2);
  }

  girar(pasos: number): void {
    this.yawObjetivo += pasos * (Math.PI / 2);
  }

  /** Gira (por el camino corto) hasta mirar desde `yaw`: la cámara queda en esa dirección. */
  orientar(yaw: number): void {
    const vuelta = Math.PI * 2;
    this.yawObjetivo = yaw + vuelta * Math.round((this.yawObjetivo - yaw) / vuelta);
  }

  zoom(pasos: number): void {
    this.zoomIndice = THREE.MathUtils.clamp(this.zoomIndice + pasos, 0, ZOOMS.length - 1);
  }

  snap(objetivo: THREE.Vector3): void {
    this.yaw = this.yawObjetivo;
    this.distancia = this.distanciaObjetivo;
    this.calcularFoco(objetivo);
    this.foco.copy(this.focoObjetivo);
    this.aplicar();
  }

  update(dt: number, objetivo: THREE.Vector3, reducirMovimiento: boolean): void {
    const k = reducirMovimiento ? 1 : 1 - Math.exp(-dt * 6);
    this.yaw += (this.yawObjetivo - this.yaw) * (reducirMovimiento ? 1 : 1 - Math.exp(-dt * 9));
    this.distancia += (this.distanciaObjetivo - this.distancia) * k;
    this.calcularFoco(objetivo);
    this.foco.lerp(this.focoObjetivo, k);
    this.aplicar();
  }

  private get distanciaObjetivo(): number {
    if (this.vistaGeneral) return ZOOMS[ZOOMS.length - 1] * this.escala;
    if (this.enCiudad) return ZOOMS[this.zoomIndice] * 1.8;
    // Los zooms cercanos no cambian; el más alejado abarca el local entero.
    return this.zoomIndice === ZOOMS.length - 1 ? ZOOMS[this.zoomIndice] * this.escala : ZOOMS[this.zoomIndice];
  }

  private calcularFoco(objetivo: THREE.Vector3): void {
    // Con zoom cercano sigue más al chef; alejado, encuadra todo el local.
    let seguir = this.enCiudad ? 1 : this.vistaGeneral ? 0 : [0.75, this.escala > 1 ? 0.6 : 0.45, 0.15][this.zoomIndice];
    // Fase 7 (móvil): en vertical no cabe el ancho del local, así que se sigue más al chef.
    if (!this.vistaGeneral && this.camara.aspect < 0.8) seguir = Math.max(seguir, this.escala > 1 ? 0.9 : 0.7);
    this.focoObjetivo.copy(this.centroLocal).lerp(objetivo, seguir);
    this.focoObjetivo.y = 0.6;
  }

  private aplicar(): void {
    // En pantallas verticales se aleja para que quepa el ancho del local.
    const ajuste = THREE.MathUtils.clamp(1.4 / Math.max(0.1, this.camara.aspect), 1, 1.8);
    const distancia = this.distancia * ajuste;
    const horizontal = Math.cos(PITCH) * distancia;
    this.camara.position.set(
      this.foco.x + Math.sin(this.yaw) * horizontal,
      this.foco.y + Math.sin(PITCH) * distancia,
      this.foco.z + Math.cos(this.yaw) * horizontal,
    );
    this.camara.lookAt(this.foco);
  }
}
