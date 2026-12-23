# Granizo informado en estaciones argentinas

Cuentas sueltas de una sola vez (no corren en el servidor). Qué dan: el final de `docs/calibracion-tormentas.md`. En orden: `ep.py` (episodios con y sin granizo en NOAA
Global Hourly), `sel.py` (cuáles se usan), `sat.py` (nubes y rayos del GOES-16), `env.py` (aire de ERA5; usa `scripts/tornados/baja.py` y `campos.py`), `bin.py`, `corre.ts`
(las pasa por el programa de Nubento, en una copia con `derive` exportada), `une.py` (la tormenta más activa a 45 km), `an.py` (qué separa a las que dieron granizo),
`ajuste.py`, `ajuste2.py` y `tamano.py` (el ajuste con los casos de Estados Unidos y la prueba con los de acá).
