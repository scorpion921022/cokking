import * as THREE from 'three';
import type { Obstaculo } from '../render/KitchenView';

export const RADIO_JUGADOR = 0.3;
/** Radio de los empleados y otros personajes que se mueven. */
export const RADIO_PERSONA = 0.28;

export type AjustesMovimiento = {
  velocidad: number;
  multiplicadorCorrer: number;
  aceleracion: number;
};

/** Movimiento del chef en el plano con colisión círculo-contra-caja. */
export class Player {
  readonly posicion = new THREE.Vector3();
  readonly velocidad = new THREE.Vector3();
  /** Ángulo Y: 0 = mirando hacia -z. */
  orientacion = Math.PI;

  private readonly deseada = new THREE.Vector3();
  /** Personajes que se mueven (empleados): el chef no los atraviesa. */
  circulos: { x: number; z: number }[] = [];

  constructor(private readonly obstaculos: Obstaculo[]) {}

  get adelante(): THREE.Vector3 {
    return new THREE.Vector3(-Math.sin(this.orientacion), 0, -Math.cos(this.orientacion));
  }

  /**
   * @param entrada movimiento de pantalla (x derecha, y abajo)
   * @param yaw ángulo de la cámara alrededor de Y
   */
  update(dt: number, entrada: THREE.Vector2, yaw: number, correr: boolean, ajustes: AjustesMovimiento): void {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    // Derecha de cámara = (cos, -sin); hacia la cámara = (sin, cos).
    const wx = entrada.x * cos + entrada.y * sin;
    const wz = -entrada.x * sin + entrada.y * cos;
    const rapidez = ajustes.velocidad * (correr ? ajustes.multiplicadorCorrer : 1);
    this.deseada.set(wx, 0, wz).multiplyScalar(rapidez);
    this.velocidad.lerp(this.deseada, 1 - Math.exp(-ajustes.aceleracion * dt));

    this.posicion.x += this.velocidad.x * dt;
    this.resolver();
    this.posicion.z += this.velocidad.z * dt;
    this.resolver();

    if (entrada.lengthSq() > 0.01) {
      const objetivo = Math.atan2(-wx, -wz);
      let delta = objetivo - this.orientacion;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.orientacion += delta * (1 - Math.exp(-dt * 18));
    }
  }

  colisiona(x: number, z: number): boolean {
    for (const o of this.obstaculos) {
      const cx = THREE.MathUtils.clamp(x, o.minX, o.maxX);
      const cz = THREE.MathUtils.clamp(z, o.minZ, o.maxZ);
      if ((x - cx) ** 2 + (z - cz) ** 2 < RADIO_JUGADOR * RADIO_JUGADOR) return true;
    }
    return false;
  }

  /** Empuja el círculo fuera de cada caja que lo solape. */
  private resolver(): void {
    const minimo = RADIO_JUGADOR + RADIO_PERSONA;
    for (const c of this.circulos) {
      const dx = this.posicion.x - c.x;
      const dz = this.posicion.z - c.z;
      const d = Math.hypot(dx, dz);
      if (d >= minimo || d < 1e-6) continue;
      this.posicion.x = c.x + (dx / d) * minimo;
      this.posicion.z = c.z + (dz / d) * minimo;
    }
    for (let pasada = 0; pasada < 2; pasada += 1) {
      for (const o of this.obstaculos) {
        const cx = THREE.MathUtils.clamp(this.posicion.x, o.minX, o.maxX);
        const cz = THREE.MathUtils.clamp(this.posicion.z, o.minZ, o.maxZ);
        const dx = this.posicion.x - cx;
        const dz = this.posicion.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= RADIO_JUGADOR * RADIO_JUGADOR) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          this.posicion.x = cx + (dx / d) * RADIO_JUGADOR;
          this.posicion.z = cz + (dz / d) * RADIO_JUGADOR;
        } else {
          // Centro dentro de la caja: salir por el lado más cercano.
          const salidas = [
            [o.minX - RADIO_JUGADOR - this.posicion.x, 0],
            [o.maxX + RADIO_JUGADOR - this.posicion.x, 0],
            [0, o.minZ - RADIO_JUGADOR - this.posicion.z],
            [0, o.maxZ + RADIO_JUGADOR - this.posicion.z],
          ].sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
          this.posicion.x += salidas[0][0];
          this.posicion.z += salidas[0][1];
        }
      }
    }
  }

  colocar(x: number, z: number, orientacion: number): void {
    this.posicion.set(x, 0, z);
    this.velocidad.set(0, 0, 0);
    this.orientacion = orientacion;
  }
}
