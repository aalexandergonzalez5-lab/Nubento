# Granizo, supercelda y lluvia intensa: comparación con el radar

Hasta diciembre de 2026 estas probabilidades salían de sumar puntos puestos a ojo. Ahora los pesos salen de comparar **11.385 núcleos de tormenta** con lo que vio un radar. Código: `PESOS`, `RANGO` y `CORTES` en `shared/peligros.ts`. Cuentas: `scripts/calibracion/`.

## Con qué se comparó

En Argentina no hay un radar público con esos datos, así que se usaron tormentas de **Estados Unidos**: 228 momentos con tormentas, de tarde y de noche, elegidos al azar entre marzo y octubre de 2021 y 2022. No se eligieron por ser severos.

- **Nubes y rayos:** GOES-16 (canal 13, cuatro imágenes) y GLM, los mismos datos que usa Nubento. Se espejaron al hemisferio sur y pasaron por **el mismo programa** que corre en la web.
- **Aire:** ERA5 de la hora anterior, con las mismas fórmulas.
- **Radar:** [MRMS de la NOAA](https://noaa-mrms-pds.s3.amazonaws.com/index.html). Se tomó lo más fuerte bajo cada núcleo, siguiéndolo, desde 20 minutos antes hasta 40 después.

| Qué | Qué cuenta como «lo tuvo» | De todas |
|---|---|---|
| Granizo | tamaño por radar (MESH) de 2,5 cm o más | 12 % |
| Supercelda | rotación en niveles medios de 0,010 1/s o más, con granizo de 2 cm o más | 7 % |
| Lluvia intensa | 50 mm o más en una hora | 16 % |

## Qué cambió

Cuántas lo tuvieron, de las que decían cada palabra:

| | muy baja | baja | media | alta | Casos que quedan en media o alta |
|---|---|---|---|---|---|
| Granizo, antes | 7 % | 24 % | 44 % | 52 % | 8 % |
| **Granizo, ahora** | 3 % | 18 % | 38 % | 56 % | **39 %** |
| Supercelda, antes | 6 % | 23 % | 43 % | 49 % | 7 % |
| **Supercelda, ahora** | 2 % | 19 % | 38 % | 49 % | **33 %** |
| Lluvia, antes | 7 % | 13 % | 28 % | 53 % | 48 % |
| **Lluvia, ahora** | 6 % | 18 % | 34 % | 67 % | **52 %** |

Antes casi todo el granizo grande y las superceldas se quedaban en «baja». Esta tabla usa los pesos finales sobre los mismos casos. En días que el ajuste no vio, el orden (AUC: 0,5 es azar, 1 es perfecto) da 0,82 en granizo (antes 0,68), 0,86 en supercelda (0,62) y 0,77 en lluvia (0,69).

## Qué pesa

- **Granizo:** cuánto se enfría el aire entre 700 y 500 hPa, SHIP, altura del tope respecto de la tropopausa y rayos.
- **Supercelda:** lo mismo, con el índice de giro y la cortante en lugar de SHIP.
- **Lluvia intensa:** qué tan lento va, la lluvia del satélite, el ancho de esa zona, la altura del tope y los rayos.
- **«Alta» de granizo y de supercelda pide además una señal** en el tope o los rayos: con señal se cumplió más o menos la mitad de las veces y sin ella, bastante menos.
- **El desvío a la izquierda no mejoró nada** (6 contra 4 %, en solo 265 núcleos con el dato): se nombra en la ficha, pero ya no suma.
- **Pocos rayos no descartan granizo si el aire es muy bueno:** con SHIP de 0,64 o más, un enfriamiento de 7 °C/km o más y 2 a 5 rayos por minuto (97 núcleos), el 46 % lo tuvo.
- Lo que falta va con el valor del medio. Fuera del rango probado, la cuenta no sigue subiendo.

**Tamaño:** la ficha da un rango. El primer número es el de la mitad de las tormentas parecidas; el segundo quedó por encima del radar en 9 de cada 10. Del tamaño exacto se sabe poco desde el satélite: aun entre las que daban lo máximo, solo 1 de cada 10 llegó a 5 cm. Por eso «muy grande» casi no sale.

## Límites

- **Son tormentas de otro país.** Para que viajen mejor, el ajuste separa lo propio de cada región. Ajustado solo con una mitad del país y probado en la otra, ordena igual de bien, pero el nivel puede errar hasta el doble. Con aire parecido al de la pampa, los porcentajes se cumplieron.
- **El radar también estima:** MESH y la rotación no son piedras medidas ni superceldas confirmadas.
- ERA5 tiene 1,5° de detalle y los modelos de la web, 0,25°.
- **En días de brote salen más «media» y «alta»** que antes: repitiendo el 22 y 23 de diciembre de 2026, 13 % de los núcleos da «alta» de granizo y 36 %, «media» (antes 8 y 10 %).
- Con las tormentas del 22 y 23 de diciembre de 2026, los núcleos de Santa Fe donde cayó granizo dan «media» y «alta» de granizo y de supercelda. Falta comparar con denuncias de acá.
