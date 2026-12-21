# Estaciones meteorológicas

Botón del termómetro en el mapa. Con el botón apagado no se baja nada.

| Fuente | Qué trae | Cada |
|---|---|---|
| SMN, datos abiertos (`zipopendata.php?dato=tiepre` y `dato=estaciones`, direcciones publicadas en datos.gob.ar) | 121 estaciones, una lectura por hora | 15 min |
| METAR, Aviation Weather Center (NOAA), archivos de caché | aeropuertos de Argentina, Uruguay, Paraguay, Chile y sur de Brasil | 10 min |
| DMH de Paraguay (`emas/data.json`, ofrecido en su página) | estaciones automáticas | 10 min |
| INUMET (página de estaciones automáticas) | estaciones de INUMET, INIA y aeropuertos | 20 min |
| Red Hidrológica Nacional, por la API a5 del INA | ~285 automáticas de Argentina (`RHN - SAT`): temperatura, viento, humedad, presión, lluvia; cada hora, con 1 a 2 h de demora; sin ráfagas | 30 min |
| Weather Underground | estaciones particulares, solo cerca de donde se mira | a pedido |

- **Brasil:** se corta en 18,5° S, un poco más arriba del norte de Paraguay.
- **Repetidas:** un aeropuerto que ya está en el SMN sale una vez, con la lectura más nueva de las dos.
- **Antigüedad (criterio de Nubento):** desde 2 h se dibuja apagada; a las 6 h no se muestra.
- **Humedad de los METAR:** calculada con temperatura y punto de rocío (Magnus, coeficientes de la OMM). La ficha lo dice.
- **Lluvia de la DMH:** su archivo no dice de cuánto tiempo es; la ficha pone "en el último dato".
- **Sin ubicación oficial:** Cipolletti y Río Colorado están en los datos del SMN pero no en su lista, así que no se dibujan.

## Oficiales y particulares
- **Oficiales:** las opera un organismo. **Particulares:** Weather Underground. Cada grupo se prende y apaga aparte.
- Solo las oficiales disparan notificaciones (`server/push/medido.ts`; hay una prueba que lo controla).

## Historial (al tocar una estación)
`/api/estaciones/historial?id=&dias=1|7|30|365`, solo para estaciones que se están mostrando.

| Estación | De dónde sale | Hasta |
|---|---|---|
| Aeropuertos | API METAR de la NOAA (400 informes por pedido) + lo guardado por Nubento | ~15 días al empezar; después, lo guardado |
| SMN | lo anterior + `datohorario` (ayer, por hora) + `regtemp` (máxima y mínima de 365 días) | 1 año de temperaturas |
| Red Hidrológica | INA, `observaciones` | 1 año (tarda ~30 s) |
| DMH e INUMET | solo publican lo último: lo va guardando Nubento | desde que se instaló |
| Particulares | Weather Underground (una consulta del cupo) | 30 días |

- Lo guardado va en `datos/estaciones` (o `NUBENTO_DATOS`), fuera de git: 31 días de lecturas y un resumen por día sin vencimiento.
- Un día con menos de 12 lecturas no da máxima ni mínima (criterio de Nubento). Salvo las diarias del SMN y las particulares,
  las extremas salen de lecturas horarias: la real pudo ser algo mayor.
- La lluvia de la DMH no se suma: no dice de cuánto tiempo es. El SMN y los METAR no publican lluvia en estos archivos.

## Notificaciones por lo medido
No usan el radar: solo el dato de la estación oficial.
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

## Weather Underground
- La clave va solo en el servidor: `NUBENTO_WU_KEY` en `/etc/nubento.env`. Sin clave, salen las oficiales.
- Cupo: 1500 consultas por día y 30 por minuto (respuesta del equipo de WU en su foro). Nubento usa hasta 1400 y 25.
  Se pide por cuadros de ~20 km, hasta 8 estaciones, y cada lectura se guarda 20 min.
- El mapa no puede gastar todo: 150 consultas quedan para las estadísticas, que además se guardan (30 min las de 7 días, 6 h
  las de 30). Lo que queda del cupo se anota en `wu-cupo.json`: reiniciar el servidor no lo cuenta de nuevo.
- No se usan las que su control de calidad marca como dudosas. No son oficiales y la ficha lo aclara.
- La presión se muestra sin decir si es a nivel del mar: depende de cómo la configuró cada dueño.
- **Condiciones de uso** (https://weather.com/en-US/privacy/terms-of-use y https://www.wunderground.com/company/legal; cambiaron
  el 18/12/2026; leídas a través de un buscador, falta leer el texto completo): uso personal y no comercial, citando a Weather
  Underground; lo comercial, y nombra la redistribución, necesita un acuerdo por escrito. Nubento es gratis y los cita, pero es
  un sitio público: conviene pedirles permiso. Si algún día tiene publicidad o cobra, hay que sacarlas o acordarlo antes.
  Para sacarlas alcanza con borrar la clave del servidor.

## Lo que falta
- **INMET (Brasil):** la lista de estaciones es pública, pero los datos horarios vuelven vacíos sin credencial.
- **DMC (Chile):** su servicio de estaciones automáticas pide usuario y clave personal (gratis, con registro). Por ahora,
  de Chile van los aeropuertos.
