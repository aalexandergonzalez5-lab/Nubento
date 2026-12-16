# Fuente: WebMet / OHMC — radar (investigación en curso)

Relevado el 16/12/2026. **Todavía no hay nada integrado**: la API no se pudo verificar desde el entorno de
desarrollo (ver abajo). Este documento separa lo comprobado, lo que sale de código de terceros y lo que es hipótesis.

## Comprobado

- `https://webmet.ohmc.ar/` y `https://webmet.ohmc.ar/api/v1/` responden **403 Forbidden** (nginx/1.31.8, HTML
  genérico) al contenedor de Claude Code (IP de datacenter, fuera de Argentina), 16/12/2026 21:03 UTC.
  No sabemos si se bloquea por IP o región, por tipo de cliente o en general. **No intentamos esquivarlo.**
- Consecuencia de arquitectura: Nubento procesa en el servidor (ver README). **Si el servidor de producción también
  recibe 403, WebMet no se puede usar como está** y habría que pedirle acceso al OHMC. Es lo primero a despejar.

## Visto en el visor (URLs copiadas del navegador, 16/12/2026)

Pedidos que hace hoy el visor de WebMet. La forma del pedido está confirmada; **la respuesta todavía no la vimos**
(desde el contenedor sigue dando 403, también en `/cogs/latest`).

```
GET /api/v1/cogs?product_key=DBZH&page_size=100&start_time=2026-12-16T19:40:00.000Z&end_time=2026-12-16T21:10:00.000Z
                &vol_nr=01&vol_nr=02&strategy=0315&radar_code=RMA2
GET /api/v1/cogs/latest?radar_code=RMA14&product_key=DBZH&vol_nr=01&vol_nr=02&strategy=0315
GET /api/v1/frames/{cogId}/image.png?colormap={NOMBRE_CMAP}&vmin={VALOR}&vmax={VALOR}
```

Lo que se puede leer de esas URLs:

- **`cogId` sale de `/cogs`**: la lista de COG (Cloud-Optimized GeoTIFF, uno por barrido) se consulta por radar,
  producto, ventana de tiempo, estrategia y volumen; después `frames/{cogId}/image.png` lo pinta como PNG.
- **Hay consulta por rango de tiempo** (`start_time`/`end_time` en ISO UTC): sirve para armar animaciones y bajar
  históricos. Cuánto hacia atrás se puede ir, no lo sabemos.
- **`/cogs/latest`** da lo último de un radar: alcanza para el sondeo periódico sin pedir la lista entera.
- **`DBZH`**: es el nombre estándar ODIM de la reflectividad horizontal (dBZ). Que acá signifique eso es hipótesis
  razonable; no sabemos si es el barrido más bajo o otra cosa. Es distinto del `COLMAX` que usa el código de terceros.
- **`strategy=0315` y `vol_nr=01/02`**: coinciden con la forma en que se nombran los archivos de los radares RMA
  (estrategia de escaneo + número de volumen). Que cada volumen sea un barrido distinto (corto alcance / vigilancia)
  encaja con lo que dice el código de terceros, pero falta confirmarlo con la respuesta real.
- **`radar_code`**: `RMA2`, `RMA14` (además de `RMA1` en el código de terceros). La lista completa sale de `/radars`.

## Según código de terceros (sin verificar)

Fuente: `familygw/chusmeteo` (TUI en Go, público en GitHub, `internal/api/ohmc.go` y su test). Dice usar
"la API pública del visor WebMet" y "el mismo pedido que hace el visor del Observatorio".

| Pedido | Respuesta (según ese código) |
|---|---|
| `GET /api/v1/radars?active_only=true` | `{ radars: [{ code, title, center_lat, center_long, … }] }` — RMA1 Córdoba, Ezeiza, Paraná… |
| `GET /api/v1/frames?radar_code=…&product_key=COLMAX&page_size=N` (ruta exacta no vista) | lista de cuadros `{ id, observation_time, radar_coverage_m, bbox: {min_lon,min_lat,max_lon,max_lat} }` |
| `GET /api/v1/colormap/info/COLMAX?colormap=OHMC_dBZ` | `{ vmin, vmax, colors: ["#rrggbb", …] }` |
| `GET /api/v1/frames/{id}/image.png?colormap=OHMC_dBZ&vmin=-30&vmax=70` | PNG de **473×473 px** |

