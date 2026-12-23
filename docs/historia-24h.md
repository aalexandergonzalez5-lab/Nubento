# Las últimas 24 h

La barra de tiempo del mapa llega a 1, 2, 3, 6, 12 y 24 h, y «Guardar o compartir» arma la foto o la animación de ese rato.

| Barra | Una imagen cada |
|---|---|
| hasta 6 h | 10 min |
| 12 h | 20 min |
| 24 h | 30 min |

Más atrás van más separadas (`shared/historia.ts`) para que entren en la memoria de un celular. Lo que ninguna barra usa no se guarda.
En el celular hay como mucho 24 imágenes cargadas a la vez; al animar se van cargando las que siguen.

## Qué guarda el servidor

En `NUBENTO_DATOS/historia` (o `datos/historia`), unos 60–80 MB en total. Se borra solo a las 24 h.

- **Nubes** (`nubes/*.ir`): el infrarrojo de cada imagen, comprimido. Lo que falte (servidor nuevo o apagado un rato) se completa solo, de
  lo más nuevo a lo más viejo: la primera vez son unas 75 imágenes de ~24 MB y tarda alrededor de 10 minutos. Después, una cada 10 min.
- **Tormentas, topes y su recorrido** (`nubes/*.calc`): se calculan a los 20 minutos de cada imagen, con los rayos y el GFS de ese momento.
  No se rehacen después: harían falta los datos de entonces.
- **Rayos** (`rayos/*.ray`): minuto por minuto, solo minutos completos. No se completan para atrás (serían más de 4000 archivos por día).
  Se piden de a una hora en `/api/rayos/hora?h=`.
- **Alertas y ACP** (`avisos.gz`, `server/avisos-historia.ts`): cuándo apareció cada uno y hasta cuándo estuvo. Empieza en la hora de
  emisión que informa el organismo; termina al vencer, cuando sale la tanda que lo reemplaza o cuando lo retiran. Si una lista no se pudo leer
  entera, no se cierra nada. El mapa los pide en `/api/avisos/historia` recién al mirar para atrás. No se completan para atrás, salvo los que
  el organismo todavía publica; si a una hora puede faltar alguno, la foto y el video lo dicen.
- **Lluvia estimada**: ya se guardaba 24 h (docs/lluvia-satelite.md).

Con esto el servidor baja datos todo el día aunque nadie mire: unos 3,5 GB de nubes y 1 GB de rayos por día.

## Lo que no hay

- La lista del panel y los avisos al celular son siempre de ahora: la hora de la barra cambia solo el mapa y «Acá, a tal hora».
- La **foto visible** y el **vapor de agua** son solo de la última hora (el visible pesa 74 MB por imagen). Más atrás, la foto se ve en
  infrarrojo.
- Si falta la imagen de una hora no se pone otra en su lugar: a más de 35 minutos no se muestra nada y la barra lo dice.
