# Fuente: WebMet / OHMC — radar (investigación en curso)

Relevado el 16/12/2026 con respuestas reales copiadas por el usuario desde su conexión (desde el entorno de
desarrollo WebMet responde 403). **Integrado** en `server/providers/webmet/` y `src/radar/` (ver "Integración").
Este documento separa lo comprobado, lo que sale de código de terceros y lo que es hipótesis.

## Comprobado

- `https://webmet.ohmc.ar/` y `https://webmet.ohmc.ar/api/v1/` responden **403 Forbidden** (nginx/1.31.8, HTML
  genérico) al contenedor de Claude Code (IP de datacenter, fuera de Argentina), 16/12/2026 21:03 UTC.
  No sabemos si se bloquea por IP o región, por tipo de cliente o en general. **No intentamos esquivarlo.**
- **Actualización 16/12/2026 22:17 UTC: desde el mismo contenedor WebMet respondió 200** a `/radars`, `/cogs`,
  `/colormap/info` y a las teselas, con el mismo User-Agent honesto de siempre (`Nubento/0.1 …`). No sabemos por
  qué cambió (¿bloqueo temporal?). Puede volver a pasar: el servidor muestra el estado de la fuente si falla.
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

## Respuesta real de `/cogs/latest` (RMA14, copiada por el usuario, 16/12/2026)

Guardada en `server/test/fixtures/webmet/cogs-latest-RMA14-pegado.json`. Campos y lo que dicen:

| Campo | Ejemplo | Qué significa / para qué sirve |
|---|---|---|
| `id` | `7521793` | el **`cogId`** que usan `frames/{id}/image.png` y `tiles/{id}/…` |
| `observation_time` | `2026-12-16T21:17:35Z` | hora del barrido, en UTC |
| `file_name` | `RMA14_0315_01_20261216T211735Z_DBZH.tif` | **confirma** la nomenclatura radar_estrategia_volumen_hora_producto; el dato es un GeoTIFF |
| `elevation_angle` | `0.0` | ¿barrido más bajo o valor de relleno? a confirmar |
| `data_min` / `data_max` | `11.0` / `25.9` | rango de dBZ presente en el barrido: permite saber **sin bajar la imagen** si hay ecos fuertes (acá máx. 26 dBZ: lluvia débil) |
| `cog_data_type` | `raw_float` | el COG guarda **valores reales en dBZ**, no colores: la paleta se aplica al pedir la imagen |
| `cog_cmap`, `cog_vmin`, `cog_vmax` | `grc_th`, `-20`, `70` | paleta y escala por defecto; `vmin`/`vmax` serían el rango de dBZ que cubre la paleta |
| `bbox`, `radar_coverage_m` | ±236 160 m | ver georreferenciación |
| **`tile_url`** | `/api/v1/tiles/7521793/{z}/{x}/{y}.png` | **teselas XYZ**, el formato que MapLibre usa directo |

### Con tormenta (RMA18, RMA10, RMA17, 16/12/2026 ~21:50 UTC)

Guardadas en `server/test/fixtures/webmet/cogs-latest-tormenta-pegado.json`, con alerta amarilla por tormentas del
SMN en La Pampa y el sudoeste de Buenos Aires.

- `data_max`: **62 dBZ** en RMA18 Santa Isabel, 53 en RMA10 Espora y 41 en RMA17 Alejandro Roca. Coincide con las
  alertas: `data_max` sirve como indicador rápido de "hay tormenta fuerte en este radar".
- `data_min` ≈ **11,0 dBZ en los cuatro barridos vistos**: parece un umbral; los valores menores no se guardan (quedan
  sin dato y, en las teselas, transparentes). Explicaría la tesela "en blanco" de RMA14. A confirmar.
- Los cuatro `/cogs/latest` devolvieron `vol_nr` 01 aunque se pidió 01 y 02.
- **Demora**: barridos de 21:29–21:34 UTC copiados alrededor de las 21:50 UTC, o sea unos 15–20 min entre la
  observación y lo que se ve (incluye el tiempo que tardó en copiarse). Medir bien con el script: es clave para el
  nowcasting.

### Lo que cambia `tile_url`

