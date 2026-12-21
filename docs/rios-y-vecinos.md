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

## Notificaciones de ríos
Solo a quien está a 3 km o menos de la orilla (mapa de OpenFreeMap / OpenStreetMap, `server/providers/rios/orilla.ts`) y
tiene a 25 km o menos una estación que llega a alerta o evacuación, o que el INA prevé que llegue a alerta. Un solo hilo
por persona: se repite solo si sube de nivel. Las dos distancias son criterio de Nubento.
