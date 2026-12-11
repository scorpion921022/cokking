# Fogones Online (`cokking`)

Juego web de restaurante multijugador: cocina en tiempo real, gestión del local y una ciudad compartida con otros jugadores. El diseño completo está en [`docs/GDD-Fogones-Online.pdf`](docs/GDD-Fogones-Online.pdf).

## Estado: Fase 7 – Pulido y lanzamiento

![Logros](docs/capturas/fase7-social.png)

Con la fase 7 el juego está completo según la hoja de ruta del GDD:

- **Logros** (🏆): diez logros con barra de progreso, como *Sin quemar nada*, *Relámpago*, *Coctelero*, *Ave fénix* o *Buen vecino*. Cada uno paga una recompensa en euros a la cartera.
- **Rankings semanales**: mejor reputación, más ingresos y más clientes de la ciudad. Se reinician cada lunes.
- **Notificaciones**: avisos urgentes, informativos y de logro; bandeja 🔔 con globo de no leídos y aviso en el título de la pestaña; *¡Mesa N se va a ir!*, *Caja en peligro*, *Nueva licencia disponible*… También pueden llegar como notificaciones del navegador (HTTPS o `localhost`).
- **Sonido y música**: nuevos efectos del bar y tres ambientes musicales procedurales (día, noche y ciudad), con volúmenes en ⚙️ Ajustes. No usa ningún fichero, así que funciona sin internet.
- **Tutorial del primer día**: nueve pasos guiados (moverse, coger, cortar, emplatar, abrir, tomar nota, servir, cobrar y gestión), con textos táctiles en móvil.
- **Móvil**: la cámara sigue al chef en vertical y el tutorial se coloca bajo el HUD sin tapar los controles.
- **Antiabuso**:
  - Las reseñas de jugadores pesan la mitad, no cuentan los tres primeros días ni repetidas, y tampoco si vienen de la red de un socio.
  - Los socios y empleados no pueden comer en su propio restaurante.
  - Como mucho 5 cuentas nuevas por red y día.
  - El alquiler sube cada semana y las licencias tienen una cuota diaria.
  - Denuncias ⚑ en el chat y en las reseñas, con moderación para las cuentas de `FOGONES_ADMIN`.
  - Las parcelas de restaurantes abandonados quedan libres a los 30 días.

Diseño y detalles: [`docs/fase-7-diseno.md`](docs/fase-7-diseno.md).

| Tutorial | Rankings | Móvil |
|---|---|---|
| ![Tutorial](docs/capturas/fase7-tutorial.png) | ![Rankings](docs/capturas/fase7-rankings.png) | ![Móvil](docs/capturas/fase7-movil.png) |

### Lo de la fase 6 (sigue igual)

![El bar de noche](docs/capturas/fase6-noche.png)

El restaurante crece hacia la noche:

- **Barra de bar** (pestaña *Local*, 350 €, local mediano): sala nueva con taburetes, neón y sus estaciones: copas, estante de botellas, fruta y endulzantes, máquina de hielo, licuadora y coctelera.
- **Minijuego de cócteles**: coge una copa, echa los ingredientes en el orden del ticket y, según la receta, sírvelo directo, **agítalo** (mantén `Espacio` y suelta en la zona verde) o pásalo por la **licuadora** antes de que se agüe.
- Licencias **Coctelería** (cuba libre, mojito, daiquiri, piña colada) y **Coctelería de autor** (4★: canchánchara, mulata).
- **Turno de noche**: tras el servicio, si hay bebidas de bar en el menú, abre el bar dos minutos con **clientes de bar** que solo beben y se sientan en la barra.
- Nuevo puesto **bartender** (bot o jugador contratado): atiende la barra y prepara todos los cócteles.

Diseño y detalles: [`docs/fase-6-diseno.md`](docs/fase-6-diseno.md).

| Preparando cócteles | Comprar la barra |
|---|---|
| ![Barra](docs/capturas/fase6-barra.png) | ![Local](docs/capturas/fase6-local.png) |

### Lo de la fase 5 (sigue igual)

![Tablón de empleo en la plaza](docs/capturas/fase5-plaza.png)

Ahora los jugadores se contratan entre ellos:

- **Tablón de empleo** en la plaza (o el botón **💼 Empleo**): pulsa *Busco trabajo*, recibe ofertas o coge un anuncio.
- **Contratar jugadores** desde la pestaña **Jugadores** del panel de gestión: ofrecer un puesto con sueldo o publicar un anuncio en el tablón. Con salario mínimo por puesto.
- El empleado **entra por la puerta a trabajar**: cocina y sirve, pero no toca la caja. **Cobra al cerrar el día** si estuvo al menos el 40 % del servicio; el dinero va a su cartera y sirve para **reabrir** un restaurante quebrado.
- **Despedir** paga el día en curso. Al terminar un contrato, empleado y empleador **se valoran** de 1 a 5 estrellas.
- Invitaciones, ofertas y valoraciones se guardan en disco: sobreviven a un reinicio del servidor.