- Las teselas `{z}/{x}/{y}` son el esquema estándar de los mapas web, en **Web Mercator** (lo habitual en servidores de
  COG tipo TiTiler). Si es así, WebMet ya reproyecta y **MapLibre las puede dibujar como `raster` source sin
  procesamiento nuestro**: sin el problema de las 4 esquinas y bajando solo lo que se ve en pantalla.
  Falta verificar que encajen bien sobre el mapa (comparar con el visor).
- Si las teselas tienen CORS abierto, el **navegador del usuario** podría pedirlas directo a WebMet, y el 403 a
  datacenters no afectaría la capa visual. El script ahora pide un par de teselas y registra
  `access-control-allow-origin`. Igual hay que tener el visto bueno del OHMC: es su servidor el que recibiría el tráfico.
- Para **nowcasting** (estimar movimiento) el servidor necesitaría los **valores en dBZ**, no colores. Con
  `raw_float` el dato existe; falta saber si el `.tif` se puede bajar (no hay endpoint conocido para eso).

## Radares (`/radars?active_only=true`, respuesta real copiada por el usuario, 16/12/2026)

Guardada en `server/test/fixtures/webmet/radars-pegado.json`. **21 radares activos**: AR5 Pergamino, AR7 Paraná,
RMA1 Córdoba, RMA2 Ezeiza, RMA3 Las Lomitas, RMA4 Resistencia, RMA5 Bernardo de Irigoyen, RMA6 Mar del Plata,
RMA7 Neuquén, RMA8 Mercedes, RMA9 Río Grande, RMA10 Espora, RMA11 Termas de Río Hondo, RMA12 Las Grutas,
RMA14 Bolívar, RMA15 Patquía, RMA16 Villa Reynolds, RMA17 Alejandro Roca, RMA18 Santa Isabel, RMA19 Santa Rosa
(Mendoza), RMA20 Las Lajitas.

- Campos: `code`, `title`, `description`, `center_lat`, `center_long`, `img_radio` (240, en km), `is_active`,
  `detail_view_enabled` (falso solo en AR5) y `extent`.
- `extent` es una **caja simple** de ±240 km convertida a grados en la latitud del radar (verificado: 240,0 km
  exactos). Sirve para saber qué radares cubren un punto, no para ubicar la imagen.
- **Proyección de `image.png`, verificada con el centro exacto de RMA14**: un cuadrado azimutal equidistante de
  ±236,16 km centrado en el radar reproduce el `bbox` del COG con diferencias de 0,4–0,7 km en tres bordes y 3 km en
  el sur (esfera, no elipsoide). Con Web Mercator la diferencia es de ~5–6 km.
- AR5 y AR7 no siguen la nomenclatura RMA: puede que usen otra `strategy` en `/cogs`. Sin probar.
- Cobertura: Patagonia sur casi sin radar (solo Río Grande). Ahí Nubento va a necesitar satélite.

## Paletas (`/colormap/info`, respuesta real copiada por el usuario, 16/12/2026)

`GET /api/v1/colormap/info/DBZH?colormap=grc_th` responde
`{ product_key, colormap, vmin, vmax, colors: [...], ticks: [{value, color}], available_colormaps: [...] }`.
Guardada en `server/test/fixtures/webmet/colormap-info-DBZH-grc_th-pegado.json`.

- **Paletas disponibles** para DBZH: `grc_th`, `grc_th2`, `grc_g`, `OHMC_dBZ`.
- `grc_th`: tabla de colores entre **−30 y 70 dBZ**, ≈ 0,4 dBZ por color. Casi blanca de −30 a −10, celestes y azules
  hasta ~10, y después verde → amarillo → naranja → rojo → magenta (70).
- La copia quedó con **253 colores**; la original probablemente tenga 256 (se perdieron algunos al copiar). Para la
  leyenda alcanza; para invertir colores exactos hay que bajarla con el script (ahora baja las 4 paletas).
- **Rarezas a aclarar**: los `ticks` no coinciden exacto con `colors` (en −30 y −20 dicen `#000080` y `#000000`, pero la
  tabla ahí es blanca), y esta respuesta usa `vmin=-30` mientras `/cogs/latest` informa `cog_vmin=-20`.
