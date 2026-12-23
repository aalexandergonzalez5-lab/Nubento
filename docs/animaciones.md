# Animaciones

El satélite saca una imagen cada 10 minutos. Si se cambian de golpe, las nubes saltan; si se funden, se ven dobles. Por eso, entre
una imagen y la otra, las nubes **se desplazan**.

1. El servidor (`server/movimiento.ts`) mide cuánto se corrió cada parte de la nube entre las dos imágenes infrarrojas, con flujo
   óptico por niveles (Lucas y Kanade, 1981). Mira solo lo frío: el suelo que se calienta con el sol no «se mueve».
2. El navegador (`src/capas/fluir.ts`) corre la primera imagen hacia adelante y la segunda hacia atrás, y las mezcla.
3. Los círculos y caminos de las tormentas avanzan a la velocidad que se les midió. Los rayos caen en su minuto real.

Lo de en medio es **calculado, no medido**: en pausa y en las fotos se ve siempre la imagen real, y la hora escrita es la de la última
imagen real. No se usa para avisos ni para el rumbo de las tormentas.

**Cuánto acierta.** Con 8 grupos de imágenes del 22 y 23/12/2026 se sacó la imagen del medio y se la volvió a armar con las de los
costados. Error medio en las nubes:

| Tiempo entre las dos | Dejarla quieta | Fundirlas | Correrlas |
|---|---|---|---|
| 20 min | 7,2 °C | 5,5 °C | 3,0 °C |
| 60 min | 16,2 °C | 11,7 °C | 8,2 °C |

Los mapas de modelos, los frentes y los avisos no se corren: cambian con un fundido corto en los videos.