Diseño y detalles: [`docs/fase-5-diseno.md`](docs/fase-5-diseno.md).

| Contratar desde el panel | Trabajando en otro restaurante | Valorar al terminar |
|---|---|---|
| ![Jugadores](docs/capturas/fase5-jugadores.png) | ![Trabajando](docs/capturas/fase5-trabajando.png) | ![Valorar](docs/capturas/fase5-valorar.png) |

### Ciudad viva (sigue igual)

![Saliendo del restaurante a la calle](docs/capturas/ciudad-viva-calle.png)

El juego es **siempre en línea**: aunque juegues solo, tu restaurante es una sala del servidor y está en la ciudad de los demás.

- **Sales por la puerta y estás en la calle**, delante de tu local, sin pantallas intermedias (también con el botón **🏙️ Calle**). El restaurante sigue en marcha; con `E` en tu puerta vuelves a la cocina.
- **Invitar socio** desde el juego: lista de jugadores conectados con botón *Invitar*; al otro le aparece un aviso para aceptar.
- **La ciudad crece** con los negocios: manzanas alrededor de una plaza, las parcelas doblan la esquina, solares en venta, barrio de relleno y obras al final de las calles.
- **Más viva**: peatones, coches que frenan, palomas que salen volando, fuente.

Diseño y detalles: [`docs/ciudad-viva-diseno.md`](docs/ciudad-viva-diseno.md).

| Una esquina | Invitar socio | En móvil |
|---|---|---|
| ![Esquina](docs/capturas/ciudad-viva-esquina.png) | ![Invitar](docs/capturas/ciudad-viva-invitar.png) | ![Móvil](docs/capturas/ciudad-viva-movil.png) |

### Lo de la fase 4 (sigue igual)

![La plaza de la ciudad](docs/capturas/fase4-ciudad.png)

- **Pasear** (WASD) entre los restaurantes de los jugadores, cada uno en su parcela con un cartel: nombre, estrellas y estado (*abierto*, *preparando*, *cerrado*, *en quiebra*). `M` abre el mapa para ir directo a una puerta.
- **Ficha pública** (`E` en la puerta): la carta con precios y las últimas reseñas.
- **Comer como cliente**: eliges plato y bebida y entras en el restaurante de otro jugador como un cliente más; los cocineros te ven sentado con tu nombre. Pagas de tu **cartera** y sales **inspirado** (cocinas más rápido un rato).
- **Reseñas entre jugadores**: 3 a 5 estrellas; solo puedes poner 1–2 si hubo un fallo comprobable (te tuvieron sin pedir, tardó el plato, mala calidad, plato equivocado o te fuiste enfadado).
- **Restaurantes de la ciudad** (Gran Hotel y La Cadena): haces un turno de cocinero con su personal y su menú y cobras un sueldo en tu cartera. Sirve para **reabrir** tu restaurante si quiebra.
- **Chat de la plaza** (`Intro`).

Diseño y detalles: [`docs/fase-4-diseno.md`](docs/fase-4-diseno.md).

| Ficha de un restaurante | De visita como cliente | Turno en el Gran Hotel |
|---|---|---|
| ![Ficha](docs/capturas/fase4-ficha.png) | ![Visita](docs/capturas/fase4-visita.png) | ![Trabajo](docs/capturas/fase4-trabajo.png) |

### Lo de la fase 3 (sigue igual)

![Dos socios en la misma cocina](docs/capturas/fase3-equipo.png)

Hasta **4 amigos cocinan en el mismo restaurante**, cada uno desde su navegador: caja, local, menú y personal compartidos.

- **Jugar en equipo** (pantalla de inicio): cuenta con nombre y contraseña, tus restaurantes, crear uno nuevo o unirte con un **código de invitación** (o el enlace del botón *Invitar*).
- Ves a los demás chefs con su nombre y lo que llevan; cualquiera puede abrir, comprar, contratar, editar el local o pasar al día siguiente.
- Servidor autoritativo (Node + Colyseus) que ejecuta las reglas de `client/src/sim`; reconexión automática si se corta la wifi.
- **Funciona sin internet en tu red local** y también publicado en Render.

```bash
cd client && npm install && cd ../server && npm install   # una vez, con internet
cd server && npm run lan    # compila y arranca: http://IP-de-este-equipo:2567 para todos
```

Diseño y detalles: [`docs/fase-3-diseno.md`](docs/fase-3-diseno.md).

| Vestíbulo del equipo |
|---|
| ![Vestíbulo](docs/capturas/fase3-vestibulo.png) |

### Lo de la fase 2 (sigue igual)

![Servicio con camarero y ayudante](docs/capturas/fase2-servicio.png)

Sobre la partida de varios días de la fase 1, el restaurante ahora **crece**. Todo se gestiona en la preparación desde el panel `Tab`:

