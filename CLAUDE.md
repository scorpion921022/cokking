# Fogones Online (repo `cokking`)

Juego web de restaurante multijugador: cocina en tiempo real + tycoon + ciudad compartida.
Documento de diseño completo: `docs/GDD-Fogones-Online.pdf`. Es la fuente de verdad para mecánicas, economía y la hoja de ruta por fases.

## Stack
- Cliente: Three.js (3D low-poly, cámara isométrica ~45°) + TypeScript + Vite.
- Servidor (`server/`, desde la fase 3): Node.js + Colyseus 0.18 + express, servidor autoritativo que importa las reglas de `client/src/sim` con `tsx`. Persistencia en ficheros JSON (no PostgreSQL + Redis: ver requisito LAN).
- Valores de equilibrio (precios, tiempos, paciencia, salarios) en archivos JSON de configuración, nunca hardcodeados.

## Skills
Hay 108 skills en `.claude/skills/` (ver `.claude/skills-licenses/README.md`). Úsalas:
- Empieza por `threejs-game-director` para planificar y repartir el trabajo en las demás.
- Cocina y bucle de juego: `build-game-cooking`, `threejs-gameplay-systems`, `threejs-game`.
- Cámara y personaje: `build-game-camera-controls`, `build-isometric-arpg`, `character-*`.
- UI/HUD: `threejs-game-ui-designer`, `design-glass-game-hud`.
- Rendimiento, pruebas y lanzamiento: `optimize-threejs-games`, `threejs-performance`, `test-playable-web-games`, `threejs-qa-release`, `ship-web-games`, `build-mobile-threejs-games`.

## Comandos (en `client/`)
- `npm run dev` · `npm run test:sim` · `npm run build` · `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --trace off`
- Las reglas viven en `src/sim` (sin Three.js) y tienen pruebas en `src/sim/Restaurant.test.ts`; cualquier cambio de reglas va con su prueba.
- Estado actual: fase 4 (ciudad compartida: sala `ciudad` a 10 Hz, parcelas con cartel, ficha pública, comer como cliente jugador, reseñas con evidencia, restaurantes de bots para trabajar, cartera, reabrir tras quiebra) terminada, ampliada con la *ciudad viva* (`docs/ciudad-viva-diseno.md`): multijugador obligatorio, salir por la puerta a la calle sin cerrar el restaurante (intención `calle` de `Sala.ts`, chef `fuera`), invitar socio desde el juego (`/api/invitar`, `/api/avisos`), ciudad en manzanas que crece y dobla la esquina, peatones/coches/palomas (`src/render/VidaCiudad.ts`). Fase 5 (economía entre jugadores, `docs/fase-5-diseno.md`) terminada: reglas en `src/sim/Empleo.ts` + `config/empleo.json`, rol `contratado` en `Sala.ts`, buzón persistente y contratos en `server/src/Almacen.ts`, interfaz en `src/ui/PanelEmpleo.ts`, e2e `tests/empleo.spec.ts`. Fase 6 (bar y coctelería, `docs/fase-6-diseno.md`) terminada: barra en `Partida.ts` (`comprarBarra`), cócteles en `src/sim/Bar.ts` + sección `bar` de `config/balance.json`, fase `noche` en `Restaurant.ts`, `planBartender` en `Personal.ts`, pruebas `Bar.test.ts`, e2e `tests/bar.spec.ts` (estados de prueba `bar`, `noche`, `barra`). Fase 7 (pulido y lanzamiento, `docs/fase-7-diseno.md`) terminada:
  - logros (`sim/Logros.ts` + `config/logros.json`) y rankings semanales (`sim/Rankings.ts`), en el panel `ui/PanelSocial.ts` con bandeja de avisos `ui/Bandeja.ts`;
  - tutorial (`sim/Tutorial.ts`, `ui/GuiaTutorial.ts`) y música procedural (`systems/Musica.ts`);
  - antiabuso (`sim/Antiabuso.ts` + `config/antiabuso.json`; en el servidor, redes por cuenta, denuncias y moderación con `FOGONES_ADMIN`, y parcelas dormidas en `Almacen.ts`);
  - e2e `tests/social.spec.ts`, `tests/tutorial.spec.ts` y `tests/movil-bar.spec.ts`.
- Ciudad: reglas en `src/sim/Ciudad.ts` (+ `config/ciudad.json`, pruebas en `Ciudad.test.ts`), vista `src/render/CiudadVista.ts`, control `src/game/ModoCiudad.ts`; salas del servidor `SalaCiudad`, `SalaRestaurante` (socios y visitantes) y `SalaTrabajo`. Las e2e son `tests/ciudad.spec.ts` y `tests/calle.spec.ts`.
- Multijugador: `src/sim/Sala.ts` (sala sin red, probada en `Sala.test.ts`), `src/sim/Espejo.ts` (cliente espejo), `src/net/Red.ts`; servidor en `server/` (`npm test`, `npm start`). La e2e `tests/equipo.spec.ts` levanta un servidor de pruebas en el puerto 2568.
- El personal bot vive en `src/sim/Personal.ts` y actúa con las mismas llamadas que el chef (`Restaurant.como(actor, ...)`).
- El juego es siempre en línea (en desarrollo, el cliente en el puerto 5188 busca el servidor en el 2567). `?pruebas` abre el banco de pruebas sin red (no es un modo de juego); los hooks están en `window.__THREE_GAME_TEST_HOOKS__` (setState: inicio, preparacion, active-play, servicio, gestion, menu, licencias, personal, local, edicion, complete, bar, noche, barra, tutorial; además `avisar(texto, tipo, guardar?)`).

## Requisito: red local sin internet
El juego debe poder jugarse en la red local del usuario con Node y **sin acceso a internet**:
- Nada de CDN, fuentes web, analítica ni servicios externos en tiempo de ejecución; todo se sirve desde el propio servidor Node (las fuentes caen a las del sistema).
- Fase 3 en adelante: un único proceso Node en la LAN que sirve el cliente compilado y el servidor de juego (Colyseus/WebSocket) en el mismo puerto, escuchando en `0.0.0.0`; los jugadores entran con `http://IP-del-servidor:puerto`.
- Persistencia local en disco (SQLite o ficheros JSON) en lugar de PostgreSQL + Redis del GDD, salvo que el usuario diga otra cosa; sin cuentas externas (login simple por nombre en la LAN).
- `npm install` se hace una vez con internet (en `client/` y `server/`); después todo funciona sin conexión. `npm run lan` en `server/` compila el cliente y sirve juego + multijugador en el puerto 2567.

## Convenciones
- Textos del juego y documentación en español.
- Se construye por fases jugables (sección 17 del GDD): no se pasa a la siguiente sin probar la anterior.
