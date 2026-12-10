# Fase 6 · Bar y coctelería

Hoja de ruta del GDD (sección 17): *barra, minijuego de cócteles, bartender, turno de noche*. Licencias de la sección 9 (Coctelería y Coctelería de autor), estaciones del bar y cliente de bar (solo bebidas, de noche).

![El bar de noche](capturas/fase6-noche.png)

## Cómo se juega

**Montar el bar**
- La **barra de bar** se compra en el panel de gestión, pestaña **Local**, sección *Bar y coctelería*: **350 €** y hace falta el **local mediano**. Ocupa una sala nueva al este del comedor, con su suelo de madera oscura, letrero de neón *BAR*, lámparas y **4 taburetes**.
- Detrás de la barra están sus estaciones: **copas**, **estante de botellas** (ron, cola, piña, coco, cacao), **fruta y endulzantes** (lima, menta, azúcar, miel), **máquina de hielo**, **licuadora** y **coctelera**.
- Licencias: **Coctelería** (200 €, 3★, necesita la de cerveza y vino y la barra): cuba libre, mojito, daiquiri y piña colada. **Coctelería de autor** (260 €, 4★, necesita la Coctelería): canchánchara y mulata.
- La cerveza y el vino también son *de bar*: con ellos en el menú ya abre el bar de noche, aunque no haya cócteles.

**El minijuego del cóctel**
1. `E` en las **copas** para coger una copa vacía.
2. Echa los ingredientes **en el orden de la receta** (el ticket los muestra numerados y la pista dice *toca: …*): con las teclas `1`–`5` en el estante y en la fruta, y `E` en el hielo. Cada ingrediente cuesta lo suyo (`bar.ingredientes`).
3. Según el método de la receta:
   - **Directo** (🥃 cuba libre): ya está, se sirve tal cual.
   - **Agitar** (🍸 mojito, daiquiri, canchánchara): `E` para ponerlo en la coctelera y **mantén `Espacio`**. Un medidor muestra la zona verde: si sueltas pronto queda *poco agitado*; si te pasas, *se agua*. `E` para servirlo en la copa.
   - **Licuar** (🍹 piña colada, mulata): `E` en la licuadora y espera; recógelo en cuanto esté (✔). Si lo dejas, **se agua** con el tiempo.
4. Lleva la copa al cliente (mesa o taburete) con `E`.

La calidad parte de la de cualquier plato y resta: ingredientes fuera de orden, poco agitado, aguado o el método equivocado (agitar un cóctel directo). Un cóctel de 90 o más saca un *«¡Mojito perfecto!»*.

**El turno de noche**
- Al acabar el servicio y despedir a los últimos clientes, si el menú tiene alguna bebida de bar y el local tiene barra, **abre el bar de noche** (2 minutos). El reloj se pone morado, la escena se oscurece y se encienden las luces de la barra y el neón.
- Se cobra a quien seguía comiendo y se marcha quien aún esperaba la comida (con enfado). De noche **solo vienen clientes de bar**: piden una o dos bebidas de bar, se sientan **en la barra** si hay sitio y dejan algo más de propina.
- La luz del turno de noche suma a la factura de electricidad (6 €). El resumen del día muestra los **cócteles** y lo que hizo el **bar de noche**; si no abrió, el aviso dice por qué (*pon cerveza, vino o cócteles en el menú*).

**El bartender**
- Nuevo puesto de personal (32 €/día), solo contratable con barra. Atiende la barra (toma nota, sirve y cobra a los taburetes) y prepara **todos los cócteles**, también los de las mesas, siguiendo la receta paso a paso y agitando hasta el punto justo.
- Con bartender, el camarero deja la barra y no prepara cócteles; sin él, el camarero solo sirve las bebidas de máquina.
- Un jugador también puede trabajar de **bartender** contratado (fase 5): salario mínimo 26 €.

## En equipo y en la ciudad
- La sala del restaurante (`Sala.ts`) amplía el área por la que se puede andar con la barra y manda en la instantánea si es de noche (`jornada.noche`); el espejo del cliente lo reproduce.
- Un jugador que visita un restaurante **de noche** solo puede pedir una o dos bebidas de bar, y se sienta en la barra como cliente de bar. En la calle, la ficha del local dice **Bar de noche** y muestra la *Carta del bar*.

## Dónde está
- Reglas: `client/src/sim/Bar.ts` (calidad del cóctel, orden, agitado) y `Restaurant.ts` (estaciones, fase `noche`), `Partida.ts` (barra, licencias encadenadas, luz), `Personal.ts` (`planBartender`). Pruebas en `Bar.test.ts` y `Sala.test.ts`.
- Equilibrio: sección `bar` y recetas con `coctel` en `config/balance.json`; posiciones en `config/layout.json` (`bar`).
- Vista: `render/KitchenView.ts` (sala del bar, estaciones, luces de noche), `render/ItemMesh.ts` (copas por capas o batidas).
- Interfaz: tickets con pasos numerados y método (`ui/Hud.ts`), medidor de agitado (`ui/WorldOverlay.ts`), sección del bar en el panel (`ui/PanelGestion.ts`).
- e2e: `client/tests/bar.spec.ts` (cuba libre y mojito con el teclado, turno de noche, compra de la barra).

| Preparando cócteles | Comprar la barra |
|---|---|
| ![Barra](capturas/fase6-barra.png) | ![Local](capturas/fase6-local.png) |
