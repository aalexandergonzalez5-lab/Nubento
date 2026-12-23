# Cómo se ajustaron las ráfagas de tormenta

Cuentas sueltas de una sola vez (no corren en el servidor). Qué dan y sus límites: `docs/rafagas.md`. En orden: `ep.py` (tormentas en los informes de
aeropuertos de NOAA), `el.py` (cuáles se usan), `sat.py` (nubes y rayos del GOES-16), `era.py` (aire de ERA5; usa `scripts/tornados/baja.py`),
`feat.py` (rasgos de cada una), `fit.py`, `fit2.py` y `fin.py` (ajuste y comprobación).
