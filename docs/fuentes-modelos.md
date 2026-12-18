# Pronóstico de tormentas: ECMWF, GFS e ICON

La tarjeta «Tormentas según los modelos» y el resumen de la mañana en el celu salen de tres modelos globales
abiertos. El servidor baja cada corrida nueva en segundo plano (`server/providers/modelos/`), la recorta a la zona
de 15° S a 60° S y de 80° O a 45° O en una grilla de 0,25°, y la resume por día en hora argentina.

## Datos

| Modelo | De dónde | Corridas que usamos | Pasos | Licencia |
|---|---|---|---|---|
| ECMWF IFS (0,25°) | Open data del ECMWF, copia en Google Cloud: `storage.googleapis.com/ecmwf-open-data/` | 00, 06, 12 y 18 UTC | cada 3 h hasta 48 h, después cada 6 h hasta 72 h (ECMWF desde las 3 h) | CC BY 4.0 |
| NOAA GFS (0,5°) | NOAA Open Data Dissemination (`noaa-gfs-bdp-pds`) | 00, 06, 12 y 18 UTC | igual que el ECMWF | Datos públicos del gobierno de EE.UU. |
| DWD ICON global | Open data del Servicio Meteorológico Alemán: `opendata.dwd.de/weather/nwp/v1/m/icon/` | 00 y 12 UTC | cada 6 h hasta 72 h | CC BY 4.0 |

Se pide solo cada campo que hace falta (con el índice de cada archivo), no el archivo entero. Los GRIB2 del ECMWF y
del ICON vienen comprimidos con CCSDS/AEC: el decodificador (`server/providers/gfs/aec.ts`) está portado de libaec
(licencia BSD-2) y se comprobó contra ecCodes 2.50.2 con diferencia 0 en los campos probados (test
`server/test/aec.test.ts`).

## Qué se muestra

- **CAPE**: el más inestable (MU) en ECMWF (`mucape`) y GFS (CAPE 255-0 hPa sobre el suelo). El ICON solo publica
  el de capa mezclada (`CAPE_ML`), por eso se aclara MU o ML en cada valor.
- **SHIP** (Significant Hail Parameter) del SPC (Storm Prediction Center de EE.UU.), página
  <https://www.spc.noaa.gov/exper/mesoanalysis/help/help_sigh.html>:
  > SHIP = [(MUCAPE j/kg) * (Mixing Ratio of MU PARCEL g/kg) * (700-500mb LAPSE RATE c/km) * (-500mb TEMP C) * (0-6km Shear m/s) ] / 42,000,000

  con los topes que da esa página (cortante entre 7 y 27 m/s, razón de mezcla entre 11 y 13,6 g/kg, T500 no más
  caliente que −5,5 °C) y sus ajustes (× MUCAPE/1300 si MUCAPE < 1300; × gradiente/5,8 si es menor a 5,8 °C/km;
  × isoterma/2400 si la isoterma de 0 °C está a menos de 2400 m). La misma página dice que SHIP mayor a 1 indica un
  ambiente favorable para granizo significativo (2 pulgadas, unos 5 cm, o más), que mayor a 4 es muy alto, y que
  **no es un pronóstico del tamaño del granizo**. Aproximación nuestra: la razón de mezcla de la parcela MU se toma
  como la mayor entre 1000, 925 y 850 hPa sin contar los niveles bajo tierra (los modelos no publican la parcela). En el ICON no se calcula
  (no hay MUCAPE).
- **Cortante 0–6 km**: diferencia de viento entre 10 m y unos 6 km sobre el suelo (interpolado entre niveles de
  presión). SPC, <https://www.spc.noaa.gov/exper/mesoanalysis/help/help_shr6.html>: «Supercells are commonly
  associated with vertical shear values of 35-40 knots and greater». En la página se marca desde 35 kt (18 m/s).
- **Ráfaga**: ECMWF `10fg` e ICON `VMAX_10M` (máxima de la hora previa); GFS `GUST` (en el instante). Se toma la
  más fuerte de los pasos que caen en el día.
- **Lluvia del día**: diferencia de la lluvia acumulada desde la corrida entre el principio y el final del día.
- **Isoterma de 0 °C**: la más baja del día, en metros sobre el suelo.

Valores de la zona: CAPE, SHIP, cortante y ráfaga son el máximo en ±1 casilla (unos 25 km) alrededor del punto;
lluvia e isoterma, la casilla del punto.

## Criterios propios (no científicos)

- **Lluvia con inestabilidad**: 0,1 mm o más en el día y CAPE de 100 J/kg o más. Solo para resumir; se aclara en
  la página.
- **Resumen de la mañana** (celu): de 8 a 12, una vez por día, solo si algún modelo da SHIP mayor a 1, o cortante
  de supercelda con CAPE de 100 J/kg o más, o si al menos 2 modelos dan lluvia con inestabilidad.

## Carga en el servidor

Pensado para el servidor gratis (0,1 CPU, 512 MB):

- Se usan solo las corridas de 00 y 12 UTC de cada modelo (dos por día).
- La cuenta corre en un proceso aparte con prioridad mínima (`correr.ts` y `proc.ts`), que se abre cuando hay una
  corrida nueva, devuelve el resumen por día y se cierra (libera toda la memoria). Mientras tanto la página se
  atiende primero. Arranca 90 s después de que se prende el servidor.
- El decodificador CCSDS lee de a 32 bits y en las grillas regulares (ECMWF) para en la última fila que hace falta.

Medido en este entorno (con red): ECMWF unos 27 s por corrida, GFS unos 16 s e ICON unos 67 s, casi todo bajando
archivos. El ICON pesa unos 2,4 MB por campo porque es global: por corrida se bajan unos 12 campos por paso × 12
pasos, más la grilla.
