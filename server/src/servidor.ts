import { existsSync } from 'node:fs';
import { Server, WebSocketTransport, matchMaker } from 'colyseus';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Almacen, ErrorJuego, MAX_SOCIOS } from './Almacen';
import { CIUDAD, cargarPartida, partidaNueva } from './juego';
import { fichaPublica } from './publico';
import { SalaCiudad } from './SalaCiudad';
import { SalaJuego } from './SalaJuego';
import { SalaRestaurante } from './SalaRestaurante';
import { SalaTrabajo } from './SalaTrabajo';

/** Juego compilado, API de cuentas y restaurantes y salas Colyseus en un solo puerto. */
export type OpcionesServidor = { port: number; host: string; dataDir: string; clientDir: string };

/** Arranca el servidor (juego, API y salas) y lo devuelve ya escuchando. */
export async function crearServidor(o: OpcionesServidor): Promise<{ server: Server; almacen: Almacen }> {
  const almacen = new Almacen(o.dataDir, CIUDAD.carteraInicial);
  SalaJuego.almacen = almacen;
  SalaCiudad.almacen = almacen;
  const CLIENT_DIR = o.clientDir;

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
    app.post('/api/registro', ruta((req) => almacen.registrar(req.body?.nombre, req.body?.contrasena), false));
    app.post('/api/entrar', ruta((req) => almacen.entrar(req.body?.nombre, req.body?.contrasena), false));
    app.get(
      '/api/yo',
      ruta(async (_req, cuenta) => {
        const perfil = almacen.perfil(cuenta!);
        return { ...perfil, inspirado: perfil.inspiradoHasta > Date.now(), restaurantes: await resumenRestaurantes(cuenta!) };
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
        return fichaPublica(f, viva?.metadata?.estado as string | undefined);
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
        return { invitaciones: almacen.invitacionesDe(cuenta!) };
      }),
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
    app.post(
      '/api/unirse',
      ruta((req, cuenta) => {
        const r = almacen.unirse(cuenta!, req.body?.codigo);
        return { id: r.id, nombre: r.nombre };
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
