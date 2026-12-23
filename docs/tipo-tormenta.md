# Tipo de tormenta

Al tocar una tormenta (cualquier parte del núcleo, sin prender ninguna capa), la ficha dice qué tipo es lo más probable, qué otra cosa podría ser y por qué (`shared/tipo-tormenta.ts`).
**Es un criterio de Nubento: acá no hay un radar público para compararlo.** El satélite no ve la rotación ni la estructura de la lluvia, por eso
una supercelda nunca pasa de «probable».

| Tipo | Qué la define acá |
|---|---|
| Celda simple | una sola zona de rayos, nube chica, poca edad; suma si el viento cambia menos de 10 m/s entre 0 y 6 km |
| Multicelda | dos zonas de rayos o más (separadas 35 km o más), varios topes que sobresalen, nube de 2000 km² o más, sin chance media de supercelda |
| Supercelda | la chance de supercelda de `shared/peligros.ts` (señales del tope, rayos y ambiente) desde media, fuera de un sistema |
| SCM | zona de rayos de 100 km o más con tres celdas o más y nube de 10 000 km²; o una nube de 30 000 km² |
| Línea | lo anterior, tres veces más larga que ancha |

- **Supercelda adentro:** en multiceldas y sistemas se mira cada celda de rayos con su ambiente (`server/nucleos.ts`): «podría» o «es probable».
- **CCM:** nube de 100 000 km² o más. Se dice que tiene ese tamaño; faltaría que dure 6 h y sea redondeada (Maddox 1980).
- **LP, clásica o HP:** se cuentan señales, porque ninguna sola alcanza (abajo). Sale con chance de supercelda, y una LP también si la
  supercelda es lo segundo más probable. Siempre como posibilidad.
- **Lo que falta no resta.** Sin modelos se avisa y no se dice «muy probable» en una tormenta con señales.

## Supercelda o multicelda (23/12/2026)

Una supercelda en La Rioja salía «multicelda» porque el GLM le veía cuatro zonas de rayos, y cada zona de más le restaba. En la comparación
con el radar eso no se cumple: con chance media, hubo rotación en el 45 % de las tormentas de una o dos zonas y en el 48 % de las de tres
o más (86 tormentas). Ahora:

- Con chance media o alta, las zonas y los topes de más ya no le restan, y sale «supercelda» («podría ser» o «probable», igual que la ficha).
- El yunque de una sola tormenta puede pasar los 30 000 km²: si la zona con rayos mide menos de 100 km, no se la llama SCM.
- Con chance baja nada cambia: las multiceldas comunes siguen siendo multiceldas.

## LP y HP

Señales de **LP** (poca lluvia): viento en 250 hPa de 25 m/s o más respecto de la tormenta, base de la nube a 1500 m o más, avanza a 45 km/h
o más, zona de lluvia de menos de 20 km de ancho. Pide tres. Con lluvia intensa de probabilidad alta no se dice.
**HP** pide las tres: menos de 18 m/s, menos de 30 km/h y 30 km o más de ancho. El resto, clásica.

En las 847 superceldas de Estados Unidos vistas por radar ([calibracion-tormentas.md](calibracion-tormentas.md)):

| Señales de LP | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|
| Tormentas | 173 | 357 | 237 | 67 | 13 |
| Dejaron menos de 30 mm en 1 h | 9 % | 18 % | 23 % | 36 % | 69 % |

Con las tres de HP (58 tormentas), el 69 % pasó los 50 mm; con dos, el 41 %. El viento de arriba solo casi no separa. Los cortes se
eligieron con estos mismos casos, y «poca lluvia» no es lo mismo que una LP confirmada: por eso es «podría ser».

La base sale de las estaciones a 60 km sin lluvia y, si no hay, del modelo (125 m por grado entre temperatura y rocío).

**Caso del Gran Buenos Aires, 23/12/2026, de 16:47 a 17:27:** venía sola, con hasta 11 rayos por minuto, a unos 75 km/h y corrida a la
izquierda del viento. Morón midió 31 °C con rocío de 16 (base a unos 1900 m) y a las 17:57 informó tormenta con lluvia débil, mientras el
satélite había estimado 28 a 43 mm/h. Es compatible con una LP; sin radar no se puede confirmar.

Fuentes: SCM de 100 km y CCM, Glosario de la AMS; cortante de 0 a 6 km (menos de 20 nudos no organiza, 40 o más superceldas), hoja de
pronóstico del NWS Louisville; LP y HP, Rasmussen y Straka (1998), Monthly Weather Review 126. Los cortes, los puntos y los
tamaños de nube son de Nubento.

## Cuánto se guarda

Nubes, tormentas, rayos, lluvia, avisos y cartas: unas 24 h, y se van borrando a medida que las cumplen (con 1 o 2 h de margen para que la
barra llegue justo). `server/limpieza.ts` repasa cada hora las carpetas de nubes, rayos y lluvia por si algo se escapó.
Las lecturas de estaciones se guardan 31 días, porque de ahí salen los historiales y los tops.
