import { existsSync } from 'node:fs';
import { Server, WebSocketTransport, matchMaker } from 'colyseus';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Almacen, ErrorJuego, MAX_SOCIOS, type FichaRestaurante } from './Almacen';
import { EMPLEO, NOMBRE_ROL } from '../../client/src/sim/Empleo';
import { calcularRankings } from '../../client/src/sim/Rankings';
import { CIUDAD, cargarPartida, partidaNueva } from './juego';
import { fichaPublica } from './publico';
import { SalaCiudad } from './SalaCiudad';
import { SalaJuego } from './SalaJuego';
import { SalaRestaurante } from './SalaRestaurante';
import { SalaTrabajo } from './SalaTrabajo';

/** Juego compilado, API de cuentas y restaurantes y salas Colyseus en un solo puerto. */
export type OpcionesServidor = {
  port: number;
  host: string;
  dataDir: string;
  clientDir: string;
  /** Detrás de un proxy (Render): la IP del jugador llega en X-Forwarded-For. */
  confiarProxy?: boolean;
  /** Cuentas con acceso a la moderación (denuncias). */
  admins?: string[];
};

/** Red del jugador para el antiabuso; null si juega en el propio equipo del servidor. */
function redDe(req: Request): string | null {
  const ip = String(req.ip ?? '').replace(/^::ffff:/, '');
  if (!ip || ip === '::1' || ip.startsWith('127.')) return null;
  return ip;
}

