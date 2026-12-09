# Fase 0 – Prototipo de cocina

Objetivo del GDD (sección 17): comprobar que **cocinar es divertido**. Un jugador, un local pequeño, 2 recetas, clientes bot con paciencia. Sin economía de compras, sin personal, sin red.

## Brief de diseño

- **Promesa:** eres el chef y el camarero de un local pequeño en plena hora punta; si eres rápido y ordenado, el comedor sale contento.
- **Sensación buscada:** prisa controlada, como un malabarista que no deja caer ningún plato.
- **Verbo principal:** coger/soltar (E). **Secundarios:** usar estación (mantener Espacio: cortar, fregar, apagar fuego), correr (Shift).
- **Lo que se repite cada 5–30 s:** sacar ingrediente → cortar o poner a la plancha → emplatar → servir → cobrar → fregar.
- **Lo que cambia en 1–5 min:** cada vez llegan más clientes a la vez, la plancha avisa que se quema, se acumulan platos sucios.
- **Perder, aprender, reintentar:** un cliente sin atender se va enfadado (1★, no paga). Al final de la jornada el resumen dice cuántos se perdieron y por qué. "Otra jornada" vuelve a empezar al instante.
- **Recompensa:** dinero + propina según calidad y rapidez; estrellas de reseña. **Riesgo:** quemar la carne (calidad −45 y, si sigue, incendio), quedarse sin platos limpios.
- **Un jugador mejor:** prepara cortes antes de que pidan, cocina mientras corta, friega en los huecos y nunca deja la plancha sola.
- **Cómo se comunica la siguiente decisión:** tickets de pedido arriba a la derecha con barra de paciencia, burbujas sobre los clientes (pedir / comida / cuenta) y barras de progreso sobre las estaciones.
- **No es objetivo en esta fase:** mercado, stock, salarios, mejoras, licencias, multijugador, ciudad, lanzar ingredientes (Q), menú de gestión (Tab).

## Contrato del bucle

> El jugador **coge, prepara y sirve** platos para **atender a cada cliente antes de que se acabe su paciencia**, mientras **el reloj, la plancha y los platos sucios** meten presión. Acertar da **dinero, propina y buenas reseñas**; fallar hace que **el cliente se vaya sin pagar dejando 1★** y lo muestra en el resumen.

## Recetas (datos en `client/src/config/balance.json`)

| Receta | Componentes | Precio |
|---|---|---|
| Ensalada | lechuga cortada + tomate cortado | 8 |
| Hamburguesa | pan + carne a la plancha + lechuga cortada | 14 |

## Plano del local (1 casilla = 1 m)

```
 z=-4  [Carne][Tomate][Lechuga][Pan][Enc][Tabla][Tabla][Enc][Plancha][Plancha][Enc][Fregadero][Platos]
 z=-2  [Extintor]           ← zona de trabajo (pasillo de 2 m) →
 z=-1               [Enc][Enc][Enc][Pase][Pase][Enc][Basura]
 z=2.5      (Mesa 1)        (Mesa 2)        (Mesa 3)
 z=4.5                                                      [Puerta]
```

- **Inicio:** el jugador aparece en el centro de la cocina. Llega el primer cliente a los 4 s.
- **Primera decisión:** tomar el pedido o empezar ya a cortar lechuga, que vale para las dos recetas.
- **Primera amenaza:** la paciencia del primer cliente. **Primera recompensa:** cobrar la primera cuenta.
- **Escalado:** el intervalo entre clientes baja de 22 s a 10 s a lo largo de la jornada (4 min).
- **Recuperación:** los clientes comen durante unos segundos, y ese hueco sirve para fregar.
