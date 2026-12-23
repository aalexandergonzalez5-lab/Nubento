# Corredor de tornados

La pestaña **Climatología** del inicio, aparte del mapa de riesgo para que nadie lo lea como un pronóstico: dónde se dan más en Sudamérica, 76 que ya pasaron entre 1992 y 2020, y
en qué mes y a qué hora fueron. Es historia: no usa modelos ni colores de riesgo, no tiene días ni horas y no se comparte.

**Nubento no pronostica tornados.** El índice que había se sacó el 23/12/2026: marcaba de más y se contradecía con el de superceldas.
Sus datos pasaron a ese índice ([superceldas.md](superceldas.md)).

## De dónde sale

- **Puntos**: [Tornado Reports in Southeast South America](https://doi.org/10.5281/zenodo.10476311) (Veloso-Aguila, CC BY 4.0).
- **Corredor**: mitad la densidad de esos reportes y mitad los días con tormenta y ambiente favorable en ERA5 (120 tramos sorteados
  de 2 días, 1991–2020, cada 6 h y 1,5°). Los cortes (0,35 y 0,55 del máximo) son de Nubento. Los reportes entran en la cuenta: que
  caigan adentro no la verifica. Es una zona aproximada, no un límite oficial.
- Se rehace con `scripts/tornados/` (ver el orden en `LEEME.md`).
- Contexto: el SMN guarda sus [informes de tornados](https://repositorio.smn.gob.ar/handle/20.500.12160/2463); no se copia su contenido.

El ambiente favorable del corredor es √(CAPE/1000) × ((2000 − base de la nube)/1000) × (helicidad 0–3 km/170) × (cortante 0–6 km/20) de 1 o
más, con al menos 100 J/kg; topes: CAPE 3000 J/kg, cortante 30 m/s, base entre 1000 y 2000 m. Solo dibuja la zona. Contexto de los estudios:
[Veloso-Aguila y otros 2024](https://par.nsf.gov/servlets/purl/10495056) y [dos Santos y otros 2023](https://par.nsf.gov/servlets/purl/10510960).

## Límites

Los reportes son de donde vive gente: en Brasil y en el campo faltan muchos.