- **Para paletas propias y daltónicos**: las teselas vienen pintadas. Para repintarlas hay que pasar cada color a dBZ.
  Es viable solo si las teselas usan **exactamente** los colores de la tabla (el script lo mide: `enPaleta`). Por encima
  de 0 dBZ no hay colores repetidos, pero los vecinos difieren muy poco (distancia RGB mínima 2,2 en ~10 dBZ), así que
  cualquier mezcla o compresión arruina la inversión. Si `grc_g` resultara ser escala de grises, sería la mejor base
  para repintar (a confirmar).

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

> Con `tile_url` esto deja de ser crítico para mostrar el radar (ver arriba). Sigue importando si algún día se usan
> `image.png` o el GeoTIFF en el servidor.

**Verificado con el bbox real de RMA14**: coincide (diferencias de 1–3 km, que pueden venir de usar elipsoide en
vez de esfera) con la envolvente lat/lon de un **cuadrado de ±236,16 km en metros** alrededor del radar
(centro estimado −36,158, −61,070). Una grilla lat/lon de ±236 km daría 5,25° de ancho; WebMet da 5,40° y el
cuadrado métrico, 5,41°. O sea: `image.png` está en una proyección métrica centrada en el radar
(probablemente azimutal equidistante) y **no se puede pegar con 4 esquinas**.

El análisis previo, con los datos del código de terceros:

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
| 5–6 | Respuestas y formatos | **`/cogs/latest` visto** (JSON, ver arriba); COG GeoTIFF `raw_float`; PNG por cuadro y teselas XYZ |
| 7 | Resolución | ~1 km/px inferido; temporal ~10 min por radar inferido |
| 8 | Frecuencia | idem; medir con `observation_time` |
| 9 | Cobertura | radares SINARAME/RMA activos; ~236 km de radio cada uno |
| 10–12 | Parámetros, paletas, `vmin`/`vmax` | **visto**: 4 paletas (`grc_th`, `grc_th2`, `grc_g`, `OHMC_dBZ`); `grc_th` de −30 a 70 dBZ en ~256 colores. Falta confirmar qué hace `vmin`/`vmax` sobre las teselas |
| 13–14 | Históricos y secuencias | sí: `/cogs` acepta `start_time`/`end_time`; profundidad desconocida |
| 15–16 | Georreferencia y proyección | `image.png`: grilla métrica centrada en el radar (verificado con el bbox); teselas XYZ, probablemente Web Mercator |
| 17 | Límites de pedidos | desconocido; 403 desde datacenter |
| 18 | Autenticación | terceros no usan; el 403 podría cambiar eso |
| 19–20 | Licencia, condiciones, restricciones | **desconocidas**. Hay que preguntarle al OHMC antes de usarlo en producción |

## Próximos pasos

1. **Correr `node scripts/relevar-webmet.ts` desde una conexión en Argentina** (tu PC alcanza). Hace ~15 pedidos en
   secuencia y guarda las respuestas en `server/test/fixtures/webmet/` junto con `relevamiento.json`.
2. Correrlo también desde donde vaya a estar el servidor de Nubento, para saber si el 403 depende de la IP.
3. Escribirle al OHMC: condiciones de uso, atribución, límites, si hay acceso para servicios y en qué proyección
   están los cuadros.
4. ~~Adaptador y capa de radar~~ hecho (ver "Integración"). Falta probarlo con WebMet real y ajustar las hipótesis.

## Integración (16/12/2026)

- Servidor: `GET /api/radar` (radares + leyenda), `GET /api/radar/cuadros?radares=…` (barridos de los últimos 100 min
  con `/cogs`, DBZH, estrategia 0315, volúmenes 01 y 02) y `GET /api/radar/teselas/{id}/{z}/{x}/{y}.png` (pasa por
  Nubento con caché en memoria). Las teselas se piden con `colormap=grc_th&vmin=-20&vmax=70` explícitos, la escala que
  traían los barridos reales, para que coincidan con la leyenda aunque WebMet cambie su predeterminada.
- Cliente: radares que tocan la vista (máx. 8), cuadros cada 10 min armados por radar, animación por opacidad,
  opciones (Hi-Res = teselas de 256 px; suavizado = `raster-resampling: linear`).
- **Probado con WebMet real** (16/12/2026 22:17 UTC): `/api/radar` lista 20 radares activos, los cuadros y las
  teselas llegan y se ven en el mapa (captura con ecos alrededor de Córdoba, RMA1). También con la simulación.

