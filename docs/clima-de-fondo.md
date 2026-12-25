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
