# Pronóstico de tormentas: ECMWF, GFS e ICON

La tarjeta «Tormentas según los modelos» y el resumen de la mañana en el celu salen de tres modelos globales
abiertos. El servidor baja cada corrida nueva en segundo plano (`server/providers/modelos/`), la recorta a la zona
de 15° S a 60° S y de 80° O a 45° O en una grilla de 0,25°, y la resume por día en hora argentina.

## Datos

| Modelo | De dónde | Corridas que usamos | Pasos | Licencia |
|---|---|---|---|---|
| ECMWF IFS (0,25°) | Open data del ECMWF, copia en Google Cloud: `storage.googleapis.com/ecmwf-open-data/` | 00 y 12 UTC | cada 3 h hasta 48 h, después cada 6 h hasta 72 h (ECMWF desde las 3 h) | CC BY 4.0 |
| NOAA GFS (0,5°) | NOAA Open Data Dissemination (`noaa-gfs-bdp-pds`) | 00 y 12 UTC | igual que el ECMWF | Datos públicos del gobierno de EE.UU. |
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
- **Cortante 0–1 km** (ECMWF y GFS): se calcula (SPC, help_shr1: más de 15–20 kt favorece tornados en superceldas)
  pero **por ahora no se muestra**; queda para más adelante.
- **Superceldas**: el índice con el giro del viento ([superceldas.md](superceldas.md)). En el ICON, que no lo da, la señal anterior: en un mismo paso del modelo, lluvia, MUCAPE de 1000 J/kg o más y cortante
  0–6 km de 20 m/s o más. Son los valores con que el SPC normaliza su índice de superceldas (SCP,
  <https://www.spc.noaa.gov/exper/mesoanalysis/help/help_scp.html>). No es el SCP: falta la helicidad. Antes se
  juntaba la cortante máxima del día con la CAPE máxima del día (de momentos distintos) y con solo 100 J/kg, y daba
  superceldas casi en todos lados.
- **Ráfagas de tormenta** (ECMWF y GFS): WINDEX de McCann (1994), *Weather and Forecasting* 9, 532–541, ec. 6
  (copia del SPC: <https://www.spc.noaa.gov/publications/mccann/windex.pdf>):
  WI = 5 [H_M R_Q (Γ² − 30 + Q_L − 2 Q_M)]^0,5 nudos, con H_M la isoterma de fusión (km sobre el suelo), R_Q = Q_L/12
  (máx. 1), Γ el gradiente entre el suelo y la isoterma de fusión, Q_L la razón de mezcla media del primer km y Q_M la de
  la isoterma de fusión. Comprobado con la tabla 2 del artículo (Dallas: 70 kt; Amarillo: 44; Norman: 54). Es la
  ráfaga máxima posible si hay tormenta. Se toma el máximo de los pasos en que el modelo da tormenta (lluvia y CAPE de
  100 J/kg o más). Humedad de 2 m: ECMWF con el punto de rocío y la fórmula de Bolton (1980); GFS, `SPFH` a 2 m.
- **Gradiente 700–500 hPa** (ECMWF y GFS). SPC, <https://www.spc.noaa.gov/exper/mesoanalysis/help/help_laps.html>:
  menos de 5,5–6 °C/km es estable, más de 9,8 °C/km absolutamente inestable, y en el medio condicionalmente inestable.
- **Agua precipitable**: ECMWF `tcwv`, GFS `PWAT`, ICON `TQV` (mm). Solo se muestra el valor, sin umbral.
- **Ráfaga**: ECMWF `10fg` e ICON `VMAX_10M` (máxima de la hora previa); GFS `GUST` (en el instante). Se toma la
  más fuerte de los pasos que caen en el día. Se marcan 93 km/h (58 mph) y 121 km/h (75 mph), que son las ráfagas
  de tormenta severa y severa significativa del SPC (FAQ, <https://www.spc.noaa.gov/faq/#4.2>).
- **Lluvia del día**: diferencia de la lluvia acumulada desde la corrida entre el principio y el final del día.
- **Isoterma de 0 °C**: la más baja del día, en metros sobre el suelo.
- **Hora de más energía**: la hora (de Argentina) del paso con más CAPE en el día.
- **Temperatura máxima y mínima** (ECMWF `2t`, GFS `TMP:2 m`, ICON `T_2M`): la más alta y la más baja de los pasos
  del día (cada 3 h, o 6 h en ICON), así que son aproximadas: la máxima real puede ser algo mayor.
- **Lo que la estación no informa** (Inicio): del ECMWF, `2t`, `2d`, `msl`, `10u`/`10v`, `tcc`, `10fg` y `tp` de los pasos de 3 a
  36 h. Se interpola entre los dos pasos que rodean la hora (ráfaga y lluvia: las del paso en curso). Siempre dice «modelo»
  y nunca reemplaza un dato medido.

Valores: los de la **casilla del punto** (el máximo de los pasos del día). Antes se tomaba el máximo de las casillas
vecinas y eso inflaba el SHIP; se cambió.

**Índice de supercelda para Sudamérica** (ECMWF y GFS, `superceldaSur` en `calc.ts`):
(CAPE/1000) × (helicidad 0–3 km/100) × (cortante 0–6 km/20), en el punto. La helicidad es para una supercelda del hemisferio sur (se
desvía a la izquierda; Bunkers y otros 2000). Se guarda el valor en los pasos con tormenta (del día y de cada parte) y el más alto del
día para las tormentas que el satélite ya ve. De dónde sale y cuánto acierta: [superceldas.md](superceldas.md).

**Qué no se calcula**: el SCP (supercell composite) y el STP de capa efectiva del SPC necesitan capas efectivas,
CIN, altura de la base de la nube y el movimiento de la tormenta, que no salen bien de los datos abiertos; por eso
no se muestran. Tampoco hay probabilidades: con tres modelos determinísticos no se puede dar una probabilidad
honesta, se muestra en cuántos modelos aparece cada señal.

## Criterios propios (no científicos)

- **Acuerdo entre modelos**: cada número del resumen es la mediana de los modelos que lo dan; con dos, el promedio.
  Así un solo modelo con un valor muy alto no manda (GFS 1,5 y ECMWF 0,8 de SHIP dan 1,15, no 1,5). En las barras
  técnicas es la rayita negra.
- **Qué tan probable** (pestaña Inicio): según cuántos modelos dan lluvia con inestabilidad ese día: ninguno, muy
  baja; la mitad o menos, baja; más de la mitad, media; todos, alta. No es una probabilidad calculada.
- **Probabilidad por peligro** (Inicio): la misma cuenta de modelos, pero solo los que dan tormentas ese día y pasan
  el umbral del SPC (granizo grande: SHIP > 1, muy favorable > 4; ráfagas del modelo y de tormenta, 93 y 121 km/h;
  superceldas).
  Para la lluvia, los modelos que dan 1 mm o más. Se ve primero la probabilidad; al tocar la fila, el detalle.
- **Nivel del día** (los puntos de color de cada día), de Nubento, armado con los umbrales del SPC de arriba. Las
  señales se miran en el valor de acuerdo entre modelos, y solo si algún modelo da lluvia con inestabilidad:
  - *Sin tormentas a la vista*: ningún modelo da lluvia con inestabilidad.
  - *Tormentas posibles*: al menos uno sí. Si son los menos (1 de 3), dice *Pocas chances de tormentas*.
  - *Ambiente para tormentas fuertes*: más de la mitad de los modelos da tormentas, y además la señal de granizo grande
    también está en más de la mitad de los que la calculan, o SHIP de acuerdo mayor a 1, o ráfaga (del modelo o de
    tormenta, WINDEX) de 93 km/h o más. La señal de superceldas sola (viento en altura) ya no alcanza: el 23/12/2026, en
    27 ciudades y 3 días, daba 20 de los 24 días «fuertes» o más, varios con SHIP de 0,2 a 0,5 y sin alerta del SMN.
  - *Ambiente para tormentas severas*: más de la mitad da tormentas, ambiente de supercelda y además SHIP mayor a 1 o WINDEX de 121 km/h; o SHIP mayor a 4, o
    ráfaga del modelo de 121 km/h o más.
- **Resumen de la mañana** (celu): de 8 a 12, una vez por día, solo si el nivel es «fuertes» o más, o si al menos 2
  modelos dan lluvia con inestabilidad. Arriba va lo de mayor potencial («Mayor potencial: SUPERCELDAS, PROB. ALTA»,
  solo si es media o alta) y debajo una tablita con cuadraditos por probabilidad (🟨 baja, 🟧 media, 🟥 alta):
  tormentas, granizo grande, ráfagas de tormenta (con el WINDEX de acuerdo entre modelos en km/h), superceldas y
  viento fuerte del modelo; después la lluvia de acuerdo entre modelos y la hora de más energía. Probabilidad = cuántos
  modelos muestran la señal (la misma cuenta que la pestaña Inicio, `dayProbs` en `shared/modelos.ts`).

## Buscador de localidades (bienvenida)

Chile, Uruguay, Paraguay y el sur de Brasil (Paraná, Santa Catarina y Rio Grande do Sul): unas 31.000 localidades de
[GeoNames](https://www.geonames.org/) (CC BY 4.0), `scripts/build-vecinas.mjs`. Son localidades, no calles.
Argentina: localidades censales del INDEC por la API Georef (CC BY 4.0),
<https://infra.datos.gob.ar/catalog/modernizacion/dataset/7/distribution/7.27/download/localidades-censales.json>,
guardadas en `server/data/localidades.json` (nombre, provincia, departamento, coordenadas). La búsqueda se hace en
nuestro servidor (`/api/buscar`): lo que se escribe no va a ningún otro servicio.

El mismo buscador se abre con «Cambiar» al lado de «Tu ubicación». Busca localidades, no calles: para un lugar
exacto se toca el mapa y «Usar como mi ubicación» (se guarda redondeado a ~1 km, solo en el dispositivo).
La lupa de arriba («Ver otro lugar») usa el mismo buscador para ir a cualquier localidad y ver su lluvia, alertas y
potencial de tormentas, sin cambiar tu ubicación ni tus avisos.

## Carga en el servidor

- Se usan las corridas de 00 y 12 UTC de cada modelo (dos por día). La de 12 UTC se publica a la tarde (hora argentina)
  y ya trae entero el día siguiente: a las 0 h el pronóstico del día nuevo está listo.
- Cada 10 min se mira si hay una corrida nueva. Se baja sola, sin que nadie entre a la página, en un proceso aparte con
  prioridad mínima (`correr.ts` y `proc.ts`); los tres modelos a la vez si hay procesadores de sobra. Mientras tanto se
  sigue mostrando la anterior.
- Una corrida son más de mil pedidos: el que falla se repite hasta 4 veces, sin perder el resto.
- Cada corrida se guarda en el disco del servidor (`datos/modelos/<id>.bin`) y se lee al arrancar: actualizar o reiniciar
  no la hace bajar de nuevo. Si no está, se lee la copia vieja de GitHub (`datos-priv`). Formato propio (`guardado.ts`).
- El mapa de riesgo se arma apenas entra una corrida. La página guarda en el dispositivo lo último de cada lugar y lo
  muestra al instante mientras pide lo nuevo.
- El decodificador CCSDS lee de a 32 bits y en las grillas regulares (ECMWF) para en la última fila que hace falta.

Medido en este entorno, los tres a la vez: ECMWF 37 s, GFS 16 s e ICON 28 s por corrida, casi todo bajando
archivos. El ICON pesa unos 2,4 MB por campo porque es global: por corrida se bajan unos 12 campos por paso × 12
pasos, más la grilla.
