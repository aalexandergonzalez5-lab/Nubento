# Núcleos de tormenta y para dónde van

Código: `server/celdas-rayos.ts` (los núcleos), `server/rumbo.ts` (el rumbo), `server/viento-rumbo.ts` (el viento de los modelos).

## Qué estaba mal

El rumbo salía de comparar la nube entera con la imagen anterior. Lo que se ve moverse ahí es el yunque, que el viento de arriba estira
para su lado aunque la tormenta vaya para otro. En las nubes grandes se usaban los rayos, pero una medición por tormenta y sin
comparar con nada: cuando fallaba, la flecha apuntaba a cualquier parte.

## Cómo se hace ahora

1. **Núcleos**: donde se juntan los rayos de los últimos 10 min (10 o más a 22 km), separados por 30 km o más.
2. **Medición**: el corrimiento que mejor hace coincidir los rayos de ahora con los de hace 15 min.
3. **Viento**: el medio entre 850 y 250 hPa del ECMWF (pesos 0,2 / 0,3 / 0,3 / 0,2), corrido 3 m/s a la izquierda de la cortante
   850–500 hPa. La idea es de [Bunkers y otros 2000](https://www.weather.gov/media/unr/soo/scm/BKZTW00.pdf): viento medio más desvío. Allá
   son 7,5 m/s y solo para superceldas; acá es un promedio de todas.
4. **Se juntan**: cuánto se aparta del viento cada tormenta y sus vecinas (campana de 60 km, también las de hace 10 y 20 min), con la
   mediana geométrica, para que una medición disparatada no mande.

El signo de supercelda (irse a la izquierda del viento) sigue usando la medición propia, sin juntarla con las vecinas.

## Cuánto acierta

Contra el rumbo medido media hora después, en días con tormentas en Argentina. «Mal»: más de 45° de diferencia. Los valores del
método se eligieron mirando estos mismos días, así que en otros puede ser algo peor.

| día | mal, medición sola | mal, ahora | sin rumbo antes |
|---|---|---|---|
| 19/2/2026 (casi quietas) | 38 % | 36 % | 18 % |
| 1/12/2026 | 24 % | 16 % | 17 % |
| 13/12/2026 | 22 % | 15 % | 19 % |
| 19/12/2026 | 25 % | 19 % | 16 % |

Llevando cada una media hora con su rumbo, entre 79 y 86 % cae a 25 km o menos de un núcleo.

Ahora ninguna queda sin rumbo si hay viento de los modelos. No se midió contra el corrimiento de la nube entera, que era peor.
Las que van a menos de 10 km/h no llevan flecha: dice «casi quieta».

**Núcleos**, contra los de lluvia de 30 mm/h o más del radar en 52 escenas de EE. UU.: antes encontraba 66 % y ahora 81 %. Una parte se perdía porque había un tope de 40 núcleos por vez. A cambio, de los que
marca, 40 % no tiene lluvia de 10 mm/h a menos de 15 km (antes 34 %): tienen rayos, pero la lluvia es más débil o está corrida.

Sin rayos no hay núcleo: una tormenta que recién nace aparece cuando empieza a tirar.
