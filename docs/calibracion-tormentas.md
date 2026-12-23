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

- **Granizo:** rayos, altura del tope respecto de la tropopausa, altura del 0 °C sobre el suelo, SHIP y cuánto se enfría el aire entre 700 y 500 hPa.
- **Supercelda:** lo mismo, con el índice de giro y la cortante en lugar de SHIP.
- **Lluvia intensa:** qué tan lento va, los rayos, la altura del tope, la lluvia del satélite y el ancho de esa zona.
- **Manda la tormenta, no el aire.** «Alta» de granizo o supercelda pide un tope que sobresale o la U/V fría (en granizo: 61 % con eso, 38 % sin eso). «Media» pide eso o 5 rayos por minuto (sin ninguna de las dos, 24 %).
- **El aire también tiene que acompañar.** El 23/12/2026 una tormenta de AMBA salía «media» de granizo con SHIP de 0,1 en ECMWF: se usaba el índice más alto de todo el día y nada lo frenaba. Ahora vale el de esa hora, y «media» pide que los modelos coincidan en SHIP de 0,2 o más (0,1 con 7 °C/km o más arriba) y «alta», 0,3. La supercelda pide además índice de giro de 1 y cortante de 12,5 m/s («alta», 2,3 y 18). En los mismos casos, «media» y «alta» se cumplieron el 37 y el 58 % en granizo y el 43 y el 54 % en supercelda; a cambio, de las que lo tuvieron quedan ahí el 32 y el 27 % (antes, 40 y 40 %). Si las estaciones o el globo miden más energía que los modelos, el freno no corre; lo medido abajo y los avisos del SMN siguen subiendo el nivel.
- **El desvío a la izquierda no mejoró nada** en los pocos núcleos con el dato: se nombra en la ficha, pero ya no suma.
- Lo que falta va con el valor del medio. Fuera del rango probado, la cuenta no sigue subiendo.

**Tamaño:** la ficha da el más común en tormentas parecidas; 1 de cada 10 pasó más o menos el doble. Del tamaño exacto se sabe poco desde el satélite: aun entre las que daban lo máximo, solo 1 de cada 10 llegó a 5 cm. Los textos y avisos no lo nombran. Que se la nombre chica, grande o muy grande sale de la cuenta de 4 cm o más (abajo).

## Límites

- **Son tormentas de otro país.** Para que viajen mejor, el ajuste separa lo propio de cada región. Ajustado solo con una mitad del país y probado en la otra, ordena igual de bien, pero el nivel puede errar hasta el doble. Con aire parecido al de la pampa, los porcentajes se cumplieron.
- **El radar también estima:** MESH y la rotación no son piedras medidas ni superceldas confirmadas.
- ERA5 tiene 1,5° de detalle y los modelos de la web, 0,25°.
- Repitiendo el 22 y 23 de diciembre de 2026, los núcleos de Santa Fe donde cayó granizo dan «media» y «alta»; de toda la región, 6 % da «alta» de granizo y 28 %, «media». La comparación con granizo informado acá está abajo.

## Una tormenta, un punto; y la supercelda clara (23/12/2026)

La supercelda de La Rioja del 23/12/2026 salía como cuatro o cinco tormentas a 7–20 km y con supercelda «media».

- **Juntar** (`juntar` y `unir`, `server/rumbo.ts`): las zonas de rayos a menos de 25 km de la más activa son la misma tormenta (el GLM ubica cada rayo con unos 10 km de error). Cada rayo se cuenta una vez. En las 1583 de Estados Unidos que quedan con dos zonas o más, la cuenta sigue bien: donde da 50 % o más, rotó el 62 %.
- **El mismo tope** (`server/providers/goes/partes.ts`): dos zonas a menos de 40 km que en 20 minutos tuvieron los mismos topes y ningún otro, también son una. Un tope sin ningún rayo cerca, con el resto de la nube activo y sin rayos faltantes, no es otra tormenta. Criterio de Nubento.
- **Supercelda clara** (`shared/peligros.ts`, `CORTANTE_CLARA`): con tope que sobresale o U/V fría, 5 rayos por minuto, SHIP de 0,3, índice de supercelda de 1 y cortante 0–6 km de 25 m/s, la probabilidad es alta aunque la cuenta quede corta. El radar vio rotación en 14 de 20 (70 %); las que ya daban alta, 66 % de 41. Son pocos casos. Con menos cortante no alcanza: con 20 m/s, menos de la mitad.
- **Tipo**: una zona con menos de la quinta parte de los rayos de la más activa no cuenta para decir «línea» o «multicelda».
- En la región, de 20:17 a 21:27 UTC: 7 de 797 puntos en «alta», todos de dos tormentas (La Rioja y una de Uruguay).

## El tope y el granizo, con casos de acá (23/12/2026)

**Con qué se comparó.** Los informes horarios de las estaciones argentinas (NOAA Global Hourly, 2018–2022): 232 episodios con granizo al norte de 42° S y a menos de 1600 m, y 480 tormentas sin granizo elegidas al azar en las mismas 61 estaciones. Cada uno pasó por el programa de Nubento con las nubes y rayos del GOES-16 y el aire de ERA5; quedaron 455 con una tormenta a menos de 45 km (182 con granizo). Es granizo de cualquier tamaño: el informe no lo mide.

