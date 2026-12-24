# Los rayos en su lugar de la tormenta

Los rayos se veían atrás de su tormenta. Eran tres cosas:

1. **El satélite mira de costado.** Una nube de 12 km de alto se ve unos 10 a 14 km corrida al sur y al este. NOAA ya corrige eso en los rayos del GLM, pero no en las imágenes. Se mueve la nube, no el rayo: para cada lugar se busca qué nube está justo encima, según su temperatura (`shared/paralaje.ts`). Solo se eligen celdas de la imagen: no cambia ninguna temperatura. Vale para el infrarrojo, el visible, el vapor, la altura y el espesor, y para todo lo que sale de ellos: lluvia, tormentas, seguimiento, avisos y 3D.
2. **La hora.** El nombre del archivo dice cuándo empieza el disco completo; a esta zona le toca ~7,5 minutos después. Tormentas y lluvia ya lo sumaban, pero el mapa no. Ahora se suma una sola vez, al leer la imagen.
3. **La tormenta sigue caminando.** Un rayo de hace 10 minutos cayó donde la tormenta estaba entonces. Con el movimiento medido entre las imágenes (`server/movimiento.ts`) se lo dibuja donde va ahora, hasta 20 minutos (`src/capas/con-la-nube.ts`). Es solo dibujo, y solo con las nubes en el mapa. Los más nuevos que la imagen no se tocan.

**Distancias, conteos, densidad y avisos usan siempre el lugar donde cayó el rayo.**

## Medido

Con 20 imágenes del 24/12/2026 y ~8.500 rayos se probó qué corrimiento los hace caer en la parte más fría de la nube:

| | Mejor corrimiento |
|---|---|
| Como estaba (hora del archivo) | 15 km al este y 15 al sur |
| Con la hora del barrido | 5 km al este y 10 al sur, lo que da la geometría |
| Con la hora y la nube corregida | menos de 5 km |

Distancia entre el centro de los rayos dibujados (15 minutos) y el de los que caen a la hora de la imagen, en 325 grupos: mediana de 20 km antes y 9 km ahora. El píxel del GLM acá mide 8 a 14 km, así que mucho mejor no se puede.

La lluvia estimada da lo mismo que antes (menos de 0,5 % de diferencia en el total).

Las imágenes guardadas antes de este cambio se corrigen solas al arrancar. Las tormentas ya calculadas de esas horas quedan corridas hasta que se borran, a las 24 h.
