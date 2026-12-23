# Ríos y avisos de países vecinos

## Avisos oficiales (CAP 1.2)
Los índices salen del registro oficial de emisores de la OMM (Alert Hub).

| País | Organismo | Índice | Nivel |
|---|---|---|---|
| Uruguay | INUMET | `www.inumet.gub.uy/reportes/riesgo/rss.xml` | severidad CAP |
| Paraguay | DMH | `cap-sources.s3.amazonaws.com/py-dmh-es/rss.xml` | color del rótulo ("Mapa 1 - Rojo") |
| Brasil | INMET | `apiprevmet3.inmet.gov.br/avisos/rss` | severidad CAP (Perigo Potencial / Perigo / Grande Perigo) |
| Chile | DMC | `archivos.meteochile.gob.cl/portaldmc/rss/rss.php` | Aviso amarillo, Alerta naranja, Alarma rojo |

Se consultan cada 5 min. No se traduce ni se cambia el texto. Los vencidos y los cancelados no se muestran.

## Altura de los ríos

| Fuente | Qué trae | Cada |
|---|---|---|
| INA, API "a5" (`alerta.ina.gob.ar/a5`) | escalas de Prefectura, Red Hidrológica Nacional, mareógrafos, niveles de alerta y evacuación, pronóstico | 30 min (pronóstico 3 h) |
| DMH de Paraguay (página "Nivel del Río") | una lectura por día, cambio diario y máximo del registro | 60 min |
| SGB de Brasil (SACE) | estado oficial de cada estación; altura y curva solo al abrirla | 20 min |

- Los niveles de alerta de Paraguay son los que tiene cargados el INA (la DMH no los publica en esa página).
- La altura se mide desde el cero de cada escala: no se compara entre puertos.
- Una medición de más de 48 h no se usa para decir "en alerta" (criterio de Nubento).
- **Sudestada:** se deduce de los puertos del Río de la Plata del INA (medido o previsto por encima del nivel de alerta).
  No es el aviso oficial, que es del Servicio de Hidrografía Naval: su sitio no respondió desde el servidor de desarrollo.
- **Sin datos abiertos confirmados:** Chile (DGA) y ríos interiores de Uruguay (DINAGUA).

### Mapas de los ríos (`src/rios/ver.ts`) y río entero (`src/rios/perfil.ts`)
- **En 24 h y en 3 h:** cuánto cambió. Sin el Río de la Plata (marea). Lo de 3 h llega con demora: no es aviso de crecida repentina.
- **Para la alerta:** altura menos nivel de alerta; así sí se comparan los puertos.
- **Cuándo llegaría:** el pronóstico del INA si lo hay; si no, lo que falta dividido lo que subió en 24 h (cuenta de Nubento, desde
  3 cm por día y hasta 10 días). No sale en el Río de la Plata.
- **Lluvia cerca:** el pluviómetro que más sumó en 72 h a menos de 50 km. Puede ser de otra cuenca.
- **Puerto por puerto:** solo lecturas al día de puertos con nivel de alerta. El orden va de norte a sur, salvo el Paraná entre
  Posadas y Corrientes, que va de este a oeste.
- La curva se puede ver a 10, 30 o 90 días en los puertos del INA.

## Notificaciones de ríos
Solo a quien está a 3 km o menos de la orilla (mapa de OpenFreeMap / OpenStreetMap, `server/providers/rios/orilla.ts`) y
tiene a 25 km o menos una estación que llega a alerta o evacuación, o que el INA prevé que llegue a alerta. Un solo hilo
por persona: se repite solo si sube de nivel. Las dos distancias son criterio de Nubento.

## Sensores que saltan y datos viejos
Un sensor automático que salta y vuelve, o que cae más de 2 m en 3 h, no da cambio de 24 h ni entra a los tops (`salta`, en `server/providers/rios/ina.ts`).
En el mapa van solo las medidas de las últimas 12 h, o la lectura diaria de hoy o ayer (`alDia`, en `shared/rios.ts`). «Mostrar datos viejos» suma el resto.
