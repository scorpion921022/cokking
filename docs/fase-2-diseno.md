# Fase 2 – Gestión

Objetivo del GDD (sección 17): que el restaurante crezca. Personal bot, mejoras de equipo, mesas, luces, ampliación del local y licencias de platos y bebidas.

## Contrato del bucle a largo plazo

> Lo que se gana sirviendo se **reinvierte**: licencias para vender más cosas, empleados que quitan trabajo al chef, equipo más rápido, un comedor con más ambiente y, al final, un local más grande. Cada inversión tiene un **coste fijo diario** (salarios, alquiler, luz) que obliga a llenar el comedor para amortizarla.

Toda la gestión (licencias, contratos, mejoras, decoración y ampliación) se hace en la **preparación**, desde el panel `Tab`. El mercado sigue abierto durante el servicio con recargo.

## Licencias (pestaña Licencias)

Se empieza con **Platos básicos** (ensalada y sándwich). El resto se compra una vez:

| Licencia | Precio | Reputación | Recetas |
|---|---|---|---|
| Refrescos y jugos | 30 € | — | refresco, jugo natural, café |
| Comida rápida | 60 € | 2★ | hamburguesa, hamburguesa con queso, papas fritas |
| Pasta e italiana | 90 € | 2,5★ | espaguetis |
| Comida criolla | 110 € | 3★ | tostones, arroz con frijoles |
| Cerveza y vino | 140 € | 3★ | cerveza, copa de vino |

Las partidas guardadas en la fase 1 se migran: conservan gratis las licencias de lo que ya tenían en el menú.

## Bebidas

La **máquina de bebidas** está en la isla de la cocina. Con ella delante, `1`–`5` elige y `E` sirve un vaso; el coste del vaso (0,4–2 €) se paga al sacarlo y se devuelve si se vuelve a dejar en la máquina. Cada comensal pide bebida con un 60 % de probabilidad si hay alguna en el menú. La bebida se lleva a la mesa en la mano, sin plato, y no lava platos.

## Personal bot (pestaña Personal)

Cada día hay hasta 4 candidatos (con semilla), con **velocidad** y **destreza** entre 0,75 y 1,25; el salario sale del sueldo base del puesto por su media.

| Puesto | Sueldo base | Hace |
|---|---|---|
| Camarero | 28 €/día | toma pedidos, sirve lo que el chef deja en el pase y las bebidas, cobra y lleva los platos sucios al fregadero |
| Cocinero | 36 €/día | elige un plato pedido que nadie está haciendo, lo prepara entero (despensa, tabla, fuego, montaje) y lo deja en el pase; si no hay stock o estaciones libres, no empieza |
| Ayudante de cocina | 24 €/día | corta lo que se deja en las tablas; si no hay nada, friega |
| Friegaplatos | 16 €/día | friega |

El cocinero no repite lo que ya está en el pase o en manos de alguien, y vigila el fuego hasta que está hecho (no quema). Los empleados **ceden el paso** al chef y a los compañeros que van delante; si alguien les tapa el pasillo más de 2 s, pasan igualmente para no atascarse. El chef no puede atravesarlos.

El local pequeño admite 2 empleados y el mediano 4. Los salarios se pagan al cierre; despedir a alguien cuesta su salario del día (finiquito). Los bots usan las mismas reglas que el chef (`interactuar` y `usar` de la simulación), andan por pasillos de la cocina y del comedor, y reservan su objetivo para no pisarse. No chocan con el chef.

## Mejoras y ambiente (pestaña Local)

| Mejora | Nivel 1 | Nivel 2 | Efecto |
|---|---|---|---|
| Cuchillos | 60 € | 150 € | cortar ×1,35 / ×1,75 |
| Fogones | 90 € | 200 € | cocinar ×1,25 / ×1,5 (el quemado no se acelera) |
| Fregadero | 50 € | 180 € | fregar ×1,5 / ×2 y el lavavajillas friega solo |
| Neveras | 80 € | 170 € | los frescos duran +1 / +2 días |
| Mesas y sillas | 70 € | 160 € | +5 % / +10 % de paciencia, +15 % de propina en el nivel 2 |

**Decoración:** plantas (40 €, +1), cuadros (50 €, +1), lámparas sobre las mesas (70 €, +2 y 2 €/día de luz), música (90 €, +2 y 1 €/día). Cada punto de ambiente da +3 % de paciencia y +5 % de propina, y los **gourmets solo vienen con 2 o más puntos de ambiente**.

## Ampliación

Con 3★ y 450 € se pasa al **local mediano**: se abre la pared oeste del comedor al local de al lado, con 4 mesas más (dos de ellas detrás de un tabique, con ruta de acceso propia) y sitio para 4 empleados. El alquiler sube de 70 € a 115 € al día.

## Modo edición del local

En la preparación, **Gestión → Local → Editar** pone una vista general de todo el local y para el reloj. Se arrastran con el ratón o el dedo las mesas, las plantas y el altavoz; las piezas encajan en una rejilla de 25 cm. Reglas (`src/sim/Colocacion.ts`):

- Las mesas van en la fila del comedor (por delante pasa el camarero, por detrás los clientes) y separadas de otras mesas; las dos mesas del fondo de la ampliación, con su pasillo propio, no se mueven.
- La decoración va en el comedor, sin tapar la puerta ni chocar con mesas u otras piezas.
- Las lámparas cuelgan siempre sobre las mesas, así que las siguen.
- Si algo no cabe, la marca se pone roja, se explica el motivo y la pieza vuelve a su sitio. **Restablecer** lo deja todo como venía.

Las posiciones se guardan en la partida (`colocacion`) y la simulación las usa: los clientes van a la silla de la mesa movida.

## Cámara

El zoom más lejano se adapta al ancho del local: con la ampliación se aleja y se centra para ver las 7 mesas.

## Pruebas

- `src/sim/Restaurant.test.ts`: 51 pruebas (24 de la fase 2: licencias, bebidas, camarero y cocinero de principio a fin, ayudante y friegaplatos, ceder el paso, contratos y salarios, cada mejora, ambiente, ampliación, modo edición y migración de guardados).
- `tests/cocina.spec.ts` (escritorio): licencia de refrescos, máquina de bebidas, camarero contratado que atiende solo, y modo edición arrastrando una mesa con el ratón.
- `tests/movil.spec.ts` (móvil táctil): panel de gestión con el dedo, selector de ingredientes, botones Coger y Usar, y modo edición con un puntero táctil.