- **Licencias**: se empieza con ensalada y sándwich; comida rápida, pasta, criolla, refrescos, cerveza y vino se compran (algunas piden reputación).
- **Bebidas**: máquina de bebidas en la cocina (`1`–`5` para elegir); los clientes piden bebida con la comida.
- **Personal bot**: camarero, cocinero, ayudante de cocina y friegaplatos con velocidad, destreza y salario diario. Trabajan solos con las mismas reglas que el chef: el cocinero prepara entero lo que piden los clientes y lo deja en el pase. Te ceden el paso y no los atraviesas.
- **Mejoras**: cuchillos, fogones, fregadero (hasta lavavajillas), neveras y mobiliario.
- **Ambiente**: plantas, cuadros, lámparas y música. Los clientes son más pacientes y generosos, y los gourmets lo exigen.
- **Ampliación**: el local mediano abre la pared al local de al lado con 4 mesas más. El zoom más lejano encuadra el local entero.
- **Modo edición**: en la preparación (Gestión → Local → Editar) se arrastran mesas, plantas y altavoz con el ratón o el dedo, con rejilla y aviso si algo no cabe.

Diseño: [`docs/fase-2-diseno.md`](docs/fase-2-diseno.md) · fases anteriores: [`fase-1`](docs/fase-1-diseno.md), [`fase-0`](docs/fase-0-diseno.md).

| Licencias | Personal | Local |
|---|---|---|
| ![Licencias](docs/capturas/fase2-licencias.png) | ![Personal](docs/capturas/fase2-personal.png) | ![Local](docs/capturas/fase2-local.png) |

| Comedor decorado | Modo edición |
|---|---|
| ![Comedor decorado](docs/capturas/fase2-decorado.png) | ![Modo edición](docs/capturas/fase2-edicion.png) |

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
npm run dev        # http://127.0.0.1:5188 (necesita el servidor: cd server && npm run dev; ?pruebas = banco sin red, ?debug = ajustes en vivo)
npm run test:sim   # reglas de la simulación (Vitest)
npm run build      # tipos + build de producción
npx playwright test --trace off   # pruebas en navegador (teclado en escritorio, táctil en móvil)
npm run lan        # compila y arranca el servidor (necesita npm install en server/): http://IP:2567
```

El juego no necesita internet para jugar: tras el `npm install` inicial todo se sirve desde Node en tu red local (sin CDN ni fuentes externas), también el multijugador.

En `server/`: `npm start` (servidor de juego y API, sirve `client/dist`), `npm run dev` (recarga al cambiar), `npm test` (Vitest), `npm run typecheck`.

Si el navegador de Playwright ya está instalado en otra ruta, pásala con `PW_CHROMIUM_PATH=/ruta/a/chrome`.

### Publicarlo en Render

- Crea el servicio con **New → Blueprint** apuntando a este repositorio: lee `render.yaml` y monta un **Web Service** de Node que compila el cliente y arranca el servidor.
- **No uses un Static Site.** Solo serviría la página, sin la API ni el multijugador, y el juego se quedaría en *Buscando el servidor de Fogones…*.
- Para comprobar que funciona, abre `https://TU-APP.onrender.com/api/estado`: debe responder `{"ok":true,"juego":"Fogones Online",…}`.
- En el plan gratuito el servicio se duerme y tarda hasta un minuto en despertar. La página sigue intentándolo sola hasta que contesta.
- Variables opcionales:
  - `FOGONES_ADMIN`: cuentas de moderación separadas por comas.
  - `DATA_DIR`: carpeta de datos, con un disco persistente.
  - La IP real del jugador (para el antiabuso) se lee de `X-Forwarded-For` automáticamente en Render (o con `TRUST_PROXY=1` detrás de otro proxy).

### Estructura de `client/src`

- `config/balance.json`, `config/layout.json`: todos los valores de equilibrio y el plano del local. Se ajustan sin tocar código.
- `sim/`: reglas del juego en TypeScript puro, sin Three.js. `Restaurant.ts` es una jornada (estaciones, procesos de cocción, clientes, calidad, reseñas); `Partida.ts` encadena los días (caja, mercado, menú, gastos, reputación, quiebra, guardado); `Inventario.ts` es el stock por lotes con caducidad. `Sala.ts` es la sala en equipo (intenciones, instantáneas) y `Espejo.ts` aplica las instantáneas en el cliente.
- `net/Red.ts`: API de cuentas y conexión Colyseus. `server/src`: servidor Node (`Almacen.ts` cuentas y restaurantes en JSON, `SalaRestaurante.ts` sala Colyseus, `servidor.ts` API y estáticos).
- `render/`: modelos low-poly procedurales (cocina, ingredientes, chef, clientes).
- `ui/`: HUD, tickets de pedido, panel de mercado y menú, y etiquetas sobre el mundo.
- `game/Game.ts`: une entrada, simulación, vista y audio.

## Skills

El repo trae 108 skills de Claude Code de Three.js y desarrollo de juegos en `.claude/skills/`. Las fuentes y licencias están en `.claude/skills-licenses/`.
