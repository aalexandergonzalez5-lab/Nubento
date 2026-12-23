# Ráfagas de cada tormenta

Qué ráfaga se puede sentir abajo de una tormenta (`rafagaDe`, `shared/peligros.ts`). La ficha da dos números: el que no pasó la mitad de los
casos y el que no pasaron 9 de cada 10. **Es una estimación:** el satélite no ve el viento en el suelo.

## Por qué se cambió

Antes la ficha partía del WINDEX del modelo, que es el techo del aire. Una tormenta con 3 rayos por minuto y sin ninguna señal salía con 90 a 100 km/h.
En 25 aeropuertos argentinos, 2016–2024 (10.504 tormentas), la mitad no pasó de 24 km/h, el 90 % no pasó de 57 y menos del 1 % llegó a 93.

## La cuenta

    v² = (a + b·WINDEX²) × (1 + c·altura + d·ln(1 + rayos)) + e·viento²

- **WINDEX** (m/s, McCann 1994): aire seco y calor abajo, lo que hace caer el aire frío.
- **Altura**: tope de la nube menos la tropopausa, en km. Cuanto más alta, más fuerte la corriente y más lluvia arriba.
- **Rayos** por minuto: cuánto trabaja la tormenta. En un sistema enorme se cuentan divididos por 4, porque son de muchas.
- **Viento** medio de 0 a 6 km (m/s): el de altura que baja con la lluvia.

| | a | b | c | d | e |
|---|---|---|---|---|---|
| Mitad de los casos | 32,9 | 0,028 | 0,065 | 0,633 | 0,122 |
| 9 de cada 10 | 163,3 | 0,203 | 0,085 | 0,206 | 0,484 |

La forma es la de la ecuación del movimiento vertical: aire frío que pesa más + peso de la lluvia + viento de altura que baja. Está en
[Holleman 2001 (KNMI)](https://cdn.knmi.nl/system/data_center_publications/files/000/066/635/original/ir_windgust_copy1.pdf), que compara los métodos
de Ivens, Wolfson, Stewart y Nakamura. Multiplicar por la altura y los rayos es de Nubento: sin radar no se puede medir el peso de la lluvia.
Que los topes más fríos y que más sobresalen acompañan al tiempo severo está en Dworak y otros 2012.
En la fórmula de Stewart la altura sola *resta*; en nuestros datos suma.

## Con qué se ajustó

527 tormentas de 2018–2022: las 267 de 70 km/h o más que tenían datos y 260 al azar del resto, con su peso. De cada una, el canal 13 del GOES-16 y los
rayos del GLM **antes** del pico, y el aire de ERA5 de hasta 6 h antes. Código en `scripts/rafagas`.

Separar las de 70 km/h o más, en días que el ajuste no vio (0,5 es azar; 1, perfecto):

| Datos | AUC |
|---|---|
| Solo el aire (como antes) | 0,68 |
| Aire y altura | 0,76 |
| Aire, altura y rayos | 0,79 |
| La cuenta que se usa | 0,80 |

## Probabilidad

Sale del segundo número, así no se contradicen:

| Nivel | Desde | Pasaron 70 km/h |
|---|---|---|
| Muy baja | — | 1 % |
| Baja | 55 km/h | 5 a 11 % |
| Media | 75 km/h | 23 % |
| Alta | 90 km/h | 36 % |

## Límites

- Los aeropuertos informan cada hora o en especiales: puede faltar el pico. Y una tormenta sopla más en otro lugar que justo en la estación.
- Son 36 casos en «alta»: ese porcentaje puede variar bastante.
- Lo que falta (tope, aire o viento) va con el valor del medio: no sube ni baja.
- Fuera de lo que hubo en el ajuste no se extrapola: el WINDEX cuenta hasta 39 m/s y el viento hasta 19.
- Casi sin rayos (menos de 1 por minuto) y sin señales no pasa de «baja» ni de 70 km/h: de esas, solo el 2 % los superó. Sin ese tope, una nube de frente en Neuquén salía «alta».
- Lo medido por una estación y los avisos del SMN valen siempre más que la cuenta.