### Lista `/cogs` real (RMA1, 16/12/2026 22:17 UTC)

Guardada en `server/test/fixtures/webmet/cogs-lista-RMA1-real.json`.
- Forma: `{ cogs: [...], count, total, page, page_size }`, **del más nuevo al más viejo**. Cada elemento tiene los
  mismos campos que `/cogs/latest`, más `product_id`, `elevation_angle` (0), `file_path` y `file_name`
  (`RMA1_0315_01_20261216T220056Z_DBZH.tif`).
- En 100 minutos hubo 9 barridos, cada ~9 minutos, todos `vol_nr` 01 aunque se pidió 01 y 02.
- El último era de 22:00:56 UTC, consultado a las 22:17: unos **17 minutos de demora**.
- `radar_coverage_m` 236460 (RMA14 informaba 236160).

### Productos (comprobado 16/12/2026 ~22:20 UTC, respuestas guardadas en fixtures/webmet/)

- **`GET /products`** (`productos-real.json`): `{products: [...], count}` con `product_key`, `product_title`,
  `product_description`, `enabled`, **`see_in_open`**, `min_value`, `max_value`, `unit` y `references` (valores con
  título y color). Productos: COLMAX, DBZH, KDP, RHOHV, VRAD, WRAD y ZDR. La clave terminada en **"o" es la versión
  "sin filtrar"** (lo dice `product_description`). KDP, KDPo, RHOHVo y WRADo tienen `see_in_open: false`: Nubento
  **no los ofrece**, porque WebMet no los muestra en su visor público.
- **`/products?strategy=…&vol_nr=…`** dice qué productos hay en cada tipo de barrido:
  - RMA, estrategia 0315, vol 01+02: COLMAX, COLMAXo, DBZH, DBZHo, VRADo, ZDR, ZDRo y los no públicos.
    **VRAD (filtrado) no aparece**: solo hay VRADo.
  - AR, estrategia 1000, vol 02+03: COLMAX, COLMAXo, DBZH, DBZHo, VRADo. **Los AR no tienen ZDR.**
  - Vigilancia (RMA vol 04, AR vol 01): solo reflectividad.
- **Estrategias por radar**, tal como las usa el visor (`js/v2/constants.js` y `js/shared/api.js`):
  - Los RMA usan 0315 con vol 01+02.
  - Los AR usan 1000 con vol 02+03 ("C+D").
  - El modo VIG (vigilancia, ~400 km) usa RMA vol 04 y AR vol 01.

  Antes Nubento pedía 0315 para todos, así que AR5 y AR7 quedaban sin datos. Con 1000 tienen barridos cada 10 min
  (vol 03, `radar_coverage_m` 239500).
- **VRADo**: vol 02, `radar_coverage_m` 116580 (unos 117 km), `cog_cmap` grc_vrad, de −30 a 30 m/s. Según
  `references`, positivo es "m/s desde el radar" y negativo "hacia el radar".
- **ZDR**: `cog_cmap` grc_zdr. El filtrado va de −2 a 7,5 y el crudo de −7,5 a 7,5.
- **COLMAX filtrado**: `data_min` alrededor de 11 dBZ. Crudo (COLMAXo): hasta −22 dBZ, con ecos de terreno y
  rayos de interferencia (se ven en el mapa).

### Paletas de las teselas (comprobado)

- `GET /colormap/options`: lista de paletas por producto. VRADo solo tiene OHMC_VRAD.
- Paleta por defecto según `/colormap/info/{producto}`:
  - COLMAX y DBZH: OHMC_dBZ, de −30 a 70.
  - VRAD: OHMC_VRAD, de −30 a 30.
  - ZDR: grc_zdr, de −5 a 10,5.
- **El parámetro `colormap` de `/tiles` se respeta.** Con `grc_rain` los colores cambian por completo; sin
  parámetros sale la paleta por defecto. **`vmin`/`vmax` también se respetan**: COLMAXo con `vmin=10` dejó 965
  píxeles pintados en vez de 10761; lo que queda por debajo de `vmin` sale transparente.
- Nubento pide cada tesela con la paleta por defecto del producto y su escala, explícitas. Comprobado píxel por
  píxel en teselas reales de COLMAX, VRADo y ZDR: todos los colores pintados están en la tabla de
  `/colormap/info` con esa paleta.
