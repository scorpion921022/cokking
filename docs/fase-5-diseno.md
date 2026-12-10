# Fase 5 · Economía entre jugadores

Hoja de ruta del GDD (sección 17): *contratar jugadores, tablón de empleo, salarios y reapertura trabajando*. Reglas de las secciones 8 (personal), 13 (quiebra y reapertura) y 16 (antiabuso).

![El tablón de empleo](capturas/fase5-tablon.png)

## Cómo se juega

**Si buscas trabajo**
- En la plaza hay un **tablón de empleo** físico (`E` delante de él) y en la calle el botón **💼 Empleo**.
- Pulsa **Busco trabajo** y apareces en la lista de candidatos de todos los restaurantes, primero si estás conectado.
- Las **ofertas** te llegan como aviso estés donde estés (*Aceptar* / *Ahora no*). También puedes coger directamente un **anuncio del tablón**: lo consigue el primero que llega.
- Contratado, la puerta de ese restaurante te deja entrar a trabajar con `E` (también desde el tablón, con *Ir a trabajar*, o desde tus restaurantes, en *Donde trabajas*). Dentro cocinas y sirves como un socio más, puedes abrir el local y pasar de día, y sales a la calle por la puerta igual que ellos.
- **No tocas la caja**: ni compras, ni precios, ni personal, ni licencias. El panel de gestión no se abre.
- **Cobras al cerrar el día**: el sueldo sale de la caja del restaurante y va a tu **cartera**, si estuviste dentro al menos el **40 %** del servicio (si no, cuenta como ausente y ese día no cobras). Con lo ganado puedes **reabrir tu restaurante** si quebró.
- Un trabajo a la vez. **Renunciar** está en el tablón.

**Si contratas** (socios, pestaña **Jugadores** del panel de gestión)

![Pestaña Jugadores](capturas/fase5-jugadores.png)

- **Buscan trabajo**: perfil de cada candidato (conectado o no, valoración como empleado, días de experiencia por puesto). Eliges puesto y sueldo y pulsas **Ofrecer**.
- **Anunciarse en el tablón**: un anuncio público con puesto y sueldo (hasta 3 por restaurante). En la calle el cartel del local dice *Se busca cocinero*.
- **Empleados jugadores** (hasta 4): puesto, sueldo, días cobrados y si está dentro ahora. **Despedir** (pide confirmación) le paga el día en curso si ya ha trabajado algo hoy y lo saca a la calle.
- El cierre del día lista quién cobró y quién no vino: *“Pepe cobró 45 € (cocinero)”*, *“Lola no vino a trabajar (12 % del servicio): hoy no cobra”*. Los sueldos de jugadores cuentan en *Salarios* del resumen.

**Valoraciones**: al terminar un contrato (despido, renuncia o quiebra), el empleado valora al restaurante como empleador y el socio valora al empleado, de 1 a 5 estrellas. Las medias salen en el tablón y en los perfiles.

![Valorar al terminar](capturas/fase5-valorar.png)

## Reglas (antiabuso, GDD 16)

- **Salario mínimo por puesto** (`config/empleo.json`): cocinero 30 €, camarero 24 €, ayudante 20 €, friegaplatos 14 € al día; máximo 300 €. Sueldos en euros enteros.
- Un socio no puede ser empleado de su propio restaurante, ni se puede contratar a quien ya trabaja en otro sitio. Si un empleado pasa a socio, deja de ser empleado.
- Un restaurante en quiebra no contrata. **Al quebrar**, todos sus empleados quedan despedidos (con aviso) y se retiran sus anuncios.
- El sueldo se paga aunque la caja quede en negativo, como el del personal bot (GDD 7): eso empuja hacia la quiebra.
- Los turnos en el Gran Hotel y La Cadena también cuentan como experiencia de cocinero en el perfil.

## Decisión sobre el restaurante sin dueños

Pregunta abierta 1 del GDD (¿qué pasa cuando el dueño no está?): **se mantiene que el restaurante solo funciona con alguien dentro**, pero ahora **ese alguien puede ser un empleado**. Un empleado puede abrir el local sin los socios y el día corre con normalidad; si no hay nadie, la sala se cierra y se guarda como siempre. Así no hay quiebras mientras duermes, y contratar sirve para que tu restaurante abra cuando tú no puedes.

## Técnica

- Reglas puras: `client/src/sim/Empleo.ts` (salario mínimo, sueldos por presencia, medias) con `config/empleo.json`. `Sala.ts`: rol `contratado` (sin gestión), presencia durante el servicio, `pagarSueldos()` antes del cierre y `despedirJugador()`. `Partida.pagarSueldoJugador()` lo apunta como salario del día. Pruebas en `Sala.test.ts`.
- Servidor: `Almacen.ts` guarda contratos en el restaurante, perfil de empleo en la cuenta y un **buzón en disco** (`buzon.json`: invitaciones a socio, ofertas, valoraciones pendientes y noticias), así que **ya no se pierde nada al reiniciar el servidor**. `SalaRestaurante` admite `rol: 'contratado'`, paga a la cartera, echa al despedido (código 4002) y despide a todos al quebrar.
- API: `GET /api/empleo`, `POST /api/empleo/buscar`, `POST /api/empleo/renunciar`, `GET /api/restaurantes/:id/empleo`, `POST /api/restaurantes/:id/ofertas`, `POST /api/restaurantes/:id/despedir`, `POST /api/ofertas/:id` (aceptar o rechazar), `POST /api/ofertas/:id/retirar`, `POST /api/valoraciones/:id`; `/api/avisos` devuelve también ofertas, valoraciones y noticias. Prueba: `server/test/servidor.test.ts`.
- Cliente: `src/ui/PanelEmpleo.ts` (tablón, avisos y pestaña Jugadores), tablón 3D en la plaza (`CiudadVista`), destino `contratado` en `Red.ts`/`ModoCiudad.ts`/`Game.ts`.
- E2E: `client/tests/empleo.spec.ts` (buscar trabajo → oferta → aceptar → entrar a trabajar sin caja → despido → valoraciones).

## Lo que queda para más adelante

- Bartender jugador y turno de noche (fase 6).
- Marcar a mano a un empleado como ausente: ahora se calcula solo por presencia.
- Detección de cuentas múltiples (GDD 16): requiere algo más que la red local (no hay correo ni teléfono); queda para la fase 7.
