# Cómo se ajustaron granizo, supercelda y lluvia intensa

Cuentas sueltas de una sola vez (no corren en el servidor). Qué dan y sus límites: `docs/calibracion-tormentas.md`. En orden: `prep.py` (nubes y rayos del
GOES-16 y radar MRMS de 240 momentos), `env.py` (aire de ERA5; usa `scripts/tornados/baja.py` y `campos.py`), `bin.py`, `corre.ts` (pasa esas tormentas por el
programa de Nubento, en una copia con `derive` exportada y la longitud del satélite corrida 29°), `une.py` (qué vio el radar en cada núcleo), `aj.py`, `fin.py`,
`reg.py`, `dum.py` y `cua.py` (ajuste y comprobación; `aj.py` deja solo el núcleo más fuerte a 45 km), `alta.py` (qué señal hace falta para «alta»), `ver.ts` y `ver2.py` (los niveles con las cuentas ya puestas). Las carpetas están escritas para la máquina donde se hizo.

`llegada.ts`, `llegada_datos.py`, `llegada_ajuste.py` y `llegada_rato.py`: si una tormenta llega y a qué hora (docs/seguimiento.md).
