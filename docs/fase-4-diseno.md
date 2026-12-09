# Fase 4 · Ciudad compartida

Objetivo (GDD sección 17): un **mapa exterior** compartido donde se ven los restaurantes de todos los jugadores, se pueden **visitar**, **comer como cliente jugador** y **dejar reseñas**, y hay **restaurantes de bots** donde trabajar por un sueldo.

## Qué se puede hacer

- **Salir a la ciudad** desde el vestíbulo (*Jugar en línea*). Una calle con aceras, una plaza con fuente y bancos, farolas y árboles. Cada restaurante de jugador ocupa una **parcela** (alternando lado norte y sur); las parcelas sin dueño se ven como solares "se alquila".
- **Carteles** sobre cada puerta: nombre, estrellas y estado (*abierto*, *preparando*, *cerrando*, *cerrado*, *en quiebra*). Los edificios en quiebra se ven grises; los decorados, con macetas.
- **Ficha pública** (`E` junto a la puerta): día y estado, reputación, dueño, la carta con precios y las últimas 12 reseñas (con nombre de jugador y las pruebas si las hubo). Tu propio restaurante ofrece *Entrar a cocinar*.
- **Comer como cliente jugador**: eliges un plato y, si quieres, una bebida. Entras en el restaurante como un cliente más: te sientas, esperas, te toman nota, te sirven y pagas. Los cocineros te ven con tu nombre. Puedes irte cuando quieras (*Irme*): vuelves a la calle junto a la puerta.
  - Pagas el total (con propina según el servicio) de tu **cartera** personal.
  - Comer fuera te deja **inspirado** 20 minutos: tus acciones de cocina van un 15 % más rápido en cualquier restaurante.
  - Solo puedes entrar si el restaurante está en servicio, tiene ese plato en la carta, hay sitio (máx. 8 visitantes) y tu cartera cubre el precio con margen (×1,4).
- **Reseñas entre jugadores**: al terminar eliges de 3 a 5 estrellas. Solo se permiten 1–2 estrellas si hubo un **fallo comprobable**, que el servidor detecta: más de 90 s sin tomarte nota, más de 180 s esperando el plato, calidad por debajo de 40, plato equivocado o salir enfadado. Las pruebas se muestran en la reseña. Así no se puede hundir a otro jugador sin motivo.
- **Restaurantes de la ciudad** (bots): **Gran Hotel** (sueldo 30 € + 3 € por cliente, con camarero y friegaplatos, menú con pasta) y **La Cadena** (15 € + 5 € por cliente, comida rápida, solo camarero). Cada turno es una sala propia del jugador: cocinas tú, el personal de la casa ayuda, la gestión está bloqueada ("Eres empleado") y al cerrar cobras el sueldo en tu cartera. *Otro turno* o *Volver a la calle*.
- **Reabrir tras la quiebra**: desde la ficha de tu restaurante quebrado, pagando 40 € de tu cartera. Empiezas en el día 1 con 2,5 estrellas, local pequeño y la caja inicial; conservas licencias, mejoras, decoración y la colocación.
- **Mapa** (`M`): lista de todos los sitios con su estado; al elegir uno vas directo a su puerta.
- **Chat de la plaza** (`Intro`): mensajes de 80 caracteres como máximo, uno por segundo; se ven en la lista y como bocadillo sobre el jugador.

## Arquitectura

```
navegador ──WebSocket──▶ sala "ciudad" (una para todos, 10 Hz): posiciones, chat, parcelas
          ──WebSocket──▶ sala "restaurante" (por restaurante): socios (cocinan) + visitantes (rol cliente)
          ──WebSocket──▶ sala "trabajo" (por jugador y restaurante de bots): Sala en modo trabajo, sin guardar
          ──HTTP /api──▶ /api/restaurantes/:id/ficha · /api/restaurantes/:id/reabrir · /api/yo (perfil, cartera)
```

- **Reglas en `client/src/sim`** (sin Three.js, con pruebas):
  - `Ciudad.ts`: parcelas, límites, edificios de los restaurantes de bots, partida de trabajo (`partidaTrabajo`) y sueldo (`sueldoTurno`).
  - `Restaurant.ts`: los clientes pueden ser jugadores (`jugador`); se anotan los tiempos (`sentadoEn`, `servidoEn`) y los fallos (`equivocado`) para calcular las **evidencias**. La reseña del cliente jugador no se pone sola: se emite `resenaPendiente` y espera su elección.
  - `Sala.ts`: visitantes (`entrarCliente`, `salirCliente`, intención `resenar`), ritmo por jugador (inspiración), modo trabajo con sueldo al cerrar, y avisos de pago al servidor (`alPagar`, `alInspirar`).
  - `Partida.ts`: `reabrir()`.
- **Servidor** (`server/src`): `SalaJuego` (base común), `SalaRestaurante`, `SalaTrabajo`, `SalaCiudad`, `publico.ts` (resumen de parcela y ficha), `Almacen` con cartera, inspiración y parcelas.
- **Cliente**: `render/CiudadVista.ts` (calle, edificios, carteles), `game/ModoCiudad.ts` (paseo, puertas, fichas, mapa, chat), y `Game.ts` con los modos *cliente* (panel de visita, cámara que sigue a tu figura sentada, reseña) y *empleado*.
- **Valores en `client/src/config/ciudad.json`** (cartera inicial, reapertura, inspiración, trabajos, mapa, chat) y `balance.json` → `clienteJugador` (umbrales de las evidencias).

### Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Restaurante "abierto" en la ciudad | Solo si hay algún socio conectado: la sala vive mientras haya cocineros. Si se va el último, los visitantes vuelven a la calle (código 4001). | Un restaurante no puede atender clientes sin nadie que cocine; evita simular restaurantes vacíos en el servidor. |
| Reseñas | 3–5 ★ libres; 1–2 ★ solo con pruebas del servidor. | GDD: evitar el sabotaje entre jugadores. |
| Dinero | Cartera personal (40 € al crear la cuenta) separada de la caja del restaurante. | Comer fuera, sueldos y reabrir son del jugador, no del equipo. |
| Restaurantes de bots | Una sala por jugador y turno, sin persistencia. | Trabajo sin riesgo; no interfiere con nadie. |
| Persistencia | Ficheros JSON, como en la fase 3. | Requisito LAN sin internet. En Render gratis el disco no persiste. |

## Pruebas

- `client/src/sim/Ciudad.test.ts` (7): parcelas y límites; comer, pagar, inspirarse y reseñar (mínimo 3); mala reseña con pruebas; irse sin reseñar; sueldo del turno y gestión bloqueada; la inspiración acelera; reabrir.
- `server/test/servidor.test.ts` (fase 4): ciudad (entrar, moverse, chat); comer exige servicio y plato en carta, el socio ve al jugador cliente, expulsión 4001; turno en el Gran Hotel sin gestión; reabrir con cartera.
- `client/tests/ciudad.spec.ts` (Playwright, dos navegadores): Ana abre su restaurante; Carla sale a la ciudad, ve el cartel *abierto*, escribe en el chat, va a la puerta, abre la ficha, entra a comer (Ana la ve como clienta), se va y vuelve a la calle junto a la puerta, y hace un turno en el Gran Hotel con la gestión bloqueada.
