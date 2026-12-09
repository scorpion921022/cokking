# Fase 1 – Un jugador completo

Objetivo del GDD (sección 17): un juego individual jugable de varios días, con economía, mercado, cierre de día, reseñas, reputación y quiebra, y entre 6 y 8 recetas.

## Bucle de un día

1. **Preparación** (2 min, se puede abrir antes): mirar el inventario, comprar en el mercado, elegir el menú del día y su precio. Se puede adelantar trabajo: cortar o cocinar antes de abrir.
2. **Servicio** (4 min): llegan clientes según la reputación y el día. Desde el menú de gestión (Tab) se puede hacer un **pedido urgente** al mercado, un 40 % más caro.
3. **Últimos clientes** (hasta 45 s): ya no entra nadie. Los que no han pedido se van sin enfadarse, y a los que esperan la cuenta se les cobra al salir.
4. **Cierre**: resumen con ventas, propinas, gastos desglosados (compras, alquiler, luz y gas), beneficio, reseñas, cambio de reputación e ingredientes caducados. Se guarda la partida.

## Contrato del bucle a largo plazo

> El jugador **compra, cocina y fija precios** para **mantener la caja en positivo y subir la reputación**, mientras **el alquiler, la caducidad y unos clientes cada vez más exigentes** meten presión. Ir bien atrae más clientes y gourmets, que pagan más; ir mal lleva a la **quiebra** (caja negativa 3 cierres seguidos, o reputación por debajo de 1,5★ con al menos 5 reseñas).

## Economía (valores en `client/src/config/balance.json`)

- Se empieza con **60 € en caja**, el alquiler de los 3 primeros días pagado y stock para unos 15 platos. El GDD pide un capital que cubra solo lo básico; estos valores están escalados a una jornada de 4 minutos en lugar de 10.
- **Gastos de cada cierre:** alquiler 70 € (a partir del día 4) y luz y gas (8 € más 1,5 € por cada fuego, plancha u olla).
- **Mercado:** se compra por paquetes de 5 unidades. El precio varía cada día ±15 % (oferta y demanda simulada, con semilla). Los frescos caducan en 2–4 días y los secos en 20.
- **Precio de cada plato:** se ajusta entre el 80 % y el 130 % del precio base. Más caro deja más margen, pero el cliente valora la calidad de forma más dura.

## Recetas (8)

| Receta | Componentes | Estaciones |
|---|---|---|
| Ensalada | lechuga cortada + tomate cortado | tabla |
| Sándwich | pan + queso cortado + tomate cortado | tabla |
| Hamburguesa | pan + carne a la plancha + lechuga cortada | tabla, plancha |
| Hamburguesa con queso | pan + carne + queso cortado + lechuga cortada | tabla, plancha |
| Papas fritas | papa cortada y frita | tabla, freidora |
| Tostones | plátano cortado y frito | tabla, freidora |
| Espaguetis | pasta hervida + tomate cortado | olla, tabla |
| Arroz con frijoles | arroz hervido + frijoles hervidos | olla |

## Clientes y progresión

| Tipo | Desde | Paciencia | Paga | Particularidad |
|---|---|---|---|---|
| Normal | día 1 | media | normal | — |
| Oficinista con prisa | día 2 | baja | normal, propina doble si es rápido | solo en la primera mitad del servicio |
| Pareja | día 3 | media | normal | 2 comensales y 2 platos en la misma mesa |
| Gourmet | día 4, reputación ≥ 3,5★ | alta | ×1,5 | por debajo de calidad 80 deja como mucho 2★ |

- **Afluencia:** cada estrella de reputación por encima de 3 trae un 18 % más de clientes, y cada día un 4 % más.
- **Paciencia:** baja un 3 % por día, hasta un mínimo del 75 %. La gente espera menos en un sitio conocido.
- **Reputación:** media ponderada de las últimas 20 reseñas, donde las recientes pesan más. Un local nuevo empieza con 3★.

## Persistencia

La partida se guarda en el navegador (`localStorage`) en cada cierre y tras cada compra. La pantalla de inicio permite continuar o empezar de nuevo.