/** Arranca el servidor (juego, API y salas) y lo devuelve ya escuchando. */
export async function crearServidor(o: OpcionesServidor): Promise<{ server: Server; almacen: Almacen }> {
  const almacen = new Almacen(o.dataDir, CIUDAD.carteraInicial);
  SalaJuego.almacen = almacen;
  SalaCiudad.almacen = almacen;
  const CLIENT_DIR = o.clientDir;
  const admins = new Set((o.admins ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean));
  const esAdmin = (cuenta: string | null) => Boolean(cuenta && admins.has(cuenta.toLowerCase()));

  function token(req: Request): string | undefined {
    const h = req.headers.authorization ?? '';
    return h.startsWith('Bearer ') ? h.slice(7) : undefined;
  }

  /** Restaurantes de una cuenta, con quién está dentro ahora. */
  async function resumenRestaurantes(cuenta: string) {
    const salas = await matchMaker.query({ name: 'restaurante' });
    return almacen.deCuenta(cuenta).map((r) => {
      const estado = JSON.parse(r.partida) as { dia: number; caja: number; quebrado: boolean };
      const sala = salas.find((s) => s.metadata?.restauranteId === r.id);
      return {
        id: r.id,
        nombre: r.nombre,
        dueno: r.dueno,
        socios: r.socios,
        codigo: r.codigo,
        dia: estado.dia,
        caja: Math.round(estado.caja),
        quebrado: estado.quebrado,
        conectados: sala?.clients ?? 0,
      };
    });
  }

  function api(app: express.Application): void {
    if (o.confiarProxy) app.set('trust proxy', true);
    app.use(express.json({ limit: '16kb' }));
    // El cliente de desarrollo (Vite, otro puerto) llama a la API: se permite cualquier origen,
    // la API no usa cookies (el token va en la cabecera).
    app.use('/api', (req: Request, res: Response, next: NextFunction) => {
      res.header('Access-Control-Allow-Origin', '*');
      res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
      next();
    });

    const ruta =
      (fn: (req: Request, cuenta: string | null) => unknown | Promise<unknown>, conSesion = true) =>
      async (req: Request, res: Response) => {
        try {
          const cuenta = almacen.cuentaDe(token(req));
          if (conSesion && !cuenta) {
            res.status(401).json({ error: 'Inicia sesión otra vez' });
            return;
          }
          if (cuenta) almacen.anotarConexion(cuenta, redDe(req));
          res.json(await fn(req, cuenta));
        } catch (e) {
          if (e instanceof ErrorJuego) res.status(400).json({ error: e.message });
          else {
            console.error(e);
            res.status(500).json({ error: 'Error del servidor' });
          }
        }
      };

    app.get('/api/estado', ruta(() => ({ ok: true, juego: 'Fogones Online', maxSocios: MAX_SOCIOS }), false));
    app.post('/api/registro', ruta((req) => almacen.registrar(req.body?.nombre, req.body?.contrasena, redDe(req)), false));
    app.post(
      '/api/entrar',
      ruta((req) => {
        const r = almacen.entrar(req.body?.nombre, req.body?.contrasena);
        almacen.anotarConexion(r.nombre, redDe(req));
        return r;
      }, false),
    );
    app.get(
      '/api/yo',
      ruta(async (_req, cuenta) => {
        const perfil = almacen.perfil(cuenta!);
        const t = almacen.trabajoDe(cuenta!);
        return {
          ...perfil,
          inspirado: perfil.inspiradoHasta > Date.now(),
          admin: esAdmin(cuenta),
          silenciada: almacen.silenciada(cuenta!),
          restaurantes: await resumenRestaurantes(cuenta!),
          trabajo: t ? { restauranteId: t.restaurante.id, restaurante: t.restaurante.nombre, ...t.contrato } : null,
        };
      }),
    );
    // Fase 4: ficha pública de un restaurante (cartel, carta y reseñas) para verla desde la ciudad.
    app.get(
      '/api/restaurantes/:id/ficha',
      ruta(async (req) => {
        const f = almacen.restaurante(String(req.params.id));
        if (!f) throw new ErrorJuego('Ese restaurante no existe');
        const salas = await matchMaker.query({ name: 'restaurante' });
        const viva = salas.find((s) => s.metadata?.restauranteId === f.id);
        const seBusca = almacen.ofertasDe(f.id).filter((o) => !o.a).map((o) => o.rol);
        return fichaPublica(f, viva?.metadata?.estado as string | undefined, { seBusca, empleador: almacen.empleador(f) });
      }),
    );
    // Reabrir tras la quiebra pagando con la cartera (GDD sección 13).
    app.post(
      '/api/restaurantes/:id/reabrir',
      ruta(async (req, cuenta) => {
        const f = almacen.restaurante(String(req.params.id));
        if (!f || !almacen.esSocio(f, cuenta!)) throw new ErrorJuego('No eres socio de ese restaurante');
        const p = cargarPartida(f.partida);
        if (!p.estado.quebrado) throw new ErrorJuego('El restaurante no está en quiebra');
        const salas = await matchMaker.query({ name: 'restaurante' });
        if (salas.some((s) => s.metadata?.restauranteId === f.id)) throw new ErrorJuego('Sal del restaurante antes de reabrirlo');
        const { aporte, reputacion } = CIUDAD.reapertura;
        if (almacen.perfil(cuenta!).cartera < aporte) throw new ErrorJuego(`Hacen falta ${aporte} € en tu cartera: trabaja un turno en la ciudad`);
        almacen.moverCartera(cuenta!, -aporte);
        p.reabrir(aporte, reputacion);
        f.partida = p.serializar();
        almacen.guardar(f);
        almacen.contar(cuenta!, (c) => ({ ...c, reaperturas: (c.reaperturas ?? 0) + 1 }));
        return { ok: true, cartera: almacen.perfil(cuenta!).cartera };
      }),
    );
    app.post(
      '/api/restaurantes',
      ruta((req, cuenta) => {
        const r = almacen.crear(cuenta!, req.body?.nombre, partidaNueva().serializar());
        return { id: r.id, codigo: r.codigo };
      }),
    );
    // Presencia e invitaciones a socio dentro del juego. El cliente pregunta cada pocos segundos.
    app.get(
      '/api/avisos',
      ruta((_req, cuenta) => {
        almacen.visto(cuenta!);
        return almacen.avisosDe(cuenta!);
      }),
    );
    // Fase 7: logros de la cuenta con su progreso.
    app.get(
      '/api/logros',
      ruta((_req, cuenta) => ({ logros: almacen.logrosDe(cuenta!) })),
    );
    // Fase 7: rankings semanales de la ciudad.
    app.get(
      '/api/rankings',
      ruta(() =>
        calcularRankings(
          almacen.todos().map((f) => {
            const p = cargarPartida(f.partida);
            return { id: f.id, nombre: f.nombre, reputacion: p.reputacion, quebrado: !!p.estado.quebrado, historial: f.historial ?? [] };
          }),
          Date.now(),
        ),
      ),
    );
    app.get(
      '/api/conectados',
      ruta((_req, cuenta) => {
        almacen.visto(cuenta!);
        return { conectados: almacen.conectados().filter((n) => n.toLowerCase() !== cuenta!.toLowerCase()) };
      }),
    );
    app.post(
      '/api/invitar',
      ruta((req, cuenta) => {
        const inv = almacen.invitar(cuenta!, String(req.body?.restauranteId ?? ''), String(req.body?.a ?? ''));
        return { ok: true, a: inv.a };
      }),
    );
    app.post(
      '/api/invitaciones/:id',
      ruta((req, cuenta) => {
        const r = almacen.responder(cuenta!, String(req.params.id), Boolean(req.body?.aceptar));
        return r ? { id: r.id, nombre: r.nombre } : { ok: true };
      }),
    );
    // -------------------------------------------------------------------------
    // Fase 5: empleo entre jugadores (tablón, ofertas, contratos y valoraciones)

    const SOCIO = (req: Request, cuenta: string): FichaRestaurante => {
      const f = almacen.restaurante(String(req.params.id));
      if (!f || !almacen.esSocio(f, cuenta)) throw new ErrorJuego('No eres socio de ese restaurante');
      return f;
    };
    /** La sala viva de un restaurante (si alguien está dentro). */
    async function salaViva(id: string): Promise<SalaRestaurante | null> {
      const salas = await matchMaker.query({ name: 'restaurante' });
      const s = salas.find((x) => x.metadata?.restauranteId === id);
      return s ? ((matchMaker.getLocalRoomById(s.roomId) as SalaRestaurante | undefined) ?? null) : null;
    }

    app.get(
      '/api/empleo',
      ruta((_req, cuenta) => {
        almacen.visto(cuenta!);
        const t = almacen.trabajoDe(cuenta!);
        return {
          perfil: almacen.perfilEmpleo(cuenta!),
          trabajo: t ? { restauranteId: t.restaurante.id, restaurante: t.restaurante.nombre, parcela: t.restaurante.parcela ?? null, ...t.contrato } : null,
          ofertas: almacen.avisosDe(cuenta!).ofertas,
          tablon: almacen.ofertasPublicas().filter((o) => !almacen.deCuenta(cuenta!).some((r) => r.id === o.restauranteId)),
          roles: EMPLEO.roles.map((id) => ({ id, nombre: NOMBRE_ROL[id], minimo: EMPLEO.salarioMinimo[id] })),
          presenciaMinima: EMPLEO.presenciaMinima,
        };
      }),
    );
    app.post(
      '/api/empleo/buscar',
      ruta((req, cuenta) => {
        almacen.buscarTrabajo(cuenta!, Boolean(req.body?.si));
        return { ok: true, buscaTrabajo: Boolean(req.body?.si) };
      }),
    );
    app.post(
      '/api/empleo/renunciar',
      ruta(async (_req, cuenta) => {
        const t = almacen.trabajoDe(cuenta!);
        if (!t) throw new ErrorJuego('No trabajas en ningún restaurante');
        (await salaViva(t.restaurante.id))?.echar(cuenta!, `Has dejado tu trabajo en ${t.restaurante.nombre}`);
        almacen.terminarContrato(t.restaurante.id, cuenta!, 'renuncia');
        return { ok: true };
      }),
    );
    app.get(
      '/api/restaurantes/:id/empleo',
      ruta(async (req, cuenta) => {
        const f = SOCIO(req, cuenta!);
        const sala = await salaViva(f.id);
        const dentro = new Set(sala ? [...sala.cuentasDentro()].map((c) => c.toLowerCase()) : []);
        return {
          empleados: (f.empleados ?? []).map((c) => ({ ...c, dentro: dentro.has(c.cuenta.toLowerCase()), perfil: almacen.perfilEmpleo(c.cuenta) })),
          candidatos: almacen.buscadores(f),
          ofertas: almacen.ofertasDe(f.id),
          empleador: almacen.empleador(f),
          roles: EMPLEO.roles.map((id) => ({ id, nombre: NOMBRE_ROL[id], minimo: EMPLEO.salarioMinimo[id] })),
          max: EMPLEO.maxEmpleadosPorRestaurante,
          presenciaMinima: EMPLEO.presenciaMinima,
        };
      }),
    );
    app.post(
      '/api/restaurantes/:id/ofertas',
      ruta((req, cuenta) => {
        const f = SOCIO(req, cuenta!);
        const o = almacen.ofrecer(cuenta!, f.id, req.body?.rol, req.body?.salario, req.body?.a ? String(req.body.a) : null);
        return { ok: true, oferta: o };
      }),
    );
    app.post(
      '/api/restaurantes/:id/despedir',
      ruta(async (req, cuenta) => {
        const f = SOCIO(req, cuenta!);
        const contrato = almacen.contratoEn(f, String(req.body?.cuenta ?? ''));
        if (!contrato) throw new ErrorJuego('Ese jugador no trabaja aquí');
        const pagado = (await salaViva(f.id))?.despedir(contrato, `Te han despedido de ${f.nombre}`) ?? 0;
        almacen.terminarContrato(f.id, contrato.cuenta, 'despido', cuenta!);
        return { ok: true, pagado };
      }),
    );
    app.post(
      '/api/ofertas/:id/retirar',
      ruta((req, cuenta) => {
        almacen.retirarOferta(cuenta!, String(req.params.id));
        return { ok: true };
      }),
    );
    app.post(
      '/api/ofertas/:id',
      ruta((req, cuenta) => {
        const r = almacen.responderOferta(cuenta!, String(req.params.id), Boolean(req.body?.aceptar));
        return r ? { id: r.id, nombre: r.nombre, parcela: r.parcela ?? null } : { ok: true };
      }),
    );
    app.post(
      '/api/valoraciones/:id',
      ruta((req, cuenta) => {
        almacen.valorar(cuenta!, String(req.params.id), Number(req.body?.estrellas));
        return { ok: true };
      }),
    );
    app.post(
      '/api/unirse',
      ruta((req, cuenta) => {
        const r = almacen.unirse(cuenta!, req.body?.codigo);
        return { id: r.id, nombre: r.nombre };
      }),
    );

    // Fase 7 (antiabuso): denuncias de jugadores y moderación.
    app.post(
      '/api/reportar',
      ruta((req, cuenta) => {
        const r = almacen.reportar(cuenta!, req.body ?? {});
        return { ok: true, id: r.id };
      }),
    );
    app.get(
      '/api/moderacion',
      ruta((_req, cuenta) => {
        if (!esAdmin(cuenta)) throw new ErrorJuego('Solo la moderación puede ver esto');
        return { reportes: almacen.listaReportes() };
      }),
    );
    app.post(
      '/api/moderacion/:id',
      ruta((req, cuenta) => {
        if (!esAdmin(cuenta)) throw new ErrorJuego('Solo la moderación puede hacer esto');
        return almacen.moderar(String(req.params.id), req.body?.accion);
      }),
    );

    // El juego compilado (si existe): así basta un único puerto para todo.
    if (existsSync(CLIENT_DIR)) {
      app.use(express.static(CLIENT_DIR, { index: 'index.html' }));
    } else {
      app.get('/', (_req: Request, res: Response) => {
        res.type('text/plain').send('Servidor de Fogones Online en marcha. Compila el cliente (cd client && npm run build) para jugar desde aquí.');
      });
    }
  }

  const server = new Server({
    transport: new WebSocketTransport(),
    express: api,
    greet: false,
  });
  server.define('restaurante', SalaRestaurante).filterBy(['restauranteId']);
  server.define('trabajo', SalaTrabajo).filterBy(['trabajoId', 'cuenta']);
  server.define('ciudad', SalaCiudad);

  await server.listen(o.port, o.host);
    return { server, almacen };
}
