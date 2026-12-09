# Fogones Online (`cokking`)

Juego web de restaurante multijugador: cocina en tiempo real, gestión del local y una ciudad compartida con otros jugadores. El diseño completo está en [`docs/GDD-Fogones-Online.pdf`](docs/GDD-Fogones-Online.pdf).

## Estado: Fase 0 – prototipo de cocina

![Servicio en marcha](docs/capturas/fase0-servicio.png)

Un chef, un local pequeño con 3 mesas, 2 recetas (ensalada y hamburguesa) y clientes bot con paciencia. Una jornada dura 4 minutos y termina con un resumen de clientes atendidos y perdidos, ingresos, propinas y reseñas. Diseño de la fase: [`docs/fase-0-diseno.md`](docs/fase-0-diseno.md).

| Tecla | Acción |
|---|---|
| WASD / flechas | Moverse |
| E | Coger, soltar, combinar, tomar pedido, servir, cobrar |
| Espacio (mantener) | Cortar, fregar, apagar fuego con el extintor |
| Shift | Correr |
| R | Girar la cámara 90° |
| Rueda | Zoom (3 niveles) |

En móvil hay joystick y botones **Coger** y **Usar**.

## Desarrollo

```bash
cd client
npm install
npm run dev        # http://127.0.0.1:5188  (añade ?debug para ajustar valores en vivo)
npm run test:sim   # reglas de la simulación (Vitest)
npm run build      # tipos + build de producción
npx playwright test --trace off   # pruebas en navegador (partida real con teclado)
```

Si el navegador de Playwright ya está instalado en otra ruta, pásala con `PW_CHROMIUM_PATH=/ruta/a/chrome`.

### Estructura de `client/src`

- `config/balance.json`, `config/layout.json`: todos los valores de equilibrio y el plano del local. Se ajustan sin tocar código.
- `sim/`: reglas del juego en TypeScript puro, sin Three.js (estaciones, recetas, clientes, calidad, reseñas). El servidor autoritativo de la fase 3 podrá reutilizarlas.
- `render/`: modelos low-poly procedurales (cocina, ingredientes, chef, clientes).
- `ui/`: HUD, tickets de pedido y etiquetas sobre el mundo.
- `game/Game.ts`: une entrada, simulación, vista y audio.

## Skills

El repo trae 108 skills de Claude Code de Three.js y desarrollo de juegos en `.claude/skills/`. Las fuentes y licencias están en `.claude/skills-licenses/`.
