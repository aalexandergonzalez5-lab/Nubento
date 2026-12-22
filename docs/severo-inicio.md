# Tiempo severo en el inicio

Una tira siempre a la vista (granizo, ráfagas, supercelda, lluvia fuerte de hoy) y la pestaña **Severo**.

- **Probabilidad en palabras**: cuántos modelos (ECMWF, GFS, ICON) lo muestran (`dayProbs`). Todos: alta. La mitad o más: media. Alguno: baja. No es un porcentaje ni un pronóstico oficial. Ningún peligro de tormenta puede ser más probable que la tormenta.
- **Granizo grande**: SHIP de 1 o más, o ambiente de supercelda. El tamaño es una referencia por ambiente (`TAMANO`), sin validar con reportes.
- **Ráfagas**: la más probable entre la de tormenta (WINDEX) y la que da el modelo.
- **Lluvia fuerte**: 30 mm en el día. Criterio de Nubento.
- **A qué hora**: por cada parte de 6 h, modelos con lluvia y CAPE a la vez. Aparece con la primera corrida que se calcule después de actualizar; las guardadas de antes no traen ese dato.
- **Ingredientes**: cortes de color de Nubento, para orientar.
- **Lo más fuerte ahora**: tormentas por satélite con probabilidad media o alta de algo (`docs/peligros.md`). El satélite no ve el granizo ni el viento en el suelo.
- **Mapita**: `/api/modelos/ambiente/*.png` con el contorno de `src/inicio/contorno.ts` (`scripts/contorno-mapa.mjs`). Países de [Natural Earth](https://www.naturalearthdata.com/), dominio público; provincias del IGN vía Georef.
