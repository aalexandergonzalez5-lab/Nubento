# Carta sinóptica

Botón «Frentes» del inicio y pestaña «Sinóptica» del mapa: frentes, centros de alta y baja, isobaras y corriente en chorro
arriba del satélite. La barra de tiempo sigue hasta 48 h adelante; en esas horas no hay satélite y dice «pronóstico».

## Por qué hace falta un modelo

El satélite ve nubes. La presión y las masas de aire no se ven en la imagen, así que salen del ECMWF IFS (0,25°, corridas de
00 y 12 UTC, CC BY 4.0, la misma copia abierta de `docs/fuentes-modelos.md`): `msl`, `sp`, `t`, `q`, `u` y `v` a 850 hPa, cada 3 h hasta 72 h. Entre dos pasos se interpola hora por hora. Son ~3 MB por paso y ~20 s de procesador por
corrida, en un proceso aparte con prioridad baja (`server/providers/sinoptica/`).

El satélite se usa para contrastar: en la carta de la hora actual, cada frente dice qué parte de su largo tiene nubes de −20 °C
o menos a unos 150 km (`conNubes`). No mueve el frente ni lo saca.

## Cómo se marca un frente

La idea es la de Hewson (1998) y Berry, Reeder y Jakob (2011): en la temperatura potencial de bulbo húmedo a 850 hPa, el
parámetro térmico del frente, TFP = −∇|∇θw| · ∇θw/|∇θw|, es máximo en el borde cálido de la franja donde cambia el aire. La
línea va por ese máximo.

Criterio de Nubento, elegido mirando cartas de diciembre de 2026:

- θw suavizada ~120 km; TFP de 0,9 × 10⁻¹¹ K/m² o más y un cambio de 1,5 K cada 100 km o más en los 320 km de atrás;
- 500 km de largo o más, sin rulos, y presente en al menos dos de las cuatro horas vecinas;
- tipo según el viento a 850 hPa perpendicular a la línea: 2 m/s o más del lado frío, frente frío; 2 m/s o más del lado cálido,
  frente cálido; en el medio, estacionario. No se distinguen los ocluidos;
- no se marca donde la presión del suelo es menor a 890 hPa, ni si atrás está la cordillera: ahí el nivel queda bajo tierra.

Los centros son el valor más alto o más bajo en ~550 km a la redonda, separado 1,5 hPa o más de lo que lo rodea. Isobaras cada
4 hPa.

## Frentes marcados por meteorólogos

Solo con el modelo se escapan frentes: el 22/12/2026 a las 21 UTC el SMN tenía dos fríos en el Atlántico y la Patagonia y el
cálculo no había puesto ningún frente frío ahí. Por eso se usan de guía los boletines para navegantes, que dan cada frente con coordenadas
(`oficial.ts`):

- SMN argentino, METAREA VI (`WWST01 SABM`, dos por día, con el análisis de las 09 y las 21 UTC);
- Marina de Brasil, METAREA V (`FQST01` y `FQST02 SBBR`).

Los dos se bajan del servidor de la NOAA que reparte los mensajes meteorológicos (https://tgftp.nws.noaa.gov/data/raw/). Se
pide uno nuevo recién cuando toca: 13 h y media después del último análisis del SMN, y cada media hora hasta que sale (14 h y
cada 3 h el de Brasil). La página de cartas del SMN no deja entrar a programas y no se usa.

- Manda el frente marcado: del que da el modelo queda solo lo que está a más de 350 km. Si están los dos servicios, manda el SMN.
- Se mueve hora por hora con el 75 % del viento a 850 hPa que lo empuja (los estacionarios, con un tercio de eso), y se acerca de a
  poco al frente del modelo si hay uno a menos de 350 km. Sirve 24 h, o hasta el próximo boletín; 6 h para atrás si es el primero.
- Los boletines cubren el mar y la costa. En el norte y el centro del país casi todos los frentes siguen saliendo del modelo.

Los porcentajes, las distancias y las horas son criterio de Nubento: el movimiento todavía no está medido contra los boletines
siguientes. Es un análisis no oficial, y la página lo dice.

## Junto con el satélite, las alertas y los rayos

En la pestaña Sinóptica, «Junto con» suma nubes, alertas, ACP, rayos (como densidad) y lluvia, y «Historial» elige 6, 12 o 24 h.
Todo se ve a la hora de la barra: las cartas, los avisos y las imágenes de esa hora. Prender «Frentes» desde el menú no saca lo que
ya estaba puesto. Con la carta arriba de las nubes, las alertas llevan un contorno marcado, porque el relleno queda tapado.
En las horas por venir quedan la carta y las alertas que van a estar vigentes; satélite, rayos y lluvia no hay.

## Mapas por nivel

En la misma pestaña, uno a la vez y debajo de los frentes (`shared/campos.ts`): viento en el suelo y a 925, 850, 700, 500 y
250 hPa, CAPE, cizalladura 0–6 km, temperatura a 850 hPa, vaguadas (altura y temperatura a 500 hPa), punto de rocío, agua
en la columna y vorticidad a 500 hPa. Tocar el mapa escribe el valor en ese lugar.

- **Color de fondo: ECMWF**, cada 3 h, de 24 h atrás a 48 h adelante; entre dos pasos se interpola. Se guarda en
  `sinoptica-mapas/` (~21 MB) y lo de más de un día se borra. Son unos 7 MB más de bajada por paso del modelo.
- **Flechas amarillas: viento medido por el GOES-19** (producto `ABI-L2-DMWF` de NOAA, datos públicos del bucket
  `noaa-goes19`). NOAA sigue nubes y humedad en tres imágenes seguidas y da velocidad, dirección y presión, una vez por hora.
  Se usan los que marca como buenos, uno por cuadro de 0,5° y capa de presión (`server/providers/goes/vientos.ts`).
  A cada nivel van los de su franja: 1000–888, 888–775, 775–600, 600–400 y 325–175 hPa. Las franjas son criterio de Nubento.
- **Flechas grises: el modelo**, donde el satélite no midió y en las horas por venir.
- Donde la presión del suelo es menor que la del nivel (la cordillera) no se pinta: ahí ese nivel queda bajo tierra.
- Cizalladura: viento a 500 hPa menos viento a 10 m. En la montaña y la meseta alta la capa es más finita que 6 km.
- El CAPE de acá es el del modelo (el máximo de la columna, `mucape`): está también con nubes y en el pronóstico. El que mide el
  satélite con cielo despejado sigue en Satélite → Inestabilidad.

## Corriente en chorro

Viento del ECMWF a 250 hPa (`src/capas/corriente.ts`): color desde 100 km/h y líneas de corriente desde 120 km/h, más gruesas
donde sopla más, con el máximo escrito en cada núcleo de 180 km/h o más. Las líneas se arman en el navegador siguiendo el viento
(Runge-Kutta de orden 2) desde los puntos más fuertes, y ninguna pasa a menos de media separación de otra. Se puede sumar a
cualquier mapa por nivel; con el viento a 250 hPa van solo las líneas. Los cortes son criterio de Nubento.
