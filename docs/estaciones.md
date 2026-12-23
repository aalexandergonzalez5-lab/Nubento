# Estaciones meteorológicas

Botón del termómetro en el mapa. Con el botón apagado no se baja nada.

| Fuente | Qué trae | Cada |
|---|---|---|
| SMN, datos abiertos (`zipopendata.php?dato=tiepre` y `dato=estaciones`, direcciones publicadas en datos.gob.ar) | 121 estaciones, una lectura por hora | 15 min |
| METAR, Aviation Weather Center (NOAA), archivos de caché | aeropuertos de Argentina, Uruguay, Paraguay, Chile y sur de Brasil | 10 min |
| DMH de Paraguay (`emas/data.json`, ofrecido en su página) | estaciones automáticas | 10 min |
| INUMET (página de estaciones automáticas) | estaciones de INUMET, INIA y aeropuertos | 20 min |
| Red Hidrológica Nacional, por la API a5 del INA | ~285 automáticas de Argentina (`RHN - SAT`): temperatura, viento, humedad, presión, lluvia; cada hora, con 1 a 2 h de demora; sin ráfagas | 30 min |

- **Brasil:** se corta en 18,5° S, un poco más arriba del norte de Paraguay.
- **Repetidas:** un aeropuerto que ya está en el SMN sale una vez, con la lectura más nueva de las dos.
- **Antigüedad (criterio de Nubento):** desde 2 h se dibuja apagada; a las 6 h no se muestra.
- **Humedad de los METAR:** calculada con temperatura y punto de rocío (Magnus, coeficientes de la OMM). La ficha lo dice.
- **Lluvia de la DMH:** su archivo no dice de cuánto tiempo es; la ficha pone "en el último dato".
- **Sin ubicación oficial:** Cipolletti y Río Colorado están en los datos del SMN pero no en su lista, así que no se dibujan.

## Solo oficiales
Todas las opera un organismo. Las particulares de Weather Underground se sacaron el 22/12/2026: sus condiciones son de uso
personal y no comercial, y no alcanzaban para mostrarlas en un sitio público. No volver a sumarlas sin permiso por escrito.

## Historial (al tocar una estación)
`/api/estaciones/historial?id=&dias=1|7|30|365`, solo para estaciones que se están mostrando.

| Estación | De dónde sale | Hasta |
|---|---|---|
| Aeropuertos | API METAR de la NOAA (400 informes por pedido) + lo guardado por Nubento | ~15 días al empezar; después, lo guardado |
| SMN | lo anterior + `datohorario` (ayer, por hora) + `regtemp` (máxima y mínima de 365 días) | 1 año de temperaturas |
| Red Hidrológica | INA, `observaciones` | 1 año (tarda ~30 s) |
| DMH e INUMET | solo publican lo último: lo va guardando Nubento | desde que se instaló |

- Lo guardado va en `datos/estaciones` (o `NUBENTO_DATOS`), fuera de git: 31 días de lecturas y un resumen por día sin vencimiento.
- Un día con menos de 12 lecturas no da máxima ni mínima (criterio de Nubento). Salvo las diarias del SMN,
  las extremas salen de lecturas horarias: la real pudo ser algo mayor.
- La lluvia de la DMH no se suma: no dice de cuánto tiempo es. El SMN y los METAR no publican lluvia en estos archivos.

