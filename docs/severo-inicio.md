# Tiempo severo en el inicio

Una tira siempre a la vista (granizo, ráfagas, supercelda, lluvia fuerte de hoy) y la pestaña **Severo**.

- **Probabilidad en palabras**: cuántos modelos (ECMWF, GFS, ICON) lo muestran (`dayProbs`). Todos: alta. La mitad o más: media. Alguno: baja. No es un porcentaje ni un pronóstico oficial. Ningún peligro de tormenta puede ser más probable que la tormenta.
- **Granizo grande**: SHIP de 1 o más, o ambiente de supercelda. El tamaño es una referencia por ambiente (`TAMANO`), sin validar con reportes.
- **Ráfagas**: la más probable entre la de tormenta (WINDEX) y la que da el modelo.
- **Lluvia fuerte**: 30 mm en el día. Criterio de Nubento.
- **A qué hora**: por cada parte de 6 h, modelos con lluvia y CAPE a la vez. Aparece con la primera corrida que se calcule después de actualizar; las guardadas de antes no traen ese dato.
- **Ingredientes**: cortes de color de Nubento, para orientar.
- **Lo más fuerte ahora**: tormentas por satélite con probabilidad media o alta de algo (`docs/peligros.md`). El satélite no ve el granizo ni el viento en el suelo.

## Mapa de riesgo

Diseño, niveles y textos propios de Nubento: no reproduce las categorías, los colores ni las tramas de ningún otro servicio.

- **Datos** (`GET /api/riesgo/0..2`, `server/riesgo.ts`): cada casilla de 0,25° con las mismas cuentas que un punto (`shared/riesgo.ts`). Se calcula una vez por corrida y día (unos 0,3 s) y baja unos 25 KB; cambiar de peligro o de hora no pide nada más.
- **Color**: probabilidad según cuántos modelos lo muestran. Azul: tormentas comunes, sin peligro severo. Los bordes están suavizados; al tocar se ve el valor exacto de esa casilla.
- **Fichas**: qué se espera en los focos (tamaño posible del granizo, ráfaga posible, lluvia).
- **Horas**: cada peligro donde los modelos dan tormenta en esas 6 h.
- **Zonas**: provincias y países con probabilidad media o alta en el 8 % de su superficie o más.
- **Compartir**: imagen de 1080×1350, sin la ubicación marcada.
- **Contorno** (`src/inicio/contorno.ts`, hecho con `scripts/contorno-mapa.mjs`): países y costa de [Natural Earth](https://www.naturalearthdata.com/), dominio público; provincias del IGN vía Georef.
