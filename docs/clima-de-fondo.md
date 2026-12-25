# El Niño, oscilación antártica y Madden-Julian

Pestaña **Climatología** del inicio (`src/inicio/oscilaciones.ts`, textos y dibujos en `oscilaciones-texto.ts`). Datos por `GET /api/clima` (`server/providers/clima.ts`), se piden recién cuando alguien la abre.

| Qué | De dónde (NOAA, Centro de Predicción Climática) | Cada |
|---|---|---|
| El Niño: estado, semanas y zonas | Los mismos archivos de Ríos → El Niño (`server/providers/rios/nino.ts`) | 12 h |
| Chances por trimestre | Tabla de `enso/roni/probabilities/` | 12 h |
| El calor de abajo (0-300 m, 180°-100° O) y la presión Tahití-Darwin (IOS) | `heat_content_index.txt` y `data/indices/soi` | 12 h |
| Antártica, por día y a 15 días (31 versiones) | `ftp.cpc.ncep.noaa.gov/cwlinks/` (dos CSV) | 4 h |
| Antártica (AAO), por mes | `monthly.aao.index.b79.current.ascii` | 4 h |
| Madden-Julian (MJO) | Gráficos `rmm_obs40.png` y `GEFS_BC.png` | 4 h |

- **MJO**: el índice diario (RMM) la NOAA lo publica dibujado. Se lee el punto negro (hoy) y el violeta (a 15 días). El marco tiene que estar en su lugar y los dos gráficos tienen que marcar el mismo «hoy»; si no, no se muestra. El camino se arma guardando un punto por día (45 como mucho); los primeros 40 (15/11 al 24/12/2026) se leyeron una vez, a mano, del mismo gráfico (`mjo-semilla.json`).
- **Efectos acá**: solo lo que dicen los estudios citados en pantalla. MJO: Alvarez y otros, 2016 (verano, fases 3-4 y 8-1; primavera, 7-8). AAO: Silvestri y Vera, 2003 (primavera) y Garreaud y otros, 2009 (Patagonia). En el resto se dice que no hay efecto claro. Los resúmenes se leyeron por buscador, no los trabajos completos.
- **Criterios de Nubento**: AAO entre −0,5 y 0,5 es «cerca de cero»; el lugar de la MJO en el mapa es aproximado; el cinturón de vientos es un dibujo.
- «Las señales» de El Niño: el corte de medio grado del agua de arriba es el de la NOAA; los demás son nuestros.
- Costas: Natural Earth (`scripts/costas-clima.mjs`).

## Mapas del satélite y la lluvia

Botón **Satélite y lluvia** (`src/inicio/mapas-clima.ts`, textos y colores en `mapas-clima-texto.ts`). `GET /api/clima/mapas`, armado de fondo cada 3 h por `server/providers/mapas-clima.ts`; cada capa se vuelve a bajar solo si cambió su fecha. La ubicación no sale del teléfono: los valores de la zona se leen de la grilla.

| Mapa | De dónde | Contra qué |
|---|---|---|
| Lluvia, 30/90/365 días | NOAA CPC, `Global_Precip_Monitoring` (GeoTIFF, estaciones, 0,5°) | Lo normal según la NOAA |
| Suelo (hasta 1 m) | NASA SMAP L4, por GIBS | La misma fecha de los 10 años anteriores |
| Plantas (NDVI) | VIIRS de NOAA-20, 16 días, por GIBS | La misma fecha desde 2018 |
| Mar y hielo | MUR25, por GIBS | Mar: lo normal de la propia fuente (corta en ±3°). Hielo: los 10 años anteriores |
| Fuegos | VIIRS de NOAA-20 y NOAA-21 (FIRMS), dos días, por GIBS | — |

- GIBS sirve dibujos: cada color se pasa a su valor con la tabla oficial de la capa. Si más del 5 % de los píxeles no está en la tabla, no se muestra.
- **Agua en el campo** es un índice de Nubento: 60 % cuánto se aparta el suelo de lo normal (en desvíos, con piso de 0,02 m³/m³) y 40 % la lluvia de 90 días (solo donde lo normal es 40 mm o más). Cortes en ±0,5 y ±1,2. No es un índice oficial de sequía.
- El hielo se da en % contra otros años de la misma fuente y no en km²: la superficie que da MUR25 no coincide con la que publica el NSIDC.
- El mismo mar y el mismo hielo se pintan adentro de los dibujos de El Niño y de la Antártica.
