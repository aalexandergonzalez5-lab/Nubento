# Departamentos en el mapa

El mapa de fondo (OpenFreeMap) trae los departamentos recién desde zoom 9. De más lejos los dibuja `public/limites.json`, que arma
`scripts/build-limites.mjs` y usa `src/map/basemaps.ts`.

| País | Qué se ve | Desde | Fuente |
| --- | --- | --- | --- |
| Argentina | Departamentos y partidos | zoom 5 | OpenStreetMap (ODbL) |
| Chile | Provincias (las regiones ya estaban) | zoom 5 | OpenStreetMap (ODbL) |
| Sur de Brasil (PR, SC, RS) | Municipios | zoom 6,5 | IBGE, API de malhas |
| Uruguay y Paraguay | Departamentos | siempre | Vienen en el mapa de fondo como provincias |

Se apagan con «Resaltar límites y ciudades», en Ajustes.

Van con dos trazos: línea oscura y borde claro (en el modo oscuro, al revés), por encima de las nubes, para que se vean sobre cualquier color
del satélite. Provincias y países usan lo mismo, más gruesos. El mapa de tiempo severo (`src/inicio/riesgo-mapa.ts`) usa el mismo archivo.
