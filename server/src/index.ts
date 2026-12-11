import { networkInterfaces } from 'node:os';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearServidor } from './servidor';

/**
 * Servidor de Fogones Online. Un solo proceso Node que sirve el juego compilado,
 * la API de cuentas y restaurantes y las salas en tiempo real (Colyseus), todo
 * en el mismo puerto. Funciona sin internet en una red local y también en Render.
 *
 *   PORT        puerto (por defecto 2567; Render lo pone solo)
 *   HOST        interfaz (por defecto 0.0.0.0: toda la red local)
 *   DATA_DIR    carpeta de datos (por defecto server/datos)
 *   CLIENT_DIR  juego compilado (por defecto client/dist)
 *   TRUST_PROXY 1 si va detrás de un proxy (en Render se activa solo)
 *   FOGONES_ADMIN  cuentas de moderación separadas por comas (ven las denuncias)
 */
const aqui = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 2567);
const dataDir = resolve(process.env.DATA_DIR ?? join(aqui, '..', 'datos'));
const clientDir = resolve(process.env.CLIENT_DIR ?? join(aqui, '..', '..', 'client', 'dist'));

await crearServidor({
  port,
  host: process.env.HOST ?? '0.0.0.0',
  dataDir,
  clientDir,
  confiarProxy: process.env.TRUST_PROXY === '1' || Boolean(process.env.RENDER),
  admins: (process.env.FOGONES_ADMIN ?? '').split(','),
});

const ips = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => i!.address);
console.log(`Fogones Online escuchando en el puerto ${port}`);
console.log(`  En este equipo:   http://localhost:${port}`);
for (const ip of ips) console.log(`  En la red local:  http://${ip}:${port}`);
console.log(`  Datos en ${dataDir}`);
if (!existsSync(clientDir)) console.log(`  (no encuentro el juego compilado en ${clientDir}: cd client && npm run build)`);