- Esto también deja abierta la opción de **elegir otra paleta** (`available_colormaps`). Pendiente.

### Hipótesis que usa la integración (a verificar con datos reales)

- ~~La respuesta de `/cogs` (lista) no la vimos~~: vista, es `{cogs: [...]}` (ver arriba); el parser la acepta.
- Barridos con `radar_coverage_m` > 300 km se descartan como de vigilancia.
- Si hay volumen 01 y 02 a la misma hora se usa el 01.
- ~~Que el endpoint de teselas acepte `colormap`/`vmin`/`vmax`~~: comprobado, los acepta (ver "Paletas").
- ~~Nivel de zoom de detalle máximo~~: medido, la grilla de WebMet es de ~1,2 km (una tesela de zoom 10 tiene ~32×32
  celdas). Más zoom no agrega información, así que Hi-Res ahora interpola valores ×2 (ver "Paletas en el navegador").

### Limitaciones conocidas

- ~~Donde dos radares se superponen las capas se suman~~: ahora se arma un mosaico en el navegador
  (`src/radar/protocolo.ts` + `mergeParts` en `recolor.ts`). Cada cuadro de la animación es una sola fuente con todos los
  radares de ese momento; por tesela se decodifican los barridos que la tocan y se combinan píxel por píxel antes de
  pintar. Reflectividad: valor más alto (por defecto) o radar más cercano, a elección del usuario. Velocidad radial y
  ZDR: siempre el radar más cercano con dato, porque la velocidad depende de la posición de cada radar y promediar
  o tomar el máximo de dos no tiene sentido físico. Se hace en el navegador y no en el servidor porque las teselas ya
  vienen con valores codificados y así el servidor sigue siendo un proxy liviano. Limitación: la distancia al radar
  es en el plano (equirectangular), alcanza a esta escala; no se tiene en cuenta la altura del haz.
- ~~El suavizado interpola colores, no valores~~: Hi-Res ahora interpola valores (ver abajo). El suavizado de MapLibre
  sigue interpolando colores, encima de eso.
- Si el servidor de producción está fuera de Argentina y WebMet lo bloquea, el radar no funciona: hay que hablar
  con el OHMC o alojar Nubento en Argentina. **En Netlify funciona** (lo confirmó el usuario el 16/12/2026: radar,
  productos y avisos), aunque la función corre fuera del país.
- Con el filtro de WebMet quedan algunos ecos sueltos (p. ej. sobre las sierras de Córdoba). La opción "Filtrar
  ruido" usa ese filtro; un filtro propio sería trabajo aparte.

## Para nowcasting

COLMAX sirve para **detectar y seguir núcleos** (incluidos los altos, típicos de granizo). No es tasa de lluvia: pasar
de dBZ a mm/h necesita una relación Z-R y tiene error grande con granizo. Hay que mostrarlo como **reflectividad
observada**, no como lluvia medida.

### Largo alcance (modo "VIG" del visor, 17/12/2026)

El visor de WebMet tiene dos modos de cobertura (`COVERAGE_MODES` en `js/v2/constants.js`): "C+D" (el normal: RMA
0315 vol 01+02, AR 1000 vol 02+03) y "VIG" (vigilancia: RMA 0315 vol 04, AR 1000 vol 01). Comprobado con la API:
- `/products?strategy=0315&vol_nr=04` y `?strategy=1000&vol_nr=01`: COLMAX, COLMAXo, DBZH, DBZHo (solo reflectividad).
- `/cogs/latest` de RMA1 vol 04: `radar_coverage_m` 446340 (~446 km). Hay versión filtrada (COLMAX), aunque el
  visor de WebMet en ese modo fuerza la cruda.
- Esa noche RMA18 dejó de publicar el barrido normal a las 00:47 UTC pero siguió con el de vigilancia.

Nubento lo ofrece como opción "Alcance: Normal / Largo" (`alcance=largo` en `/api/radar/cuadros`). Con velocidad o
ZDR se usa siempre el normal (la respuesta dice qué alcance se usó en `range`). `parseCog` descarta los barridos de
vigilancia en modo normal y los normales en modo largo. Menos detalle: los núcleos se ven más gruesos.

### Zoom bajo: WebMet promedia y esconde los núcleos (17/12/2026)

