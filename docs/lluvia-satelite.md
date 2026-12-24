# Lluvia estimada por satélite

Es un **cálculo propio** (`server/providers/lluvia/calculo.ts`). Hasta diciembre de 2026 se usaba el producto de la NOAA (*Enterprise Rain
Rate*); se dejó porque acá exageraba mucho y marcaba lluvia debajo de los yunques. No baja nada nuevo: usa las nubes y los rayos del
GOES-19 que el servidor ya tiene.

**Qué mira en cada lugar**

- la temperatura del tope, la más fría y el promedio de alrededor (16 y 46 km), y si es pareja o despareja: así se separa el núcleo del
  yunque, como el [Hydro-Estimator](https://www.star.nesdis.noaa.gov/smcd/emb/ff/HEtechnique.php);
- si se enfrió desde la imagen anterior;
- los rayos por minuto a ~6, 15 y 40 km, y los de 10 min antes. Es lo que más ayuda: con la misma nube, el acierto de lluvia fuerte
  pasó de 0,14 a 0,25 (CSI). [Yang y otros](https://par.nsf.gov/servlets/purl/10515765) encontraron lo mismo.

Las imágenes ya llegan con cada nube en su lugar (rayos-y-nubes.md): una tormenta de 13 km de alto se ve unos 15 km al sudeste de donde está.

**Cómo se entrenó**: una red chica (11 entradas, capas de 32 y 16) con 3 millones de puntos de 207 momentos de marzo a noviembre de
2026 en EE. UU., comparando con la lluvia de sus radares (MRMS). Acá no hay un radar público con qué hacerlo.

**Contra el radar**, en 52 momentos que no vio al entrenarse (CSI: 1 es perfecto):

| | este cálculo | NOAA |
|---|---|---|
| llueve (0,5 mm/h o más) | 0,29 | 0,24 |
| 5 mm/h o más | 0,26 | 0,13 |
| 20 mm/h o más | 0,21 | 0,07 |
| total respecto del radar | 1,06 | 0,85 |

**Acá llueve menos con la misma nube**: tal cual, daba 2,7 a 3 veces lo medido por ~106 pluviómetros del INA en tres días (13, 19 y
22/12/2026). Se resta un valor fijo a la salida de la red (`ACA`). Error de cada día con la resta sacada de los otros dos:

| 24 h | error, este cálculo | error, NOAA | correlación | NOAA |
|---|---|---|---|---|
| 13/12 | 13,6 mm | 34,9 mm | 0,77 | 0,73 |
| 19/12 | 0,6 mm | 0,8 mm | 0,95 | 0,82 |
| 22/12 | 2,1 mm | 4,0 mm | 0,83 | 0,61 |

Son tres días: hay que repetirlo con más. Hora por hora y en un punto justo acierta mucho menos que en el día.

**Qué guarda y qué sirve** (`index.ts`; la cuenta corre en un hilo aparte, `hilo.ts`, ~2 s por imagen)

- Cada celda es un código de un byte (0 sin dato, 1 no llueve, 2–255 escala logarítmica de 0,1 a 500). Guarda 24 h en disco y borra lo
  más viejo. Sin los rayos de esos minutos no calcula.
- Acumulado de 1, 3 y 24 h: suma de las imágenes, cada una vale por 10 min. Si faltan imágenes se dice el porcentaje; una
  celda con menos del 80 % queda sin dato.
- Sirve teselas PNG en gris: cada gris es el código. De lejos, cada píxel muestra lo máximo de su zona para que una
  tormenta chica no desaparezca. El color se pone en el navegador (`src/capas/pintar.ts`).

**Ajuste con pluviómetros** (`ajuste.ts`)

El acumulado se multiplica además por la proporción medido/estimado de las estaciones de alrededor (peso gaussiano, 200 km; donde no
hay, la proporción de toda la región).

- Hacen falta 60 estaciones y el 80 % de las imágenes del día; si no, el acumulado no se muestra (nunca sin ajustar).
- 1 y 3 h usan la proporción de 24 h. No hay estaciones con ese dato en Chile ni en buena parte de Brasil: ahí es más incierto.
- La lluvia del momento no se ajusta: se muestra en palabras, y si en la zona viene exagerando se avisa. Para que una
  notificación diga «lluvia fuerte» se usa el valor ajustado.

**Límites** (se dicen en la web)

- Es una estimación a partir de las nubes, no una medición ni un radar. Puede errar la cantidad y correrse unos km.
- Suele quedarse corta con nubes bajas y cálidas (casi no tiran rayos y su tope no es frío), y puede marcar lluvia debajo de nubes altas
  que no llueven.
- No dice nada de granizo ni de viento: para eso están las señales de tormenta (topes, U/V fría, salto de rayos).
