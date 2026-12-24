# Departamentos en el mapa

Provincias y departamentos se ven a cualquier distancia. Los dibuja un solo archivo nuestro, `src/map/limites.json`, que arma
`scripts/build-limites.mjs` y usa `src/map/basemaps.ts`. Pesa unos 150 KB comprimido, lleva la versión en el nombre y queda guardado en el
equipo: se baja una vez y no depende de que lleguen los cuadros del mapa. De cerca siguen los límites del mapa de fondo (OpenFreeMap), con más detalle.

| Qué | Archivo nuestro | Después | Fuente |
| --- | --- | --- | --- |
| Provincias y estados de Sudamérica; departamentos de Uruguay y Paraguay (`pr`) | hasta zoom 7 | mapa de fondo | OpenStreetMap (ODbL) |
| Argentina: departamentos y partidos (`ar`) | hasta zoom 9 | mapa de fondo | OpenStreetMap (ODbL) |
| Chile: provincias (`cl`) | hasta zoom 9 | mapa de fondo | OpenStreetMap (ODbL) |
| Sur de Brasil (PR, SC, RS): municipios (`br`) | siempre | | IBGE, API de malhas |

De lejos los departamentos van más finos y suaves, y sin borde, para no tapar las nubes.

Se apagan con «Resaltar límites y ciudades», en Ajustes.

Van con dos trazos: línea oscura y borde claro (en el modo oscuro, al revés), por encima de las nubes, para que se vean sobre cualquier color
del satélite. Provincias y países usan lo mismo, más gruesos. El mapa de tiempo severo (`src/inicio/riesgo-mapa.ts`) usa el mismo archivo.
