# Ciudad viva (ampliación de la fase 4)

Petición: salir del restaurante y que cargue la calle (no mundos separados), invitar a un socio desde dentro del juego, que todo restaurante esté en el mapa de los demás aunque se juegue solo (multijugador obligatorio), y una ciudad que crece con los negocios, dobla la esquina y está más viva.

![Saliendo por la puerta del restaurante](capturas/ciudad-viva-calle.png)

## Multijugador obligatorio

- La pantalla de inicio solo ofrece **Entrar a jugar** (cuenta con nombre y contraseña en el servidor Node de la LAN o en Render). Si no hay servidor, se muestra un aviso.
- Jugar "solo" es tener un restaurante sin socios: el restaurante sigue siendo una sala del servidor y aparece en la ciudad de todos con su cartel.
- La partida local antigua (`localStorage`) ya no se usa ni se migra. `?pruebas` abre el banco de pruebas sin red que usan las pruebas en navegador; no es un modo de juego.

## Salir a la calle y volver

- Cruzar la **puerta del local** (o el botón **🏙️ Calle** de la placa del equipo) te deja en la acera, delante de tu puerta, mirando a la calle. No hay pantalla intermedia.
- **El restaurante sigue en marcha**: tu chef pasa a estar "en la calle" (`fuera`) dentro de la sala. No lo dibujan los demás ni choca, no cuenta como chef en la cocina y solo puede usar la gestión y "abrir". La placa del equipo muestra `N de 4 dentro · M en la calle`.
- No se puede salir con algo en las manos ("Deja lo que llevas antes de salir").
- En la calle, el botón 🏠 del HUD indica el estado de tu local (`preparando 1:49`, `abierto · 3 clientes`) y te lleva a la puerta. En tu puerta, `E` (o **Entrar** en móvil) vuelve a la cocina directamente, sin ficha.
- Ir a comer o a trabajar a otro sitio sí suelta la conexión con tu restaurante (si no queda ningún socio dentro, la sala se cierra y se guarda como siempre).
- Al pararte ante una puerta la cámara gira sola hacia la fachada para que se vea el cartel.

Regla en `src/sim/Sala.ts` (intención `{ t: 'calle', fuera }`), probada en `Sala.test.ts`. Cliente: `Game.salirALaCalle()` / `volverAlLocal()`.

## Invitar a un socio desde el juego

![Panel de invitar](capturas/ciudad-viva-invitar.png)

- **Invitar socio** abre un panel con el código, el enlace para copiar y la lista de jugadores conectados ahora mismo, cada uno con su botón **Invitar**.
- El invitado ve un aviso con **Aceptar** / **Ahora no** esté donde esté (calle, cocina o vestíbulo). Al aceptar se une como socio y entra en ese restaurante.
- La presencia (quién está conectado) vive en memoria; las invitaciones se guardan en disco en el buzón (`buzon.json`, desde la fase 5) y caducan a las 48 horas: `GET /api/avisos`, `GET /api/conectados`, `POST /api/invitar`, `POST /api/invitaciones/:id`. Comprueba que quien invita es socio, que el invitado existe, no es ya socio y que hay hueco (4).

## La ciudad crece y dobla la esquina

![Una esquina con coches y peatones](capturas/ciudad-viva-esquina.png)

- La ciudad es una cuadrícula de **manzanas** de 30 m separadas por calles (`config/ciudad.json → mapa`). La manzana central es la **plaza**.
- Cada manzana tiene 4 caras con 2 parcelas por cara. Las parcelas se reparten anillo a anillo alrededor de la plaza, cara a cara, así que con más negocios la calle **dobla la esquina** y aparecen manzanas nuevas. Los restaurantes de bots (Gran Hotel, La Cadena) ocupan su propia cara.
- Siempre hay unos cuantos **solares** libres con cartel de "Se vende" y vallas; detrás de la última manzana visitable hay un anillo de **barrio** (casas y tiendas de relleno) y vallas de obras al final de cada calle.
- Reglas puras en `src/sim/Ciudad.ts` (`parcela(n)`, `trazado(n)`, `limitesCiudad(n)`), probadas en `Ciudad.test.ts` (sin solapes, esquinas, crecimiento, puertas dentro de los límites).

## Más viva

![La plaza con palomas y la fuente](capturas/ciudad-viva-plaza.png)

`src/render/VidaCiudad.ts` (solo visual, con semilla fija):

- **Peatones** que dan la vuelta a las manzanas, se paran a mirar escaparates y se detienen si te cruzas.
- **Coches** por los dos carriles de cada calle; frenan ante jugadores y ante el coche de delante.
- **Palomas** en la plaza que salen volando si te acercas, y una **fuente** con gotas.
- Plaza con bancos, jardineras, árboles, farolas y quiosco; aceras con árboles y farolas; pasos de cebra.
- La geometría estática se fusiona por material para mantener las llamadas de dibujo bajas (~125).

## Móvil

![La calle en móvil](capturas/ciudad-viva-movil.png)

En la ciudad el botón grande dice **Entrar**; el estado del local ocupa una fila propia y el chat baja debajo.

## Pruebas

- `client/src/sim/Ciudad.test.ts`, `client/src/sim/Sala.test.ts` (salir a la calle sin dejar el restaurante).
- `server/test/servidor.test.ts` (invitar a un socio desde el juego).
- `client/tests/calle.spec.ts`: salir por la puerta, volver con `E`, invitar y aceptar, segundo socio en la calle.
