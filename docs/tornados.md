# Mapa de tornados

Solo se ve al elegir «Tornados» en el mapa de riesgo o en Severo. No suma en «Todo», no está en Nubi, no manda avisos y no se
comparte. Dice qué tan favorable es el **ambiente**, nunca una probabilidad.

## Por qué se cambió el índice

Hasta el 23/12/2026 se usaba el STP de Estados Unidos (Thompson, Edwards y Mead 2004) con dos cuidados propios y ambiente de
supercelda obligatorio. Comparado con 76 tornados de Sudamérica, marcaba «favorable» en el lugar de **7**. Los estudios de la región
dicen por qué:

- [Veloso-Aguila, Rasmussen y Maloney 2024](https://par.nsf.gov/servlets/purl/10495056) (Monthly Weather Review), 74 tornados de
  1991 a 2020: energía moderada (mediana 929 J/kg en la capa mezclada), cortante 0–6 km de 24 m/s, base de la nube a 780 m. El STP
  típico fue 0,15 y dicen que los umbrales de EE. UU. hay que revisarlos acá. El tornado cae al costado del máximo del índice.
- [dos Santos, Nascimento y Allen 2023](https://par.nsf.gov/servlets/purl/10510960), sur de Brasil: más de la mitad con menos de
  600 J/kg y la base muy baja.

## El índice

√(CAPE/1000) × ((2000 − base)/1000) × (helicidad 0–3 km/170) × (cortante 0–6 km/20); topes: CAPE 3000 J/kg, cortante 30 m/s, base
entre 1000 y 2000 m; 0 con menos de 100 J/kg. Los divisores son valores típicos de los tornados de acá. Se toma el más alto a ~75 km.

Calibrado con ERA5 (0,25°, la hora de cada tornado) contra las tormentas de 74 horas sorteadas de la misma época y hora:

| Desde | Se muestra | Tornados que llegan | Superficie de tormenta que llega |
|---|---|---|---|
| 1 | Poco favorable | 79 % | 25 % |
| 1,5 | Algo favorable | 66 % | 14 % |
| 2 | Favorable | 57 % | 8,4 % |
| 3 | Muy favorable | 38 % | 2,5 % |
| 4 | Muy marcado | 22 % | 0,7 % |
| 6 | Excepcional | 7 % | 0,1 % |

Área bajo la curva: 0,83 contra 0,74 de la cuenta anterior (diferencia 0,09; intervalo del 95 %: 0,03 a 0,15). Contra el STP sin los
cuidados propios la mejora es chica y puede ser azar (+0,006; −0,025 a 0,044).

En cinco casos que no están en la lista dio 1,1 (San Justo 1973), 6,1 (San Pedro y Guaraciaba 2009), 2,4 (Xanxerê 2015), 2,9
(Indaiatuba 2005) y 2,4 (Taquarituba 2013). Las horas de los cuatro últimos no se verificaron.

Los modelos dan tormenta por tramos de 3 h. En cada tramo se usa el promedio del índice al empezar y al terminar: con ERA5 cada 6 h
(120 tramos sorteados, octubre a abril), el promedio pasa de 1, 2 y 3 en el 4,1, 0,5 y 0,1 % de la superficie de tormenta, casi como un
instante (4,9, 0,7 y 0,2 %); el más alto de los dos, el doble (8,1, 1,4 y 0,4 %). De cada parte del día queda el tramo más alto.

Entre modelos se usa el valor del medio; de «muy favorable» para arriba pide que ninguno baje de 2. Si la tormenta es dudosa, el nivel tiene tope.

## El corredor y los puntos

- **Puntos**: [Tornado Reports in Southeast South America](https://doi.org/10.5281/zenodo.10476311) (Veloso-Aguila, CC BY 4.0).
- **Corredor**: mitad la densidad de esos reportes y mitad los días con tormenta e índice de 1 o más en ERA5 (120 tramos sorteados
  de 2 días, 1991–2020, cada 6 h y 1,5°). Los cortes (0,35 y 0,55 del máximo) son de Nubento. Los reportes entran en la cuenta: que
  caigan adentro no la verifica. Es una zona aproximada, no un límite oficial.
- Se rehace con `scripts/tornados/` (ver el orden en `LEEME.md`).
- Contexto: el SMN guarda sus [informes de tornados](https://repositorio.smn.gob.ar/handle/20.500.12160/2463); no se copia su contenido.

## Límites

- El índice se eligió entre 24 fórmulas con los mismos 76 casos: en la práctica va a acertar algo menos.
- Los reportes son de donde vive gente; en Brasil y en el campo faltan muchos. En 13 de los 76, ERA5 no daba lluvia cerca.
- Se calibró con un reanálisis; ECMWF y GFS son pronósticos y su CAPE no es igual. Falta compararlo con pronósticos reales.
- Casi ninguna tormenta en ambiente favorable da un tornado.
