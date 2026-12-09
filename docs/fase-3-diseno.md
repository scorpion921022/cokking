# Fase 3 · Multijugador cooperativo

Objetivo (GDD sección 17): varios jugadores cocinan juntos en **el mismo restaurante**, con caja, local y progreso compartidos, y el juego funciona igual en una red local sin internet que publicado en Render.

## Qué se puede hacer

- **Cuentas**: nombre (3–16 letras, números, `_` o `-`) y contraseña. Viven en el servidor (en tu red o en internet); no hay servicios externos.
- **Restaurantes en equipo**: cada cuenta crea hasta 3. Cada restaurante tiene un **código de invitación** de 6 letras (sin 0/O/1/I/L para no confundirse) y admite **hasta 4 socios**.
- **Invitar**: botón *Invitar* en la placa del equipo (copia un enlace `?codigo=XXXXXX`), o dictar el código. Quien abre el enlace entra o crea su cuenta y se une directamente.
- **Jugar juntos**: todos ven a los demás chefs con su nombre y su color, lo que llevan en las manos y lo que hacen. Cualquiera puede abrir el restaurante, comprar en el mercado, cambiar el menú, contratar, editar el local o pasar al día siguiente; la caja es una sola.
- **Cortes de conexión**: el chef se queda quieto 60 s esperando; el cliente reconecta solo (aviso rojo mientras tanto). Si alguien se va del todo, lo que llevaba en las manos se pierde.
- El modo **un jugador** sigue igual (guardado en el navegador); *Jugar en equipo* solo aparece si el juego lo sirve el servidor de Fogones.

## Arquitectura

```
navegador ──HTTP /api──▶ servidor Node (express)  ── cuentas, restaurantes, códigos
          ──WebSocket──▶ Colyseus: sala "restaurante" (una por restaurante, filtrada por id)
                           └─ Sala (client/src/sim/Sala.ts): Partida + Restaurant autoritativos a 20 Hz
```

- **Servidor autoritativo** (GDD sección 15). La sala ejecuta exactamente las mismas reglas que el modo un jugador (`client/src/sim`), sin copiar código: el servidor las importa con `tsx`.
- **Intenciones, no estado**: el cliente envía `mover` (posición predicha, ~20 por segundo), `interactuar`, `tomarDe`, `usar` (mantener Espacio), `abrir`, `siguienteDia` y `gestion` (las mismas acciones del panel, `sim/Gestion.ts`). El servidor comprueba el alcance (1,8 m) y limita la posición al local.
- **Instantáneas por secciones** (`sala`, `partida`, `jornada`, `estaciones`, `mesas`, `clientes`, `bots`, `jugadores`): solo se envía lo que cambió desde el último paso. Los eventos (sonidos y avisos) llevan su autor (`de`), así no oyes el cuchillo del otro ni ves sus avisos de "Acércate más".
- **Espejo en el cliente** (`sim/Espejo.ts`): la partida y la jornada locales se rellenan con las instantáneas y no avanzan solas; la vista, el HUD y el panel leen lo mismo que en solitario. Tu movimiento se predice en local (sin retardo); los demás chefs se suavizan entre instantáneas.
- **Persistencia**: ficheros JSON en `DATA_DIR` (escritura atómica). Contraseñas con `scrypt` y sal; sesiones con token. Se guarda al cerrar cada día, cada minuto en la preparación y cuando se va el último socio. A mitad de servicio no se guarda (como en solitario).

### Diferencias con el GDD

| GDD | Aquí | Por qué |
|---|---|---|
| PostgreSQL + Redis | Ficheros JSON en disco | Requisito: un solo proceso Node en la LAN, sin internet ni servicios aparte. La capa `Almacen.ts` es pequeña: se puede cambiar a SQLite/PostgreSQL sin tocar el juego. |
| Login con proveedores | Nombre + contraseña local | Sin cuentas externas en la LAN. |

## Cómo jugar en tu red local (sin internet)

```bash
cd client && npm install && cd ../server && npm install   # una vez, con internet
cd server && npm run lan     # compila el juego y arranca el servidor en el puerto 2567
```

La consola muestra las direcciones: cada jugador abre `http://IP-del-servidor:2567` en su navegador (PC o móvil en la misma wifi). Los datos se guardan en `server/datos/`.

Variables: `PORT` (2567), `HOST` (0.0.0.0), `DATA_DIR` (server/datos), `CLIENT_DIR` (client/dist).

En desarrollo: `npm run dev` en `server/` y `npm run dev` en `client/`, y se abre `http://127.0.0.1:5188/?servidor=http://127.0.0.1:2567` (sin `?servidor=` el cliente de Vite juega solo en modo un jugador).

## Publicarlo en Render

`render.yaml` define un único servicio web de Node: compila el cliente, instala el servidor y arranca `npm start` en `server/`. En el plan gratuito el servicio se duerme tras ~15 minutos sin visitas y **el disco no es persistente** (las cuentas se pierden al redesplegar); para conservarlas hace falta un disco de pago montado y `DATA_DIR` apuntando a él.

## Pruebas

- `client/src/sim/Sala.test.ts`: dos socios cocinan una ensalada y comparten caja; alcance y avisos con autor; gestión con un solo dinero; reconexión conservando el chef; cierre y día siguiente; instantáneas por diferencias y espejo.
- `server/test/servidor.test.ts`: registro y entrada; dos socios en la misma sala (un intruso sin invitación no entra, el código vale en minúsculas, el plato de uno lo ve el otro, gestión y `/api/yo`).
- `client/tests/equipo.spec.ts` (Playwright): dos navegadores; crear, unirse con código, ver al otro chef y lo que lleva, compra con caja común, abrir el restaurante y salir. Arranca su propio servidor en el puerto 2568 con datos temporales.
