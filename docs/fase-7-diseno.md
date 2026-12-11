# Fase 7 · Pulido y lanzamiento

Hoja de ruta del GDD (sección 17): *logros, rankings, notificaciones, sonido, tutoriales, versión móvil, antiabuso*. Secciones 14 (social), 15 (interfaz) y 16 (equilibrio y antiabuso).

![Logros y rankings](capturas/fase7-social.png)

## Logros (GDD 14)

Se abren con el botón 🏆 de la placa del restaurante o de la calle. Cada logro tiene su barra de progreso y una **recompensa en euros que va a la cartera** (no a la caja del restaurante). Al conseguir uno llega un aviso *«icono» Logro: … (+X € a tu cartera)*.

| Logro | Cómo | Premio |
|---|---|---|
| 🍽️ Primer servicio | servir tu primer plato | 10 € |
| 🔥 Sin quemar nada | un día completo sin platos quemados (con 3+ clientes) | 20 € |
| ⚡ Relámpago | 10 platos en un día servidos en menos de 1 minuto | 30 € |
| 🧑‍🍳 Jefe | contratar a tu primer empleado | 15 € |
| ⭐ Cinco estrellas | 10 reseñas de 5★ seguidas | 60 € |
| 🍸 Coctelero | preparar 100 cócteles | 80 € |
| 🐦‍🔥 Ave fénix | reabrir tras una quiebra | 40 € |
| 🏛️ Imperio | llegar al local más grande | 100 € |
| 🏘️ Buen vecino | comer en 10 restaurantes de otros jugadores | 50 € |
| 🏅 Empleado del mes | 5 valoraciones de 5★ como empleado | 50 € |

- Reglas: `client/src/sim/Logros.ts` + `config/logros.json` (pruebas en `Logros.test.ts`). El servidor suma contadores al cerrar cada día (`SalaRestaurante.contarLogros`) y en contratos, visitas, valoraciones y reaperturas (`Almacen.contar`).
- API: `GET /api/logros`.

## Rankings semanales

Pestaña 📊: **mejor reputación**, **más ingresos** y **más clientes** de la semana (lunes a domingo, hora del servidor), top 10. Tu restaurante aparece resaltado. Los quebrados no salen y la reputación solo cuenta restaurantes que abrieron esa semana. Cada ficha guarda los últimos 60 cierres (`historial`). Reglas en `sim/Rankings.ts`, API `GET /api/rankings`.

## Notificaciones

- **Avisos en pantalla** de tres tipos: urgente (rojo, con sonido de alerta), información (azul) y logro (dorado).
- **Bandeja 🔔**: guarda los importantes (los urgentes y todos los del servidor: despidos, quiebras, cobros, logros…) en el navegador. El globo cuenta los no leídos y el título de la pestaña muestra *(n) Fogones Online*.
- Avisos nuevos durante el juego: *¡Mesa N se va a ir!* (paciencia < 20 %), *Fulano ha entrado en el restaurante*, *Fulano ha venido a comer*, *Caja en peligro* al cerrar en negativo y *Nueva licencia disponible* al subir de reputación.
- **Notificaciones del sistema** (opcional, pestaña Ajustes): con la pestaña en segundo plano se siguen consultando los avisos y se muestran como notificación del navegador. Solo funciona en contexto seguro (HTTPS o `localhost`); en la red local por IP el ajuste aparece desactivado con una nota.

## Sonido y música

- Todo se genera con Web Audio (sin ficheros ni descargas, vale sin internet). Nuevos efectos: alerta, logro, hielo, botella, agitar la coctelera y licuadora.
- **Música procedural** con tres ambientes: de día en la cocina, de noche en el bar y en la ciudad. `src/systems/Musica.ts`.
- Pestaña ⚙️ **Ajustes**: volumen de efectos y de música (se guardan en el navegador).

## Tutorial del primer día

