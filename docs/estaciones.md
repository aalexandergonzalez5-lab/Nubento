# Estaciones meteorológicas

Botón del termómetro en el mapa. Con el botón apagado no se baja nada.

| Fuente | Qué trae | Cada |
|---|---|---|
| SMN, datos abiertos (`zipopendata.php?dato=tiepre` y `dato=estaciones`, direcciones publicadas en datos.gob.ar) | 121 estaciones, una lectura por hora | 15 min |
| METAR, Aviation Weather Center (NOAA), archivos de caché | aeropuertos de Argentina, Uruguay, Paraguay, Chile y sur de Brasil | 10 min |
| DMH de Paraguay (`emas/data.json`, ofrecido en su página) | estaciones automáticas | 10 min |
| INUMET (página de estaciones automáticas) | estaciones de INUMET, INIA y aeropuertos | 20 min |
| Weather Underground | estaciones particulares, solo cerca de donde se mira | a pedido |

- **Brasil:** se corta en 18,5° S, un poco más arriba del norte de Paraguay.
- **Repetidas:** un aeropuerto que ya está en el SMN sale una vez, con la lectura más nueva de las dos.
- **Antigüedad (criterio de Nubento):** desde 2 h se dibuja apagada; a las 6 h no se muestra.
- **Humedad de los METAR:** calculada con temperatura y punto de rocío (Magnus, coeficientes de la OMM). La ficha lo dice.
- **Lluvia de la DMH:** su archivo no dice de cuánto tiempo es; la ficha pone "en el último dato".
- **Sin ubicación oficial:** Cipolletti y Río Colorado están en los datos del SMN pero no en su lista, así que no se dibujan.

## Weather Underground
- La clave va solo en el servidor: `NUBENTO_WU_KEY` en `/etc/nubento.env`. Sin clave, salen las oficiales.
- Cupo: 1500 consultas por día y 30 por minuto (respuesta del equipo de WU en su foro). Nubento usa hasta 1400 y 25.
  Se pide por cuadros de ~20 km, hasta 8 estaciones, y cada lectura se guarda 15 min.
- No se usan las que su control de calidad marca como dudosas. No son oficiales y la ficha lo aclara.
- La presión se muestra sin decir si es a nivel del mar: depende de cómo la configuró cada dueño.
- Pendiente: no se encontró el texto oficial de condiciones de uso para mostrar estos datos en un sitio público.

## Lo que falta
- **INMET (Brasil):** la lista de estaciones es pública, pero los datos horarios vuelven vacíos sin credencial.
- **DMC (Chile):** su servicio de estaciones automáticas pide usuario y clave personal (gratis, con registro). Por ahora,
  de Chile van los aeropuertos.
