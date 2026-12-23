# Superceldas: el índice

Desde el 23/12/2026 el mapa de superceldas mira también **cuánto gira el viento con la altura**. Antes alcanzaba con 1000 J/kg de
energía y 20 m/s de cortante. El mapa de tornados se sacó: marcaba de más y se contradecía con este. Sus datos se usan acá.

## Por qué se contradecían

El índice de tornados aceptaba tormentas desde 100 J/kg, no pedía ambiente de supercelda y tomaba el valor más alto a 75 km. El de
superceldas pedía mucha energía en el punto y no miraba el giro. En las tormentas de comparación, solo el 40 % de lo que el primero
daba como «favorable» era ambiente de supercelda para el segundo. Era un problema de las cuentas: los tornados fuertes suelen salir
de superceldas.

## La cuenta

`superceldaSur` = (CAPE/1000) × (helicidad 0–3 km/100) × (cortante 0–6 km/20). Topes: CAPE 4000 J/kg, cortante 30 m/s; 0 con menos de
10 m/s de cortante. Los ingredientes son los del [SCP del SPC](https://www.spc.noaa.gov/exper/mesoanalysis/help/help_scp.html). La helicidad es para la
supercelda de este hemisferio, que se desvía a la izquierda (Bunkers y otros 2000).

- Un modelo cuenta desde **2,3**, a la hora de su tormenta. La fuerza sube en 6, 12 y 20.
- En cada tramo vale el promedio entre que empieza y termina. Cada parte del día usa el de sus horas (`supPartes`).
- El **ICON** no da los niveles bajos: sigue con energía y cortante. Lo mismo una corrida guardada antes. Lo que falta no resta.
- En una tormenta que se ve por satélite, el índice del día solo suma. Si es bajo no le baja nada (`shared/peligros.ts`).
- El granizo y el nivel del día siguen con energía y cortante: el pronóstico de los avisos no cambia.

## Cuánto acierta

Con ERA5 (0,25°), en la hora y el lugar de [76 tornados registrados](tornados.md), contra las tormentas de 74 horas sorteadas:

| | Casos que reconoce | Superficie de tormenta que marca |
|---|---|---|
| Regla anterior | 38 % | 7,5 % |
| Índice desde 2,3 | 50 % | 7,7 % |
| Índice desde 6 | 17 % | 0,8 % |
| Índice desde 12 | 4 % | 0,1 % |

La mejora es de 12 puntos (intervalo del 95 %: 1 a 22). El corte de 2,3 se eligió para marcar lo mismo que antes, no para acertar más.
Se rehace con `scripts/tornados/sup.py`.

Con las corridas del 23/12/2026 (ECMWF 00Z y GFS 12Z, tres días) marca entre 1 y 9 puntos menos de la superficie de tormenta que la regla
anterior. Los cortes de 6, 12 y 20 salen de ahí: con 4, 6 y 9, «extremo» aparecía en unas 100 casillas por día; así, entre 0 y 5.

## Límites

- Los casos son **tornados**, no superceldas: no hay una lista de superceldas de la región. No todo tornado sale de una, y la mayoría de
  las superceldas no da ninguno. La mitad de los casos sigue sin aparecer.
- Se comparó con un reanálisis. Falta compararlo con pronósticos y con reportes de granizo y viento.
- La fórmula se eligió entre siete con los mismos casos: en la práctica puede acertar algo menos.