**Qué salió.**

- **La altura del 0 °C faltaba en la cuenta.** Con el mismo tope, si está más abajo hay más nube donde crece la piedra y menos camino para derretirse. En las dos bases por separado resta: 0,6 por km en Estados Unidos y 0,7–0,9 acá. Se usa la de esa hora, no la más baja del día.
- **El tope pesa el doble en el granizo grande.** Para 2,5 cm o más, cada km suma 0,3; para 4 cm o más, 0,66. De eso sale ahora si se la nombra grande.
- **Solo, el tope dice poco acá:** el granizo informado cayó con topes de todas las alturas (AUC 0,56). Con más de 1,2 km sobre la tropopausa, 9 de 14.
- Cuántos grados sobresale, cuántas veces se repite, la U/V fría, la temperatura del tope y cuánto se enfría no mejoraron nada en ninguna de las dos bases.
- El agua en el aire ordenaba un poco mejor, pero no se usa: en el aire muy húmedo del Litoral no hay casos parecidos para probarla (con 45–55 mm y buen SHIP daba 37 % y pasó el 46 %; la del 0 °C da 46 %).

| | Orden (AUC), EE. UU. | Orden (AUC), Argentina |
|---|---|---|
| Antes | 0,856 | 0,645 |
| **Con el 0 °C** | **0,861** | **0,669** |

De cada nivel de granizo (muy baja, baja, media, alta) lo tuvo el 3, 20, 39 y 55 % en Estados Unidos (antes 3, 19, 37 y 58 %).

La mejora es chica. En los de acá, el porcentaje solo sirve para ordenar: se eligieron muchos más casos con granizo de los que hay. Los pesos son los de Estados Unidos, donde el radar da el tamaño; los de acá solo comprobaron.

**Tamaño, en las 460 que dan «media» o «alta»:** se la nombra grande si esa cuenta da 10 % o más, o si el tamaño más común pasa los 2 cm. Pasaron los 4 cm el 17 % de esas y el 11 % de las otras: del tamaño se sigue sabiendo poco. «Muy grande» queda para «alta» con la mitad o más en esa cuenta: 4 de 7.

**Estudios:** Bang y otros (2025, https://ntrs.nasa.gov/citations/20250010299): de lo que se ve en el infrarrojo, la diferencia entre el tope y la tropopausa fue lo que más se relacionó con el granizo grande. Bruick y otros (2019, https://pmc.ncbi.nlm.nih.gov/articles/PMC7241597): en el centro de Argentina, las tormentas con más chance de granizo son 1 a 2 km más altas que las otras.

Las cuentas están en `scripts/calibracion/argentina/`.

### Topes claros con pocos rayos (23/12/2026)

En La Rioja, nubes que pasaban la tropopausa 1 o 2 km, con SHIP de 1 y 60 nudos de cortante, salían «baja» o «muy baja» porque el satélite les contaba de 1 a 5 rayos por minuto. En los núcleos de Estados Unidos con un tope que sobresale y SHIP de 0,5 o más:

| Rayos por minuto | Casos | Tuvieron 2,5 cm o más | Decía la cuenta |
|---|---|---|---|
| 1 a 5 | 15 (11 fechas) | 80 % | 28 % |
| 5 o más | 99 (43 fechas) | 51 % | 58 % |

- El detector de rayos (GLM) ve menos en las tormentas más fuertes: los rayos son chicos, salen abajo y los tapa la nube. Se midió en Córdoba con antenas en el suelo (campaña RELAMPAGO, 2018 y 2019: https://par.nsf.gov/biblio/10183708 y https://doaj.org/article/c47954af36e948fc807018410ac63aca): vio el 75 % en general y el 51 % en las que tienen las cargas al revés.
- Con el tope de ahora lo tuvieron 60 de cada 100, lo mismo que las que ya salían «alta»: pasan a «alta». Con un tope de hace 10 o 20 minutos, 48: «media» por lo menos.
- Con menos SHIP, o sin un tope que sobresalga, no cambia nada: ahí, con pocos rayos, solo lo tuvo el 12 %.
- La supercelda sigue la misma regla, y necesita además los 25 m/s de cortante. De esas con pocos rayos hay un solo caso, así que ahí pesa lo físico más que la cuenta.
- Son pocos casos, y en Argentina había solo 2 con menos de 5 rayos (ninguno con granizo informado): hay que volver a mirarlo cuando haya más.

**El tamaño (23/12/2026).** A Nubento le mandaron una foto de La Rioja con piedras de unos 5 a 7 cm (a ojo, contra la mano) mientras la ficha decía «~2 cm».

- La ficha mostraba solo lo de la mitad de los casos. Ahora va el rango, como en las ráfagas: lo de la mitad y lo que pasó 1 de cada 10.
- Con un tope claro el tamaño salía corto. En las 58 con el tope de ahora la mitad llegó a 3 cm y 1 de cada 10 pasó los 5,4; en las 56 con el de hace un rato, 2,3 y 4,9. Ahora no baja de 3 a 5,5 cm y de 2,5 a 5 cm.
- La foto es un solo caso, sin hora ni lugar exactos: sirvió para encontrar el error, no para ajustar los números.