## Notificaciones por lo medido
Usan solo el dato de la estación oficial. El aviso dice «ráfagas muy fuertes» o «mucha lluvia», sin el valor, que está en la web.
- **Ráfaga** (hasta 25 km, de hace 45 min o menos): 74 km/h si hay tormenta ahí (la informa el aeropuerto o hay nube con
  rayos en el satélite) y 93 km/h siempre. Son 46 y 58 mph: aviso por viento y tormenta severa del NWS
  (https://www.weather.gov/ctp/wwacriteria). No se avisa si la tormenta se aleja de la persona.
- **Lluvia** (hasta 15 km): 30 y 60 mm en 1 h, cortes que usa el Plan Meteoalerta de AEMET (cambian según la zona:
  https://repositorio.aemet.es/bitstream/20.500.11765/11916/1/plan_meteoalerta._2018.pdf); 100 y 150 mm en 24 h, criterio de Nubento.
- Con humedad menor a 60 % en la misma estación, la lluvia se descarta (pluviómetro dudoso).
- No se repite salvo que suba de nivel. Si sale junto con la tormenta o un ACP, va dentro de ese aviso.
- **Límite:** ráfagas informan los aeropuertos y algunas estaciones de INUMET. El SMN, la DMH y la Red Hidrológica no las publican.

## Qué muestran en el mapa (`src/estaciones/ver.ts`)
Panel con el dato (temperatura, viento, ráfaga máxima, lluvia sumada…), el filtro ("60 km/h o más") y las 10 más altas de la
parte del mapa que se mira. Los resúmenes salen de `server/providers/estaciones/resumen.ts`, sin pedidos nuevos por persona.
- Lluvia sumada y máxima o mínima de hoy: solo si la estación midió al menos el 80 % de las horas (criterio de Nubento).
  Muchas de la Red Hidrológica informan cada 4 h y el INA no aclara si ese dato suma las 4: a esas no se les da acumulado.
- Ráfagas: la más alta que se informó. Casi todas son de aeropuertos, que solo las ponen cuando son fuertes.
- Temperaturas: se descarta la que da 15 °C más, o 25 °C menos, que la mediana de sus vecinas (criterio de Nubento).
- Sumas de 48 h o más y «contra ayer»: aceptan hasta 6 h de atraso de la fuente (la Red Hidrológica a veces llega tarde).

### Lo que calcula Nubento (`src/estaciones/calculos.ts`), marcado «calculado»
| Dato | De dónde sale |
|---|---|
| Sensación | índice de calor del NWS (Rothfusz) y enfriamiento por viento de 2001 (NWS y Canadá); si el SMN publica la suya, va esa |
| Punto de rocío | fórmula de Magnus, donde no se publica |
| Base de las nubes | 125 m por cada grado entre temperatura y rocío; solo nubes que nacen del calor del suelo |
| Pulverizar (Delta T) | temperatura menos bulbo húmedo (Stull 2011). 2 a 8 recomendado, nunca más de 10: INTA Oliveros |
| ITH del ganado | fórmula del NRC (1971). Desde 72 hay alerta en lecheras; los cortes de arriba (79 y 89) cambian según la fuente |
| Regla de los 30 | criterio de divulgación, no un índice oficial |
| Cambio en 3 y 24 h | la lectura de ahora menos la de esa hora (±0,7 h y ±1,1 h); si no está, no se da |
| Contra el modelo | medido menos ECMWF a la misma hora, solo estaciones con altura conocida y menor a 900 m |

### Color entre estaciones (`src/estaciones/mancha.ts`)
Es una **estimación**: promedio de las vecinas según la distancia (Shepard). Se desvanece lejos de las estaciones y no usa las de
más de 1200 m. No conoce la forma del terreno. Mientras está prendido, las nubes van en grises para no mezclar dos escalas; si
se elige un color de nubes, el pintado se apaga.

### Solo datos recientes
En el mapa van las estaciones que midieron en las últimas 2 horas; los ríos, en las últimas 12 (o la lectura diaria de hoy o ayer).
«Mostrar datos viejos» suma las demás, apagadas; no se guarda, siempre arranca apagado. Las sumas de 48 h o más y la ráfaga de la
semana no se filtran: unas horas de atraso no las cambian. El color entre estaciones nunca usa datos viejos.

## Tops (`src/inicio/tops.ts`, `server/providers/estaciones/tops.ts`, `/api/estaciones/tops?p=`)
Ahora, 24 h, ayer, 7 días, 30 días y 1 año. Se arma a pedido y se guarda 5 min.
- La máxima y mínima de un día piden 12 horas con datos. En los días terminados del SMN valen sus extremas oficiales.
- Se deja afuera la que marca 9 °C más de máxima, o 14 °C menos de mínima, que la mediana de sus vecinas a menos de 200 km
  (con la altura descontada si se conoce). Criterio de Nubento.
- 30 días y 1 año: solo el SMN publica extremas de tantos días.
- La lluvia con huecos se da como «o más». El SMN no publica la lluvia hora por hora.
- Las bases antárticas van aparte. «No pasaba hace mucho»: 30 días o más sin una igual, contra el último año del SMN.
- Ríos: el sensor que salta y vuelve, o cae más de 2 m en 3 h, no da cambio de 24 h (`salta`, en `rios/ina.ts`).

## Lo que falta
- **INMET (Brasil):** la lista de estaciones es pública, pero los datos horarios vuelven vacíos sin credencial.
- **DMC (Chile):** su servicio de estaciones automáticas pide usuario y clave personal (gratis, con registro). Por ahora,
  de Chile van los aeropuertos.

## Estaciones completas (`src/estaciones/modelo.ts`)
Es la vista con la que se entra: el modelo de estación de las cartas de superficie (OMM-N.º 485, apéndice II-4).
- Arriba a la izquierda la temperatura, abajo el punto de rocío y en el medio el símbolo del tiempo presente. A la derecha la
  presión al nivel del mar, su cambio en 3 h (al acercar) y, si hubo, la ráfaga (R, km/h: agregado de Nubento).
- El círculo es la nubosidad: la capa que más tapa del METAR o el texto del SMN. Sin informe va un punto chico, no un círculo
  vacío, que quiere decir despejado. CAVOK y NSC cuentan como 0 aunque puede haber nubes altas.
- La pluma sale hacia donde nace el viento: raya corta 5 nudos (~10 km/h), larga 10 (~20), banderín 50 (~90). En el hemisferio
  sur las rayas van del otro lado que en el norte. Sin dirección informada no se dibuja.
- La presión va entera (1004), no con las tres cifras con décimos de las cartas: los aeropuertos la informan sin décimos. La del
  SMN, que es a la altura de la estación, se lleva al mar con su altura y temperatura hasta 800 m; más arriba no se pone.
- Al alejar quedan las que más datos dan; ninguna pisa a otra (`desdeZoom`).