Medido en un barrido de RMA18 (tormenta del sur de Mendoza, 00:47 UTC): el máximo de la tesela de zoom 7 era
63,7 dBZ, pero las teselas de WebMet de zoom 6, 5 y 4 que contienen ese punto daban 58,2, 54,7 y 51,6 dBZ (ningún
píxel ≥ 60). Las teselas de zoom bajo salen de vistas reducidas que promedian, así que al alejar el mapa una tormenta
con granizo se veía como lluvia moderada (lo notó el usuario).

Arreglo (`poolTile` en `protocolo.ts`, `poolChildren` en `recolor.ts`): con el mapa alejado, cada tesela se arma con
sus hijas de más detalle (hasta 4 niveles más) quedándose con el valor más alto de cada bloque. Velocidad: el más
lejos de 0 (el viento más fuerte, hacia o desde el radar). ZDR: sin cambios (el máximo de ZDR no significa nada).
Opción "Conservar núcleos al alejar" (encendida por defecto). Costo medido en la vista de todo el país: 60 teselas
(~105 KB) en vez de 10; un radar ocupa ~3×3 teselas de zoom 7 y el navegador las guarda un día. Contra: con el valor
más alto, los ecos sueltos (ruido) también se ven un poco más grandes. Al tocar el mapa alejado, el panel aclara
que es "lo más alto en ~N km a la redonda".

### Movimiento estimado (17/12/2026)

Implementado en `src/radar/nowcast.ts` (lógica pura, con tests) y `src/radar/nowcast-layer.ts` (mapa). Método tipo
TREC, el clásico para extrapolar radar:

1. Para cada radar del último cuadro se busca su barrido anterior (el más cercano a 10 min antes, entre 5 y 20 min).
   Cada radar escanea a su propio horario: el tiempo entre barridos se toma del radar más cercano a cada tormenta.
2. Se arma el mosaico (máximo) de los dos momentos para la zona a la vista, en una grilla de ~2 km (zoom 6; más
   grueso si la vista es grande, tope 16 teselas). Se usan los mismos valores que pintan el mapa (`mosaicValues`).
3. Celdas: núcleos conectados de **45 dBZ** o más (opción "Qué tormentas seguir": 45 fuertes, por defecto, o 35
   todas), de al menos ~15 km² (45) o ~40 km² (35). Las 25 más intensas. Un núcleo a menos de 15 km de otro más
   fuerte se descarta, así cada tormenta tiene un solo trazo (antes una misma tormenta daba 3 o 4 líneas).
4. Para cada celda, correlación cruzada normalizada de su ventana contra el barrido anterior, buscando hasta
   120 km/h, con afinado sub-píxel. Correlación < 0,5 o mejor coincidencia en el borde de la búsqueda: no se confía.
5. Control de calidad: si una celda va a más de 20 km/h de diferencia con la mediana de sus vecinas (≥ 2, a menos de
   150 km), se toma la de las vecinas. Las que no se pudieron medir también toman la de sus vecinas (se dibujan más
   tenues y el panel lo dice). Sin vecinas medidas: no se dibuja nada.
6. Se dibuja una línea punteada hasta 30 o 60 min (opción) que termina en una flecha; las marcas cada 15 min solo
   aparecen con zoom (desde 6), para no ensuciar la vista de país. Las casi quietas (< 5 km/h) no se dibujan.
7. **Zona posible** (opción "Cómo mostrar hacia dónde va": zona, por defecto; línea; o las dos): una cuña sombreada,
   sin bordes, por donde podría pasar el núcleo. Se abre según cuánto difieren las medidas entre sí: 12° de base
   (25° si la velocidad se tomó de las vecinas), más la mitad de la diferencia con el rumbo del recorrido observado y
   un tercio de la dispersión de rumbos de las tormentas vecinas (tope 10–45°); el largo, ±20 % de velocidad más la
   mitad de la diferencia con lo observado (tope 50 %). Dos capas superpuestas: hasta la mitad del horizonte queda más
   oscura que el resto, con un borde difuminado (sin línea marcada). Opacidad 0,26 / 0,2 en el tema claro: con 0,11
   no se veía encima de los colores del radar. No es una probabilidad calibrada: indica cuán consistente es la medida.
