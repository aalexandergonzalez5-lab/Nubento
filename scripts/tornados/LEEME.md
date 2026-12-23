# Cómo se hizo el corredor de tornados y se comparó el índice de supercelda

Cuentas sueltas de una sola vez (no corren en el servidor). Qué dan y sus límites: `docs/tornados.md` y `docs/superceldas.md`.

Python 3 con `numpy scipy scikit-learn scikit-image numcodecs openpyxl requests`. En esta carpeta:

1. Planilla de <https://doi.org/10.5281/zenodo.10476311> como `zn/t.xlsx`, y los `.zmetadata` de los dos ERA5 de WeatherBench 2
   (`gs://weatherbench2/datasets/era5/`): el de 0,25° como `full.json` y el de 6 h y 1,5° como `m_<nombre del zarr>.json`.
2. `baja.py` (la hora de cada tornado y 74 de control), `campos.py` (CAPE, helicidad, cortante, base), `fit.py` y `boot.py` (fórmulas
   comparadas, cortes e incertidumbre).
3. `clima.py 10` (30 años de ambiente), `cor.py`, `gen.py` (los dos contornos) y `dat.py` (escribe `src/inicio/tornados-datos.ts`).
4. `sup.py`: el índice de supercelda contra la regla anterior, con los mismos casos.
