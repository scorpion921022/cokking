import { Api, Conexion, type Bienvenida, type ResumenRestaurante } from '../net/Red';

/**
 * Pantalla de "Jugar en equipo" (GDD sección 3): cuenta, tus restaurantes,
 * crear uno nuevo o entrar como socio con un código de invitación.
 */
export class Vestibulo {
  private readonly raiz = this.el('#pantalla-equipo');
  private readonly cuerpo = this.el('#equipo-cuerpo');
  private readonly titulo = this.el('#equipo-titulo');
  private readonly error = this.el('#equipo-error');
  private ocupado = false;
  /** Código de una invitación recibida por enlace (?codigo=). */
  private codigoPendiente = new URLSearchParams(location.search).get('codigo')?.toUpperCase() ?? '';

  constructor(
    readonly api: Api,
    private readonly alEntrar: (c: Conexion, b: Bienvenida) => void,
    private readonly alVolver: () => void,
    /** Salir a la ciudad (fase 4). */
    private readonly alCiudad: () => Promise<void> = async () => {},
    /** Fase 5: ir a trabajar al restaurante que te contrató. */
    private readonly alTrabajar: (restauranteId: string) => Promise<void> = async () => {},
  ) {
    this.el('#equipo-volver').addEventListener('click', () => {
      this.cerrar();
      this.alVolver();
    });
    this.raiz.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target as HTMLFormElement;
      const datos = Object.fromEntries(new FormData(f)) as Record<string, string>;
      const boton = (e as SubmitEvent).submitter as HTMLButtonElement | null;
      void this.enviar(f.dataset.form!, boton?.value ?? '', datos);
    });
    this.raiz.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-entrar], [data-salir-cuenta], [data-ciudad], [data-trabajar]');
      if (!b || b.disabled) return;
      if (b.dataset.ciudad) void this.salirACiudad(b);
      else if (b.dataset.trabajar) {
        b.disabled = true;
        this.alTrabajar(b.dataset.trabajar).then(
          () => this.cerrar(),
          (err: Error) => {
            b.disabled = false;
            this.mostrarError(err.message);
          },
        );
      }
      else if (b.dataset.entrar) void this.entrarEn(b.dataset.entrar);
      else {
        this.api.salir();
        void this.dibujar();
      }
    });
  }

  /** Hay una invitación en el enlace: conviene abrir esta pantalla al empezar. */
  get hayInvitacion(): boolean {
    return this.codigoPendiente !== '';
  }

  get abierto(): boolean {
    return !this.raiz.hidden;
  }

  async abrir(): Promise<void> {
    this.raiz.hidden = false;
    await this.dibujar();
  }

  cerrar(): void {
    this.raiz.hidden = true;
  }

  private mostrarError(texto: string): void {
    this.error.textContent = texto;
    this.error.hidden = texto === '';
  }

  private async dibujar(): Promise<void> {
    this.mostrarError('');
    const sesion = this.api.sesion;
    if (!sesion) {
      this.titulo.textContent = 'Entra con tu cuenta';
      this.cuerpo.innerHTML = `
        <form data-form="cuenta" class="form-equipo" autocomplete="on">
          <label>Nombre <input name="nombre" required minlength="3" maxlength="16" autocomplete="username" /></label>
          <label>Contraseña <input name="contrasena" type="password" required minlength="4" autocomplete="current-password" /></label>
          <div class="fila-botones">
            <button type="submit" value="entrar" class="boton-principal">Entrar</button>
            <button type="submit" value="registro" class="boton-secundario">Crear cuenta</button>
          </div>
        </form>
        ${this.codigoPendiente ? `<p class="equipo-nota">Te han invitado con el código <b>${this.codigoPendiente}</b>: entra o crea tu cuenta y te unirás al equipo.</p>` : ''}
        <p class="equipo-nota">La cuenta vive en este servidor (tu red local o el de internet). Nada sale de él.</p>`;
      return;
    }
    if (this.codigoPendiente) {
      const codigo = this.codigoPendiente;
      this.codigoPendiente = '';
      await this.enviar('unirse', '', { codigo });
      return;
    }
    this.titulo.textContent = `Hola, ${sesion.nombre}`;
    this.cuerpo.innerHTML = '<p class="equipo-nota">Cargando tus restaurantes…</p>';
    let lista: ResumenRestaurante[] = [];
    let trabajo: Awaited<ReturnType<Api['yo']>>['trabajo'] = null;
    try {
      const yo = await this.api.yo();
      lista = yo.restaurantes;
      trabajo = yo.trabajo ?? null;
    } catch (e) {
      if (!this.api.sesion) return this.dibujar();
      this.mostrarError((e as Error).message);
    }
    const filas = lista
      .map(
        (r) => `<li>
          <div class="plato-info"><strong>${escapar(r.nombre)}</strong>
            <span class="detalle">${r.quebrado ? 'En quiebra' : `Día ${r.dia} · ${r.caja} €`} · ${r.socios.map(escapar).join(', ')}</span>
            <small>Código <b>${r.codigo}</b>${r.conectados ? ` · ${r.conectados} dentro ahora` : ''}</small></div>
          <button type="button" data-entrar="${r.id}" ${r.quebrado ? 'disabled' : ''}>Entrar</button></li>`,
      )
      .join('');
    this.cuerpo.innerHTML = `
      <button type="button" class="boton-principal boton-ciudad" data-ciudad="1">🏙️ Salir a la ciudad <small>pasea, come en otros restaurantes o trabaja un turno</small></button>
      ${
        trabajo
          ? `<h3>Donde trabajas</h3><ul class="lista-menu lista-gestion"><li><div class="plato-info"><strong>${escapar(trabajo.restaurante)}</strong>
              <span class="detalle">${escapar(trabajo.rol)} · ${trabajo.salario} € al día · ${trabajo.dias} día${trabajo.dias === 1 ? '' : 's'} cobrado${trabajo.dias === 1 ? '' : 's'}</span></div>
              <button type="button" data-trabajar="${trabajo.restauranteId}">Ir a trabajar</button></li></ul>`
          : ''
      }
      <h3>Tus restaurantes</h3>
      <ul class="lista-menu lista-gestion">${filas || '<li class="vacio">Aún no tienes ninguno: crea uno o únete con un código.</li>'}</ul>
      <div class="formularios-equipo">
        <form data-form="crear" class="form-equipo">
          <label>Nuevo restaurante <input name="nombre" required minlength="2" maxlength="28" placeholder="La Esquina" /></label>
          <button type="submit" class="boton-principal">Crear</button>
        </form>
        <form data-form="unirse" class="form-equipo">
          <label>Código de invitación <input name="codigo" required minlength="6" maxlength="6" placeholder="ABC234" autocapitalize="characters" /></label>
          <button type="submit" class="boton-principal">Unirme</button>
        </form>
      </div>
      <p class="equipo-nota">Hasta 4 socios por restaurante: comparten caja, local y progreso. <button type="button" class="boton-texto" data-salir-cuenta="1">Cerrar sesión</button></p>`;
  }

  private async enviar(form: string, boton: string, datos: Record<string, string>): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    this.mostrarError('');
    try {
      if (form === 'cuenta') {
        if (boton === 'registro') await this.api.registrar(datos.nombre, datos.contrasena);
        else await this.api.entrar(datos.nombre, datos.contrasena);
        this.ocupado = false;
        await this.dibujar();
      } else if (form === 'crear') {
        const r = await this.api.crear(datos.nombre);
        this.ocupado = false;
        await this.entrarEn(r.id);
      } else if (form === 'unirse') {
        const r = await this.api.unirse(datos.codigo);
        this.ocupado = false;
        await this.entrarEn(r.id);
      }
    } catch (e) {
      this.mostrarError((e as Error).message);
      if (form === 'unirse' && !this.cuerpo.querySelector('[data-form="unirse"]')) void this.dibujar().then(() => this.mostrarError((e as Error).message));
    } finally {
      this.ocupado = false;
    }
  }

  private async salirACiudad(b: HTMLButtonElement): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    b.disabled = true;
    this.mostrarError('');
    try {
      await this.alCiudad();
      this.cerrar();
    } catch (e) {
      this.mostrarError((e as Error).message);
    } finally {
      this.ocupado = false;
      b.disabled = false;
    }
  }

  private async entrarEn(id: string): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    this.mostrarError('');
    const conexion = new Conexion(this.api);
    try {
      const b = await conexion.conectar(id);
      this.cerrar();
      this.alEntrar(conexion, b);
    } catch (e) {
      this.mostrarError((e as Error).message);
    } finally {
      this.ocupado = false;
    }
  }

  private el(selector: string): HTMLElement {
    const e = document.querySelector<HTMLElement>(selector);
    if (!e) throw new Error(`Falta el elemento de la interfaz: ${selector}`);
    return e;
  }
}

export function escapar(t: string): string {
  return t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