- **COLMAX**: máximo de reflectividad en la columna; según ese código, "filtrado, sin los ecos fijos de las sierras".
- Cada radar **alterna barridos**: los de vigilancia (400+ km, menos detalle) aparecen mezclados en la lista. Ese
  código pide el doble de cuadros y descarta los de vigilancia. Con 10 cuadros en ~100 min, el paso de los
  barridos útiles sería de **~10 min** por radar (inferido).

## Georreferenciación: el punto crítico

`bbox` alcanza para ubicar la imagen **solo si sabemos en qué proyección está**:

- 2 × `radar_coverage_m` (236 460 m) / 473 px = **999,8 m/px**. Y el bbox del test (≈ 485 × 467 km) también es
  casi cuadrado en km. Eso apunta a una **grilla métrica de 1 km centrada en el radar** (p. ej. azimutal
  equidistante), no a una grilla lat/lon. Los valores del bbox de ese test parecen redondeados, así que es una pista,
  no una prueba.
- MapLibre (`image` source) estira la imagen entre 4 esquinas **en Web Mercator**. Aun si el PNG fuera una grilla
  lat/lon, en un radar de ~4,2° de latitud el centro quedaría corrido **~2,6 km** (calculado). Si es métrica, el
  error es otro y hay que medirlo.
- Para nowcasting 2–3 km importan (≈ 5 min de diferencia en la llegada a una ciudad), así que **el servidor va a
  reproyectar cada cuadro a Web Mercator** antes de mandarlo. Con 473² px es barato, pero exige conocer la
  proyección exacta: buscarla en el GeoTIFF (si se puede bajar), en `openapi.json` o preguntarle al OHMC.

## Los 20 puntos del encargo: estado

| # | Tema | Estado |
|---|---|---|
| 1 | Endpoints | `/cogs`, `/cogs/latest` y `frames/{cogId}/image.png` vistos en el visor; `/radars`, `/frames`, `/colormap/info` por terceros. Falta la lista completa (el script busca OpenAPI y las rutas del JS del visor) |
| 2–3 | Productos y cómo se identifican | `product_key` (`DBZH` en el visor, `COLMAX` en terceros) + `strategy` + `vol_nr`; faltan los demás |
| 4 | `cogId` | id de un COG de la lista `/cogs` (por la forma de los pedidos del visor) |
| 5–6 | Respuestas y formatos | JSON + PNG según terceros; sin verificar |
| 7 | Resolución | ~1 km/px inferido; temporal ~10 min por radar inferido |
| 8 | Frecuencia | idem; medir con `observation_time` |
| 9 | Cobertura | radares SINARAME/RMA activos; ~236 km de radio cada uno |
| 10–12 | Parámetros, paletas, `vmin`/`vmax` | `OHMC_dBZ`, `-30..70` usados por terceros; el script pide dos escalas para comparar |
| 13–14 | Históricos y secuencias | sí: `/cogs` acepta `start_time`/`end_time`; profundidad desconocida |
| 15–16 | Georreferencia y proyección | `bbox` lat/lon; proyección **desconocida** (ver arriba) |
| 17 | Límites de pedidos | desconocido; 403 desde datacenter |
| 18 | Autenticación | terceros no usan; el 403 podría cambiar eso |
| 19–20 | Licencia, condiciones, restricciones | **desconocidas**. Hay que preguntarle al OHMC antes de usarlo en producción |

## Próximos pasos

1. **Correr `node scripts/relevar-webmet.ts` desde una conexión en Argentina** (tu PC alcanza). Hace ~15 pedidos en
   secuencia y guarda las respuestas en `server/test/fixtures/webmet/` junto con `relevamiento.json`.
2. Correrlo también desde donde vaya a estar el servidor de Nubento, para saber si el 403 depende de la IP.
3. Escribirle al OHMC: condiciones de uso, atribución, límites, si hay acceso para servicios y en qué proyección
   están los cuadros.
4. Con datos reales: adaptador `server/providers/ohmc/` (radares → cuadros → reproyección → PNG/WebP con caché),
   animación temporal en el cliente y leyenda en dBZ con la paleta de `colormap/info`.

## Para nowcasting

COLMAX sirve para **detectar y seguir núcleos** (incluidos los altos, típicos de granizo). No es tasa de lluvia: pasar
de dBZ a mm/h necesita una relación Z-R y tiene error grande con granizo. Hay que mostrarlo como **reflectividad
observada**, no como lluvia medida.
