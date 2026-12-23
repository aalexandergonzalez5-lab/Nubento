# Tiempo severo en el inicio

Una tira siempre a la vista (granizo, ráfagas, supercelda y lluvia fuerte de hoy) y la pestaña **Severo**.

- **Probabilidad en palabras**: cuántos modelos (ECMWF, GFS, ICON) lo muestran (`dayProbs`). Todos: alta. Más de la mitad: media. Alguno: baja. No es un porcentaje ni un pronóstico oficial. Ningún peligro de tormenta puede ser más probable que la tormenta.
- **Sin valores**: el mapa, las zonas y las fichas dicen lugar, peligro y qué tan probable es. Los números y las cuentas están solo en «Cómo se calcula» (`src/inicio/como.ts`), con las mismas constantes que usa el cálculo.
- **Tormenta**: 0,5 mm y CAPE de 100 J/kg o más en el mismo paso. Los índices se toman en esos pasos, no en el máximo del día.
- **Granizo grande**: SHIP de 1 o más, o de 0,5 con ambiente de supercelda (CAPE de 1000 J/kg y cortante de 20 m/s). El tamaño es una referencia por ambiente (`TAMANO`), sin validar con reportes.
- **Ráfagas**: la más probable entre la de tormenta (WINDEX) y la que da el modelo.
- **Ambiente para tornados**: STP de capa fija (`docs/fuentes-modelos.md`) de 1 o más con ambiente de supercelda. Se ve solo si se elige el mapa «Tornados»: no está en la tira, en «Todo», en el nivel del día, en Nubi ni en los avisos. Dice qué tan favorable es, no una probabilidad, y nunca supera a la supercelda.
- **Lluvia fuerte**: 30 mm en el día. Criterio de Nubento.
- **A qué hora**: por cada parte de 6 h, modelos con lluvia y CAPE a la vez. Aparece con la primera corrida que se calcule después de actualizar; las guardadas de antes no traen ese dato.
- **Ingredientes**: cortes de color de Nubento, para orientar.
- **Lo más fuerte ahora**: tormentas por satélite con probabilidad media o alta de algo (`docs/peligros.md`). El satélite no ve el granizo ni el viento en el suelo.

## Mapa de riesgo

Diseño, niveles y textos propios de Nubento: no reproduce las categorías, los colores ni las tramas de ningún otro servicio.

- **Datos** (`GET /api/riesgo/0..2`, `server/riesgo.ts`): cada casilla de 0,25° con las mismas cuentas que un punto (`shared/riesgo.ts`). Se calcula una vez por corrida y día (unos 0,3 s) y baja unos 25 KB; cambiar de peligro o de hora no pide nada más.
- **Color**: probabilidad según cuántos modelos lo muestran. Azul: tormentas comunes, sin peligro severo. Los bordes están suavizados; al tocar se ve lo de ese punto. Encima de los colores van solo ciudades y un anillo chico en las tormentas severas de ahora.
- **Moverse**: dos dedos (uno sigue bajando la página), doble toque, rueda con Ctrl y botones; en pantalla completa alcanza con un dedo.
- **Horas**: cada peligro donde los modelos dan tormenta en esas 6 h. Hoy se abre en la parte del día en que se está (hora argentina) y avanza solo, salvo que la persona elija otra. «Resto de hoy», la tira y la pestaña cuentan desde la parte de ahora (`peligrosEn`, `quedan`). Si una corrida guardada no trae las partes, vale lo del día entero.
- **Potencial** (`shared/potencial.ts`, `server/potencial.ts`): qué tan fuerte podría ser una tormenta si se forma, por parte del día y cada 0,5°, con los campos y los frentes de la sinóptica. Base: CAPE por cortante entre el suelo y 500 hPa (Craven y Brooks 2004, National Weather Digest 28); los cortes y las ayudas (frente, corriente del norte, vaguada, aire frío arriba, humedad) son criterio de Nubento, sin validar con reportes. Mueve al granizo y a las superceldas un escalón como mucho (`enParte`): baja si es muy bajo, sube hasta «media» si es alto y todos los modelos dan tormenta. Sin dato no cambia nada. No toca los avisos ni el tornado.
- **La ficha de un lugar** dice además la tormenta que llega antes o la más cercana a menos de 200 km (`GET /api/riesgo/cerca`, satélite y rayos).
- **Zonas**: provincias y países con probabilidad media o alta en el 8 % de su superficie o más.
- **Compartir**: imagen de 1080×1350, sin la ubicación marcada.
- **Fondo** (`src/inicio/riesgo-mapa.ts`): OpenStreetMap por OpenFreeMap (gratis, sin clave), con estilo propio y MapLibre. Las manchas son polígonos (`manchas`, d3-contour) que dibuja la placa gráfica, debajo del mar para que terminen en la costa. Se sacan las islas de menos de 1,6 casillas en «baja» y tormentas comunes, y los agujeritos de ese tamaño.
- **Fluidez**: con el inicio encima, el mapa principal no se redibuja (antes el destello de los rayos lo hacía 60 veces por segundo).
- **Zonas** (`src/inicio/zonas.ts`, hecho con `scripts/zonas-riesgo.mjs`): países de [Natural Earth](https://www.naturalearthdata.com/), dominio público; provincias del IGN vía Georef.
- **Tormentas de ahora:** `GET /api/riesgo/vivo` da la misma grilla con lo que traen las tormentas que hay (ver `docs/peligros.md`); la página la junta con la de los modelos, solo para hoy y para la parte del día en que están (y la que sigue, si falta menos de una hora: `partesVivas`). La imagen para compartir no nombra zonas.
