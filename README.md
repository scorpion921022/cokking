# Fogones Online (`cokking`)

Juego web de restaurante multijugador: cocina en tiempo real, gestión del local y una ciudad compartida con otros jugadores. El diseño completo está en [`docs/GDD-Fogones-Online.pdf`](docs/GDD-Fogones-Online.pdf).

## Estado: Fase 2 – Gestión

![Servicio con camarero y ayudante](docs/capturas/fase2-servicio.png)

Sobre la partida de varios días de la fase 1, el restaurante ahora **crece**. Todo se gestiona en la preparación desde el panel `Tab`:

- **Licencias**: se empieza con ensalada y sándwich; comida rápida, pasta, criolla, refrescos, cerveza y vino se compran (algunas piden reputación).
- **Bebidas**: máquina de bebidas en la cocina (`1`–`5` para elegir); los clientes piden bebida con la comida.
- **Personal bot**: camarero, ayudante de cocina y friegaplatos con velocidad, destreza y salario diario. Trabajan solos con las mismas reglas que el chef.
- **Mejoras**: cuchillos, fogones, fregadero (hasta lavavajillas), neveras y mobiliario.
- **Ambiente**: plantas, cuadros, lámparas y música. Los clientes son más pacientes y generosos, y los gourmets lo exigen.
- **Ampliación**: el local mediano abre la pared al local de al lado con 4 mesas más.

Diseño: [`docs/fase-2-diseno.md`](docs/fase-2-diseno.md) · fases anteriores: [`fase-1`](docs/fase-1-diseno.md), [`fase-0`](docs/fase-0-diseno.md).

| Licencias | Personal | Local |
|---|---|---|
| ![Licencias](docs/capturas/fase2-licencias.png) | ![Personal](docs/capturas/fase2-personal.png) | ![Local](docs/capturas/fase2-local.png) |

![Comedor decorado](docs/capturas/fase2-decorado.png)

### Lo de la fase 1 (sigue igual)

Cada día tiene **preparación** (2 min), **servicio** (4 min) y **cierre** con el balance: ventas, propinas, compras, alquiler, salarios, luz y desperdicio. 10 recetas de comida y 5 bebidas; mercado con precios variables y caducidad; clientes normales, con prisa, parejas y gourmets; reputación y quiebra. La partida se guarda en el navegador al cerrar cada día.

| Tecla | Acción |
|---|---|
| WASD / flechas | Moverse |
| E | Coger, soltar, combinar, tomar pedido, servir, cobrar |
| 1–5 | Elegir ingrediente o bebida |
| Espacio (mantener) | Cortar, fregar, apagar fuego con el extintor |
| Tab | Gestión: mercado, menú, licencias, personal y local |
| Shift | Correr |
| R | Girar la cámara 90° |
| Rueda | Zoom (3 niveles) |

En móvil hay joystick, botones **Coger** y **Usar**, y botones para elegir ingrediente y abrir la gestión.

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
- `sim/`: reglas del juego en TypeScript puro, sin Three.js. `Restaurant.ts` es una jornada (estaciones, procesos de cocción, clientes, calidad, reseñas); `Partida.ts` encadena los días (caja, mercado, menú, gastos, reputación, quiebra, guardado); `Inventario.ts` es el stock por lotes con caducidad. El servidor autoritativo de la fase 3 podrá reutilizarlas.
- `render/`: modelos low-poly procedurales (cocina, ingredientes, chef, clientes).
- `ui/`: HUD, tickets de pedido, panel de mercado y menú, y etiquetas sobre el mundo.
- `game/Game.ts`: une entrada, simulación, vista y audio.

## Skills

El repo trae 108 skills de Claude Code de Three.js y desarrollo de juegos en `.claude/skills/`. Las fuentes y licencias están en `.claude/skills-licenses/`.
