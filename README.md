# Fogones Online (`cokking`)

Juego web de restaurante multijugador: cocina en tiempo real, gestión del local y una ciudad compartida con otros jugadores. El diseño completo está en [`docs/GDD-Fogones-Online.pdf`](docs/GDD-Fogones-Online.pdf).

## Estado: Fase 1 – un jugador completo

![Servicio en marcha](docs/capturas/fase1-servicio.png)

Una partida de varios días con economía. Cada día tiene **preparación** (2 min para comprar en el mercado, elegir el menú y fijar precios; se puede abrir antes), **servicio** (4 min de clientes) y **cierre** con el balance: ventas, propinas, compras, alquiler, luz y desperdicio. La partida se guarda en el navegador al cerrar cada día.

- **8 recetas**: ensalada, sándwich, hamburguesa, hamburguesa con queso, papas fritas, tostones, espaguetis y arroz con frijoles. Plancha, freidora, olla y tabla de cortar.
- **Mercado**: paquetes de 5 unidades con precio que varía cada día; los frescos caducan en 2–4 días y lo caducado se tira. Durante el servicio se puede pedir con un 40 % de recargo.
- **Menú y precios**: cada plato del menú se puede encarecer o abaratar (±30 %). Más caro deja más dinero, pero los clientes lo exigen en la reseña.
- **Clientes**: normales, oficinistas con prisa (día 2), parejas que piden dos platos (día 3) y gourmets exigentes que pagan más (día 4, con 3,5★).
- **Reputación**: media de las últimas 20 reseñas; con más estrellas llega más gente, y cada día la gente es algo menos paciente.
- **Quiebra**: tres cierres seguidos con la caja en negativo, o reputación por debajo de 1,5★.

Diseño de la fase: [`docs/fase-1-diseno.md`](docs/fase-1-diseno.md) (la fase 0 está en [`docs/fase-0-diseno.md`](docs/fase-0-diseno.md)).

| Tecla | Acción |
|---|---|
| WASD / flechas | Moverse |
| E | Coger, soltar, combinar, tomar pedido, servir, cobrar |
| 1–4 | Elegir ingrediente en neveras, cajón y despensa |
| Espacio (mantener) | Cortar, fregar, apagar fuego con el extintor |
| Tab | Mercado y menú del día |
| Shift | Correr |
| R | Girar la cámara 90° |
| Rueda | Zoom (3 niveles) |

En móvil hay joystick, botones **Coger** y **Usar**, y botones para elegir ingrediente y abrir el mercado.

| Mercado | Menú del día | Cierre |
|---|---|---|
| ![Mercado](docs/capturas/fase1-mercado.png) | ![Menú](docs/capturas/fase1-menu.png) | ![Cierre del día](docs/capturas/fase1-cierre.png) |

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
