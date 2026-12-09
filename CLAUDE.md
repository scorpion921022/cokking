# Fogones Online (repo `cokking`)

Juego web de restaurante multijugador: cocina en tiempo real + tycoon + ciudad compartida.
Documento de diseño completo: `docs/GDD-Fogones-Online.pdf`. Es la fuente de verdad para mecánicas, economía y la hoja de ruta por fases.

## Stack
- Cliente: Three.js (3D low-poly, cámara isométrica ~45°) + TypeScript + Vite.
- Servidor (desde la fase 3): Node.js + Colyseus, servidor autoritativo; PostgreSQL + Redis.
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
- Estado actual: fase 2 (gestión: licencias, bebidas, personal bot, mejoras, ambiente, ampliación) terminada. Siguiente: fase 3 (multijugador cooperativo) según el GDD.
- El personal bot vive en `src/sim/Personal.ts` y actúa con las mismas llamadas que el chef (`Restaurant.como(actor, ...)`).
- Para pruebas en navegador sin tocar la partida guardada, abre la página con `?pruebas`; los hooks están en `window.__THREE_GAME_TEST_HOOKS__` (setState: inicio, preparacion, active-play, servicio, gestion, menu, licencias, personal, local, complete).

## Convenciones
- Textos del juego y documentación en español.
- Se construye por fases jugables (sección 17 del GDD): no se pasa a la siguiente sin probar la anterior.
