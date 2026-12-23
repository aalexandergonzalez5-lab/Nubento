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
- **Lo que falta no resta.** Sin modelos se avisa y no se dice «muy probable» en una tormenta con señales.

## Supercelda o multicelda (23/12/2026)

Una supercelda en La Rioja salía «multicelda» porque el GLM le veía cuatro zonas de rayos, y cada zona de más le restaba. En la comparación
con el radar eso no se cumple: con chance media, hubo rotación en el 45 % de las tormentas de una o dos zonas y en el 48 % de las de tres
o más (86 tormentas). Ahora:

- Con chance media o alta, las zonas y los topes de más ya no le restan, y sale «supercelda» («podría ser» o «probable», igual que la ficha).
- El yunque de una sola tormenta puede pasar los 30 000 km²: si la zona con rayos mide menos de 100 km, no se la llama SCM.
- Con chance baja nada cambia: las multiceldas comunes siguen siendo multiceldas.

Fuentes: SCM de 100 km y CCM, Glosario de la AMS; cortante de 0 a 6 km (menos de 20 nudos no organiza, 40 o más superceldas), hoja de
pronóstico del NWS Louisville. Los puntos y los tamaños de nube son de Nubento.

## Cuánto se guarda

Nubes, tormentas, rayos, lluvia, avisos y cartas: unas 24 h, y se van borrando a medida que las cumplen (con 1 o 2 h de margen para que la
barra llegue justo). `server/limpieza.ts` repasa cada hora las carpetas de nubes, rayos y lluvia por si algo se escapó.
Las lecturas de estaciones se guardan 31 días, porque de ahí salen los historiales y los tops.