Una tarjeta arriba guía los primeros pasos (*Primer día · paso i de 9*): moverse, coger, cortar, emplatar, abrir, tomar nota, servir, cobrar y abrir la gestión. Cada paso se marca solo al hacerlo; se puede saltar. Sale a los socios en los tres primeros días y no vuelve una vez terminado. En móvil los textos hablan de los botones táctiles (*Coger*, *Usar*). Reglas en `sim/Tutorial.ts`, vista en `ui/GuiaTutorial.ts`.

![Tutorial](capturas/fase7-tutorial.png)

## Móvil

- En vertical la cámara sigue más al chef, para que la barra y la sala del bar no se queden fuera del encuadre.
- El tutorial y los avisos no tapan los controles táctiles.
- E2e solo móvil `tests/movil-bar.spec.ts`: un mojito entero con el selector de botellas y manteniendo *Usar* para agitar.

![Móvil](capturas/fase7-movil.png)

## Antiabuso (GDD 16)

Valores en `config/antiabuso.json`, reglas puras en `sim/Antiabuso.ts` (pruebas en `Antiabuso.test.ts`).

**Reseñas**
- Las de clientes jugadores **pesan la mitad** que las de los clientes bot en la reputación.
- **Protección del novato**: los 3 primeros días de un restaurante las reseñas de jugadores no cuentan.
- La misma persona solo cuenta **una reseña cada 5 días** por restaurante.
- No cuentan las de quien se conecta **desde la misma red que un socio** ni las de cuentas silenciadas.
- En todos esos casos se avisa al reseñar (*⚠️ … esta reseña no cuenta*) y la ficha pública la marca como *(no cuenta)*. Sigue valiendo lo de la fase 4: sin pruebas de mal servicio no se puede poner menos de 3★.

**Cuentas y dinero**
- Socios y jugadores contratados **no pueden comer como clientes** en su propio restaurante.
- Como mucho **5 cuentas nuevas por red y día**.
- No se puede aceptar un contrato en un restaurante de un socio que se conecta desde tu misma red (evita pasar dinero de la caja a la cartera entre multicuentas).
- El servidor recuerda las últimas 5 redes (IP) de cada cuenta; no se muestran a nadie. Las conexiones desde el propio equipo del servidor (`localhost`) no cuentan. Detrás de un proxy (Render) la IP sale de `X-Forwarded-For` (`TRUST_PROXY=1`, en Render se activa solo).

**Economía**
- El **alquiler sube un 5 % cada semana** de juego, con un tope del 150 %.
- Cada licencia comprada (no las iniciales) cuesta **1 € al día** de cuota; sale en el resumen del día.

**Denuncias y moderación**
- Botón ⚑ junto a cada mensaje del chat de la plaza y a cada reseña de jugador en la ficha pública. Como mucho 10 denuncias por cuenta y día; no se puede denunciar lo mismo dos veces.
- Las cuentas de moderación se ponen con la variable `FOGONES_ADMIN` (nombres separados por comas). Ven la pestaña 🛡️ **Moderación** en el panel social: pueden **descartar** la denuncia o **silenciar 24 h** al denunciado (no escribe en el chat y sus reseñas no cuentan). Se guarda en `reportes.json`.
- API: `POST /api/reportar`, `GET /api/moderacion`, `POST /api/moderacion/:id`.

**Parcelas abandonadas**
- Un restaurante sin actividad (ningún socio dentro ni día cerrado) en **30 días** deja su parcela libre y desaparece de la ciudad; sus socios reciben un aviso. Al volver a entrar un socio, recupera una parcela.

## Pruebas

- Reglas: `Logros.test.ts`, `Rankings.test.ts`, `Tutorial.test.ts`, `Antiabuso.test.ts`.
- Servidor: `server/test/servidor.test.ts` (logros al reabrir, rankings, antiabuso, moderación y parcelas dormidas).
- E2e: `tests/social.spec.ts` (logros, rankings, bandeja y ajustes), `tests/tutorial.spec.ts`, `tests/movil-bar.spec.ts`.
