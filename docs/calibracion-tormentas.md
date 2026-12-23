# Granizo, supercelda y lluvia intensa: comparación con el radar

Hasta diciembre de 2026 estas probabilidades salían de sumar puntos puestos a ojo. Ahora los pesos salen de comparar **6346 núcleos de tormenta** con lo que vio un radar. Código: `PESOS`, `RANGO` y `CORTES` en `shared/peligros.ts`. Cuentas: `scripts/calibracion/`.

## Con qué se comparó

En Argentina no hay un radar público con esos datos, así que se usaron tormentas de **Estados Unidos**: 228 momentos con tormentas, de tarde y de noche, elegidos al azar entre marzo y octubre de 2021 y 2022. No se eligieron por ser severos.

- **Nubes y rayos:** GOES-16 (canal 13, cuatro imágenes) y GLM, los mismos datos que usa Nubento. Se espejaron al hemisferio sur y pasaron por **el mismo programa** que corre en la web.
- **Aire:** ERA5 de la hora anterior, con las mismas fórmulas.
- **Radar:** [MRMS de la NOAA](https://noaa-mrms-pds.s3.amazonaws.com/index.html). Se tomó lo más fuerte bajo cada núcleo, siguiéndolo, desde 20 minutos antes hasta 40 después.

| Qué | Qué cuenta como «lo tuvo» | De las 6346 |
|---|---|---|
| Granizo | tamaño por radar (MESH) de 2,5 cm o más | 9 % |
| Supercelda | rotación en niveles medios de 0,010 1/s o más, con granizo de 2 cm o más | 6 % |
| Lluvia intensa | 50 mm o más en una hora | 14 % |

**Corrección del 23/12/2026.** El primer ajuste usaba los 11.385 núcleos. Una tormentita al lado de una fuerte se quedaba con el granizo de la vecina, y parecía que con buen aire alcanzaba: con 2 rayos por minuto o menos daba 38 %, y mirando solo las aisladas, 13 %. Se vio cuando una multicelda con 1,2 rayos por minuto salió «muy fuerte, con posible granizo grande». Ahora se usan los **6346 que son el más fuerte a 45 km**.

## Qué cambió

Cuántas lo tuvieron, de las que decían cada palabra:

| | muy baja | baja | media | alta | Casos que quedan en media o alta |
|---|---|---|---|---|---|
| Granizo, con los puntos de antes | 5 % | 22 % | 46 % | 50 % | 12 % |
| **Granizo, ahora** | 3 % | 17 % | 36 % | 59 % | **40 %** |
| Supercelda, antes | 4 % | 21 % | 46 % | 52 % | 9 % |
| **Supercelda, ahora** | 2 % | 17 % | 40 % | 57 % | **40 %** |
| Lluvia, antes | 6 % | 11 % | 26 % | 58 % | 46 % |
| **Lluvia, ahora** | 5 % | 16 % | 34 % | 70 % | **52 %** |

Esta tabla usa los pesos finales sobre los mismos casos. En días que el ajuste no vio, el orden (AUC: 0,5 es azar, 1 es perfecto) da 0,85 en granizo, 0,89 en supercelda y 0,79 en lluvia.

## Qué pesa

- **Granizo:** rayos, altura del tope respecto de la tropopausa, SHIP y cuánto se enfría el aire entre 700 y 500 hPa.
- **Supercelda:** lo mismo, con el índice de giro y la cortante en lugar de SHIP.
- **Lluvia intensa:** qué tan lento va, los rayos, la altura del tope, la lluvia del satélite y el ancho de esa zona.
- **Manda la tormenta, no el aire.** «Alta» de granizo o supercelda pide un tope que sobresale o la U/V fría (en granizo: 61 % con eso, 38 % sin eso). «Media» pide eso o 5 rayos por minuto (sin ninguna de las dos, 24 %).
- **El aire también tiene que acompañar.** El 23/12/2026 una tormenta de AMBA salía «media» de granizo con SHIP de 0,1 en ECMWF: se usaba el índice más alto de todo el día y nada lo frenaba. Ahora vale el de esa hora, y «media» pide que los modelos coincidan en SHIP de 0,2 o más (0,1 con 7 °C/km o más arriba) y «alta», 0,3. La supercelda pide además índice de giro de 1 y cortante de 12,5 m/s («alta», 2,3 y 18). En los mismos casos, «media» y «alta» se cumplieron el 37 y el 58 % en granizo y el 43 y el 54 % en supercelda; a cambio, de las que lo tuvieron quedan ahí el 32 y el 27 % (antes, 40 y 40 %). Si las estaciones o el globo miden más energía que los modelos, el freno no corre; lo medido abajo y los avisos del SMN siguen subiendo el nivel.
- **El desvío a la izquierda no mejoró nada** en los pocos núcleos con el dato: se nombra en la ficha, pero ya no suma.
- Lo que falta va con el valor del medio. Fuera del rango probado, la cuenta no sigue subiendo.

**Tamaño:** la ficha da el más común en tormentas parecidas; 1 de cada 10 pasó más o menos el doble. Del tamaño exacto se sabe poco desde el satélite: aun entre las que daban lo máximo, solo 1 de cada 10 llegó a 5 cm. Los textos y avisos no lo nombran.

## Límites

- **Son tormentas de otro país.** Para que viajen mejor, el ajuste separa lo propio de cada región. Ajustado solo con una mitad del país y probado en la otra, ordena igual de bien, pero el nivel puede errar hasta el doble. Con aire parecido al de la pampa, los porcentajes se cumplieron.
- **El radar también estima:** MESH y la rotación no son piedras medidas ni superceldas confirmadas.
- ERA5 tiene 1,5° de detalle y los modelos de la web, 0,25°.
- Repitiendo el 22 y 23 de diciembre de 2026, los núcleos de Santa Fe donde cayó granizo dan «media» y «alta»; de toda la región, 6 % da «alta» de granizo y 28 %, «media». Falta comparar con denuncias de acá.

## Una tormenta, un punto; y la supercelda clara (23/12/2026)

La supercelda de La Rioja del 23/12/2026 salía como cuatro o cinco tormentas a 7–20 km y con supercelda «media».

- **Juntar** (`juntar` y `unir`, `server/rumbo.ts`): las zonas de rayos a menos de 25 km de la más activa son la misma tormenta (el GLM ubica cada rayo con unos 10 km de error). Cada rayo se cuenta una vez. En las 1583 de Estados Unidos que quedan con dos zonas o más, la cuenta sigue bien: donde da 50 % o más, rotó el 62 %.
- **El mismo tope** (`server/providers/goes/partes.ts`): dos zonas a menos de 40 km que en 20 minutos tuvieron los mismos topes y ningún otro, también son una. Un tope sin ningún rayo cerca, con el resto de la nube activo y sin rayos faltantes, no es otra tormenta. Criterio de Nubento.
- **Supercelda clara** (`shared/peligros.ts`, `CORTANTE_CLARA`): con tope que sobresale o U/V fría, 5 rayos por minuto, SHIP de 0,3, índice de supercelda de 1 y cortante 0–6 km de 25 m/s, la probabilidad es alta aunque la cuenta quede corta. El radar vio rotación en 14 de 20 (70 %); las que ya daban alta, 66 % de 41. Son pocos casos. Con menos cortante no alcanza: con 20 m/s, menos de la mitad.
- **Tipo**: una zona con menos de la quinta parte de los rayos de la más activa no cuenta para decir «línea» o «multicelda».
- En la región, de 20:17 a 21:27 UTC: 7 de 797 puntos en «alta», todos de dos tormentas (La Rioja y una de Uruguay).