8. **Recorrido observado** (gris, línea y puntos): dónde estaba la tormenta en los barridos de ~10 y ~20 min antes.
   No es estimado: es el núcleo más cercano en cada barrido anterior, dentro de una tolerancia de
   máx(8 km, 0,6 × lo que se movió). Si no se encuentra, no se dibuja ese tramo.

9. **Ecos dudosos** (opción "Descartar ecos dudosos", prendida por defecto). No se siguen, ni prestan su velocidad
   a otras celdas: (a) **franjas finas**: ancho < 3 km (por momentos de segundo orden) y más de 2,5 veces más largas
   que anchas, típico de interferencia o rayos del barrido; (b) **manchas sin lluvia alrededor**: hasta 10 km del
   núcleo, los píxeles ≥ 20 dBZ tienen que ocupar al menos 1,5 veces el núcleo (una tormenta real siempre tiene lluvia
   más débil alrededor; terreno, aves o insectos no); (c) **ecos quietos junto al radar**: < 3 km/h en este barrido y
   en el anterior, a menos de 60 km de un radar (terreno, propagación anómala); (d) **recién aparecidos**: no
   coincidieron con el barrido anterior y tampoco hay un núcleo donde deberían haber estado. Si coincidieron, eso ya
   prueba que estaban (una primera versión pedía las dos cosas y descartaba tormentas reales: 8 de una línea en San
   Luis, 17/12/2026 04:20 UTC). La leyenda dice cuántos se descartaron y por qué.
10. **Velocidad combinada**: si el desplazamiento del centro observado coincide (±15 km/h) con el de la correlación,
    se usa el promedio de los dos (más estable). Si no coinciden, manda la correlación: el centro salta cuando la
    tormenta crece de un lado.
11. **Tendencia observada** (panel del punto): comparando el núcleo con el del barrido anterior, "se está
    intensificando" (máximo +3 dBZ, o área ×1,4), "se está debilitando" (−3 dBZ, o área ×0,7) o "se mantiene", con
    los dos máximos. Es observado, no un pronóstico.

Se muestra solo en reflectividad, en el último cuadro y con la animación quieta, y siempre rotulado **"Estimado"**
(leyenda y panel del punto): supone que la tormenta mantiene velocidad y rumbo; no sabe si crece, se debilita o
aparece una nueva. Se calcula en el navegador (no en el servidor) porque el navegador ya decodifica las teselas para
las paletas y el servidor no tiene decodificador de PNG; es una vez por barrido nuevo o movimiento del mapa.

Primera prueba con datos reales (17/12/2026 ~00:30 UTC): las tormentas del sur de Mendoza dieron 30–40 km/h hacia el
este-sureste, coherente con el ACP nuevo que el SMN emitió más al este. Antes del control de calidad aparecían
algunas celdas débiles a 75–120 km/h (malas coincidencias).

## Paletas en el navegador (16/12/2026)

- El servidor pide cada tesela con una **paleta lectora** de un color distinto por escalón: `grc_rain` (dBZ,
  -30..70, 255 colores), `grc_vrad` (VRADo, -30..30, 256) y `grc_zdr` (-5..10.5, 256). Verificado contra teselas
  reales: COLMAX 1812 px y VRADo 20037 px, 0 colores sin escalón. La paleta oficial de VRAD (OHMC_VRAD) tiene solo 15
  colores, por eso no sirve para leer el valor.
- `/api/radar` manda esa tabla en `encoding` de cada producto. El cliente (protocolo `nbradar://` de MapLibre,
  `src/radar/protocolo.ts`) lee el valor de cada píxel y lo pinta con la paleta que elija el usuario. Cambiar de paleta
  no baja datos: el PNG lo guarda la caché del navegador.
- Hi-Res: interpolación bilineal de valores ×2; donde la celda más cercana no tiene dato no se pinta (no se inventan
  bordes).
- Paletas: la oficial de WebMet, `.pal` incluidas (`src/radar/paletas/`), aptas para daltonismo (viridis y YlGnBu;
  PuOr para velocidad) y las propias del usuario (importar `.pal`, crear o editar, exportar). Las propias se guardan solo en el
  navegador. `RadarScope1.pal` **no se incluye**: su encabezado dice "For WDT Use Only!"; el usuario la puede importar.
- WebMet no publica el coeficiente de correlación (RHOHV) ni KDP: `see_in_open` falso.
